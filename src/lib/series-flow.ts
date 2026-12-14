import { getDb, id } from "@/lib/db";
import { ensureSeriesSchema } from "@/lib/schema";
import { formTimedRound, timedMatchDrafts, type RegistrationForDraw } from "@/domain/draw";
import type { TournamentSettings } from "@/domain/types";
import { mixedSeries, type SeriesPhase } from "@/domain/series";

type Db = ReturnType<typeof getDb>;

/**
 * Déroulement des séries quand une ronde ne tient pas sur les terrains.
 *
 * Une ronde garde son numéro de tirage (`matches.round`). Une série est un tour
 * de terrains (`matches.series_id`) : elle prend jusqu'à un match par terrain,
 * d'abord les matchs déjà tirés, puis — s'il reste des terrains libres — les
 * premiers matchs d'une nouvelle ronde. Une ronde se joue donc en plusieurs
 * séries, et une série peut réunir deux rondes.
 */

type Wave = { id: string; ordinal: number; matches: number; rounds: number[]; round: number };

export type PrepareOutcome =
  | ({ ok: true } & Wave)
  | { ok: false; reason: "inscriptions" | "mixte" };

/**
 * Crée les lignes de série manquantes pour des matchs déjà générés (structure
 * initiale, tableau final), puis rattache chaque match à sa série.
 * Idempotent : une série déjà présente n'est pas recréée.
 */
export async function ensureSeriesRows(
  db: Db,
  tournamentId: string,
  slots: Array<{ phase: SeriesPhase; round: number }>,
  now: number,
): Promise<void> {
  await ensureSeriesSchema();
  const unique = new Map(slots.map((slot) => [`${slot.phase}:${slot.round}`, slot]));
  const statements = [...unique.values()].map((slot) =>
    db
      .prepare(
        `INSERT INTO series (id, tournament_id, phase, round, ordinal, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM series WHERE tournament_id = ? AND phase = ? AND round = ?)`,
      )
      .bind(id("ser"), tournamentId, slot.phase, slot.round, slot.round, now, now, tournamentId, slot.phase, slot.round),
  );

  statements.push(
    db
      .prepare(
        `UPDATE matches
            SET series_id = (SELECT s.id FROM series s
                              WHERE s.tournament_id = matches.tournament_id
                                AND s.phase = matches.phase AND s.round = matches.round
                              ORDER BY s.ordinal, s.created_at LIMIT 1)
          WHERE tournament_id = ? AND series_id IS NULL`,
      )
      .bind(tournamentId),
  );

  await db.batch(statements);
}

/**
 * Compose une ronde : nouvelles paires et nouveaux matchs, sans les placer dans
 * une série. Les matchs restent dans la file (`series_id` vide) et sont pris par
 * la série suivante, dans l'ordre.
 */
export async function generateTimedRound({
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

  if (statements.length > 0) await db.batch(statements);
  return { round, matches: drafts.length };
}

/** Matchs tirés qui attendent leur série. */
export async function countPooledMatches(tournamentId: string): Promise<number> {
  const found = await getDb()
    .prepare(
      `SELECT COUNT(*) AS total FROM matches
        WHERE tournament_id = ? AND phase = 'timed' AND series_id IS NULL AND status = 'scheduled'`,
    )
    .bind(tournamentId)
    .all<{ total: number }>();
  return found.results?.[0]?.total ?? 0;
}

/**
 * Forme une série avec les matchs de la file : un match par terrain, dans
 * l'ordre des rondes. Un joueur ne peut pas avoir deux matchs dans la même
 * série, même si la file mélange deux rondes.
 */
export async function createWaveFromPool({
  db,
  tournamentId,
  courtCount,
  now,
}: {
  db: Db;
  tournamentId: string;
  courtCount: number;
  now: number;
}): Promise<Wave | null> {
  await ensureSeriesSchema();
  const pool = await db
    .prepare(
      `SELECT id, round, seq, entry_a, entry_b FROM matches
        WHERE tournament_id = ? AND phase = 'timed' AND series_id IS NULL AND status = 'scheduled'
        ORDER BY round, seq`,
    )
    .bind(tournamentId)
    .all<{ id: string; round: number; seq: number; entry_a: string | null; entry_b: string | null }>();
  const candidates = pool.results ?? [];
  if (candidates.length === 0) return null;

  const entryIds = [
    ...new Set(candidates.flatMap((match) => [match.entry_a, match.entry_b]).filter((value): value is string => Boolean(value))),
  ];
  const members = new Map<string, string[]>();
  if (entryIds.length > 0) {
    const found = await db
      .prepare(
        `SELECT entry_id, registration_id FROM entry_members
          WHERE entry_id IN (${entryIds.map(() => "?").join(",")})`,
      )
      .bind(...entryIds)
      .all<{ entry_id: string; registration_id: string }>();
    for (const line of found.results ?? []) {
      members.set(line.entry_id, [...(members.get(line.entry_id) ?? []), line.registration_id]);
    }
  }

  const busy = new Set<string>();
  const picked: Array<{ id: string; round: number }> = [];
  for (const match of candidates) {
    if (picked.length >= Math.max(1, courtCount)) break;
    const players = [
      ...(members.get(match.entry_a ?? "") ?? []),
      ...(members.get(match.entry_b ?? "") ?? []),
    ];
    if (players.some((player) => busy.has(player))) continue;
    for (const player of players) busy.add(player);
    picked.push({ id: match.id, round: match.round });
  }
  if (picked.length === 0) return null;

  const last = await db
    .prepare("SELECT COALESCE(MAX(ordinal), 0) AS max_ordinal FROM series WHERE tournament_id = ? AND phase = 'timed'")
    .bind(tournamentId)
    .all<{ max_ordinal: number }>();
  const ordinal = (last.results?.[0]?.max_ordinal ?? 0) + 1;
  const round = Math.min(...picked.map((match) => match.round));
  const seriesId = id("ser");

  await db.batch([
    db
      .prepare(
        `INSERT INTO series (id, tournament_id, phase, round, ordinal, created_at, updated_at)
         VALUES (?, ?, 'timed', ?, ?, ?, ?)`,
      )
      .bind(seriesId, tournamentId, round, ordinal, now, now),
    db
      .prepare(
        `UPDATE matches SET series_id = ?, updated_at = ?
          WHERE id IN (${picked.map(() => "?").join(",")})`,
      )
      .bind(seriesId, now, ...picked.map((match) => match.id)),
  ]);

  return {
    id: seriesId,
    ordinal,
    matches: picked.length,
    rounds: [...new Set(picked.map((match) => match.round))].sort((a, b) => a - b),
    round,
  };
}

/** Série préparée qui n'a pas démarré : ses matchs retournent dans la file. */
export async function dissolveSeries(db: Db, tournamentId: string, seriesId: string): Promise<void> {
  await db.batch([
    db.prepare("UPDATE matches SET series_id = NULL WHERE series_id = ? AND tournament_id = ?").bind(seriesId, tournamentId),
    db.prepare("DELETE FROM series WHERE id = ? AND tournament_id = ?").bind(seriesId, tournamentId),
  ]);
}

/** Série non démarrée que l'organisation régénère : ses paires et matchs partent. */
export async function discardSeries(db: Db, tournamentId: string, seriesId: string): Promise<void> {
  const used = await db
    .prepare(
      `SELECT entry_a AS entry_id FROM matches WHERE series_id = ?
       UNION
       SELECT entry_b AS entry_id FROM matches WHERE series_id = ?`,
    )
    .bind(seriesId, seriesId)
    .all<{ entry_id: string | null }>();
  const entryIds = [...new Set((used.results ?? []).map((line) => line.entry_id).filter((value): value is string => Boolean(value)))];

  const statements = [
    db
      .prepare("DELETE FROM match_forfeits WHERE match_id IN (SELECT id FROM matches WHERE series_id = ?)")
      .bind(seriesId),
    db.prepare("DELETE FROM matches WHERE series_id = ?").bind(seriesId),
  ];
  if (entryIds.length > 0) {
    const list = `(${entryIds.map(() => "?").join(",")})`;
    statements.push(
      db.prepare(`DELETE FROM entry_members WHERE entry_id IN ${list}`).bind(...entryIds),
      db.prepare(`DELETE FROM entries WHERE id IN ${list}`).bind(...entryIds),
    );
  }
  statements.push(db.prepare("DELETE FROM series WHERE id = ? AND tournament_id = ?").bind(seriesId, tournamentId));
  await db.batch(statements);
}

/**
 * Prépare la série suivante : remet dans la file la série prête non démarrée,
 * complète avec une nouvelle ronde si les terrains ne sont pas remplis, puis
 * forme la série. Une nouvelle ronde demande la validation de série mixte, une
 * seule fois par tournoi.
 */
export async function prepareNextWave({
  db,
  tournamentId,
  settings,
  registrations,
  viewerId,
  now,
  mixedOk = false,
  discardId = null,
}: {
  db: Db;
  tournamentId: string;
  settings: TournamentSettings;
  registrations: RegistrationForDraw[];
  viewerId: string;
  now: number;
  mixedOk?: boolean;
  discardId?: string | null;
}): Promise<PrepareOutcome> {
  const courtCount = Math.max(1, settings.courtCount);

  if (discardId) {
    await discardSeries(db, tournamentId, discardId);
  } else {
    const ready = await db
      .prepare(
        `SELECT s.id FROM series s
          WHERE s.tournament_id = ? AND s.phase = 'timed' AND s.starts_at IS NULL AND s.closed_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM matches m
                             WHERE m.series_id = s.id
                               AND (m.status <> 'scheduled' OR m.score_a IS NOT NULL)))
          ORDER BY s.ordinal DESC LIMIT 1`,
      )
      .bind(tournamentId)
      .all<{ id: string }>();
    for (const line of ready.results ?? []) {
      await dissolveSeries(db, tournamentId, line.id);
    }
  }

  let pooled = await countPooledMatches(tournamentId);
  if (pooled < courtCount) {
    if (registrations.length < 4) {
      if (pooled === 0) return { ok: false, reason: "inscriptions" };
    } else {
      const played = await playedSeriesByRegistration(tournamentId);
      const mixed = mixedSeries(
        registrations.map((registration) => ({
          name: registration.name,
          played: played.get(registration.id) ?? 0,
        })),
      );
      if (mixed.mixed && !mixedOk) return { ok: false, reason: "mixte" };
      if (mixed.mixed) {
        await db
          .prepare("UPDATE tournaments SET mixed_ok = 1, updated_at = ? WHERE id = ?")
          .bind(now, tournamentId)
          .run();
      }

      const counters = await db
        .prepare(
          `SELECT COALESCE(MAX(round), 0) AS max_round, COALESCE(MAX(seq), 0) AS max_seq
             FROM matches WHERE tournament_id = ? AND phase = 'timed'`,
        )
        .bind(tournamentId)
        .all<{ max_round: number; max_seq: number }>();
      const generated = await generateTimedRound({
        db,
        tournamentId,
        settings,
        registrations,
        round: (counters.results?.[0]?.max_round ?? 0) + 1,
        startSeq: (counters.results?.[0]?.max_seq ?? 0) + 1,
        viewerId,
        now,
      });
      pooled += generated.matches;
      if (pooled === 0) return { ok: false, reason: "inscriptions" };
    }
  }

  const wave = await createWaveFromPool({ db, tournamentId, courtCount, now });
  if (!wave) return { ok: false, reason: "inscriptions" };
  return { ok: true, ...wave };
}

/** Nombre de séries terminées par chaque joueur confirmé. */
export async function playedSeriesByRegistration(tournamentId: string): Promise<Map<string, number>> {
  const found = await getDb()
    .prepare(
      `SELECT r.id AS registration_id,
              (SELECT COUNT(DISTINCT COALESCE(m.series_id, 'r' || m.round))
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
