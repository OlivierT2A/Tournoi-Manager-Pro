import { getDb, id } from "@/lib/db";
import { formTimedRound, timedMatchDrafts, type RegistrationForDraw } from "@/domain/draw";
import type { TournamentSettings } from "@/domain/types";
import type { SeriesPhase } from "@/domain/series";

type Db = ReturnType<typeof getDb>;

/**
 * Crée les lignes de série manquantes, puis rattache chaque match à sa série.
 * Idempotent : une série déjà présente n'est pas recréée.
 */
export async function ensureSeriesRows(
  db: Db,
  tournamentId: string,
  slots: Array<{ phase: SeriesPhase; round: number }>,
  now: number,
): Promise<void> {
  const unique = new Map(slots.map((slot) => [`${slot.phase}:${slot.round}`, slot]));
  const statements = [...unique.values()].map((slot) =>
    db
      .prepare(
        `INSERT INTO series (id, tournament_id, phase, round, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(tournament_id, phase, round) DO NOTHING`,
      )
      .bind(id("ser"), tournamentId, slot.phase, slot.round, now, now),
  );

  statements.push(
    db
      .prepare(
        `UPDATE matches
            SET series_id = (SELECT s.id FROM series s
                              WHERE s.tournament_id = matches.tournament_id
                                AND s.phase = matches.phase AND s.round = matches.round)
          WHERE tournament_id = ?`,
      )
      .bind(tournamentId),
  );

  await db.batch(statements);
}

/** Compose une série continue : nouvelles paires, matchs et ligne de série. */
export async function prepareTimedSeries({
  db,
  tournamentId,
  settings,
  registrations,
  round,
  startSeq,
  viewerId,
  now,
}: {
  db: Db;
  tournamentId: string;
  settings: TournamentSettings;
  registrations: RegistrationForDraw[];
  round: number;
  startSeq: number;
  viewerId: string;
  now: number;
}): Promise<{ round: number; matches: number }> {
  const entries = formTimedRound(registrations, settings, round - 1);
  const drafts = timedMatchDrafts(entries, round, startSeq);
  const statements = [];

  for (const entry of entries) {
    statements.push(
      db
        .prepare(
          `INSERT INTO entries (id, tournament_id, name, pool_index, seed_rank, round_index, is_joker, created_by, created_at, updated_at)
           VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)`,
        )
        .bind(entry.id, tournamentId, entry.name, round, entry.isJoker ? 1 : 0, viewerId, now, now),
    );
    for (const [position, registrationId] of entry.registrationIds.entries()) {
      statements.push(
        db
          .prepare("INSERT INTO entry_members (entry_id, registration_id, position) VALUES (?, ?, ?)")
          .bind(entry.id, registrationId, position),
      );
    }
  }

  for (const draft of drafts) {
    statements.push(
      db
        .prepare(
          `INSERT INTO matches (id, tournament_id, seq, phase, pool_index, round, label, entry_a, entry_b,
                                status, created_at, updated_at)
           VALUES (?, ?, ?, 'timed', NULL, ?, ?, ?, ?, 'scheduled', ?, ?)`,
        )
        .bind(id("mat"), tournamentId, draft.seq, draft.round, draft.label, draft.entryA, draft.entryB, now, now),
    );
  }

  statements.push(
    db
      .prepare(
        `INSERT INTO series (id, tournament_id, phase, round, created_at, updated_at)
         VALUES (?, ?, 'timed', ?, ?, ?)
         ON CONFLICT(tournament_id, phase, round) DO NOTHING`,
      )
      .bind(id("ser"), tournamentId, round, now, now),
  );
  statements.push(
    db
      .prepare(
        `UPDATE matches
            SET series_id = (SELECT s.id FROM series s
                              WHERE s.tournament_id = matches.tournament_id
                                AND s.phase = matches.phase AND s.round = matches.round)
          WHERE tournament_id = ? AND phase = 'timed' AND round = ?`,
      )
      .bind(tournamentId, round),
  );

  await db.batch(statements);
  return { round, matches: drafts.length };
}

/**
 * Régénère une série continue non démarrée : les matchs, les paires et la
 * série de cette ronde sont remplacés. Aucun score ne peut être perdu, la
 * régénération est refusée dès qu'un match est parti.
 */
export async function resetTimedSeries(db: Db, tournamentId: string, round: number): Promise<void> {
  // Les paires à retirer sont celles des matchs de la ronde. La ronde 1 est
  // créée par la génération de structure avec `round_index` vide : passer par
  // les matchs évite de laisser des paires orphelines derrière soi.
  const used = await db
    .prepare(
      `SELECT entry_a AS entry_id FROM matches WHERE tournament_id = ? AND phase = 'timed' AND round = ?
       UNION
       SELECT entry_b AS entry_id FROM matches WHERE tournament_id = ? AND phase = 'timed' AND round = ?`,
    )
    .bind(tournamentId, round, tournamentId, round)
    .all<{ entry_id: string | null }>();
  const entryIds = [...new Set((used.results ?? []).map((line) => line.entry_id).filter((value): value is string => Boolean(value)))];
  const inEntries = entryIds.length > 0 ? `(${entryIds.map(() => "?").join(",")})` : null;

  const statements = [
    db
      .prepare(
        `DELETE FROM match_forfeits
          WHERE match_id IN (SELECT id FROM matches WHERE tournament_id = ? AND phase = 'timed' AND round = ?)`,
      )
      .bind(tournamentId, round),
    db
      .prepare("DELETE FROM matches WHERE tournament_id = ? AND phase = 'timed' AND round = ?")
      .bind(tournamentId, round),
  ];
  if (inEntries) {
    statements.push(
      db.prepare(`DELETE FROM entry_members WHERE entry_id IN ${inEntries}`).bind(...entryIds),
      db.prepare(`DELETE FROM entries WHERE id IN ${inEntries}`).bind(...entryIds),
    );
  }
  statements.push(
    db.prepare("DELETE FROM series WHERE tournament_id = ? AND phase = 'timed' AND round = ?").bind(tournamentId, round),
  );
  await db.batch(statements);
}

/** Nombre de séries continues terminées par chaque joueur confirmé. */
export async function playedSeriesByRegistration(tournamentId: string): Promise<Map<string, number>> {
  const found = await getDb()
    .prepare(
      `SELECT r.id AS registration_id,
              (SELECT COUNT(DISTINCT m.round)
                 FROM entry_members em
                 JOIN matches m ON (m.entry_a = em.entry_id OR m.entry_b = em.entry_id)
                WHERE em.registration_id = r.id AND m.tournament_id = r.tournament_id
                  AND m.phase = 'timed' AND m.status = 'finished') AS played
         FROM registrations r
        WHERE r.tournament_id = ? AND r.status = 'confirmed'`,
    )
    .bind(tournamentId)
    .all<{ registration_id: string; played: number }>();

  return new Map((found.results ?? []).map((line) => [line.registration_id, line.played]));
}
