/**
 * Accès base du mode « Défi ».
 *
 * Le schéma de ce mode est créé à la demande : les migrations SQL restent la
 * référence pour le développement et la CLI, mais la base hébergée n'est pas
 * accessible depuis la machine de développement. `ensureDefiSchema()` applique
 * donc les mêmes ajouts (colonne `entries.league_ladder`, table
 * `league_challenges`) une seule fois par instance de Worker.
 */

import { getDb, row, rows } from "./db";
import { effectiveWeight, DEFAULT_LEVEL_GRID } from "@/domain/badminton";
import { isDefiLadder, ladderDiscipline, type DefiLadder } from "@/domain/defi";
import type { TournamentSettings } from "@/domain/types";

let schemaPromise: Promise<void> | null = null;

/** Deux requêtes simultanées peuvent tenter le même DDL : on ignore le doublon. */
async function tolerateDuplicate(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/duplicate column|already exists|duplicate/i.test(message)) throw error;
  }
}

async function applySchema(): Promise<void> {
  const db = getDb();
  const columns = await db.prepare("PRAGMA table_info(entries)").all<{ name: string }>();
  const known = (columns.results ?? []).map((column) => column.name);
  if (!known.includes("league_ladder")) {
    await tolerateDuplicate(() => db.prepare("ALTER TABLE entries ADD COLUMN league_ladder TEXT").run());
  }

  // Une base amorcée avec l'ancienne version peut déjà porter une table
  // `league_challenges` (colonne `discipline`). On la conserve sous un autre nom
  // plutôt que de la supprimer, puis on crée la table attendue ici.
  const existingTable = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'league_challenges'")
    .first<{ name: string }>();
  if (existingTable) {
    const challengeColumns = await db.prepare("PRAGMA table_info(league_challenges)").all<{ name: string }>();
    if (!(challengeColumns.results ?? []).some((column) => column.name === "ladder")) {
      await tolerateDuplicate(() =>
        db.prepare("ALTER TABLE league_challenges RENAME TO league_challenges_legacy").run(),
      );
    }
  }

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS league_challenges (
         id                TEXT PRIMARY KEY,
         tournament_id     TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
         ladder            TEXT NOT NULL,
         challenger_entry  TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
         opponent_entry    TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
         message           TEXT,
         status            TEXT NOT NULL DEFAULT 'pending'
                             CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
         match_id          TEXT REFERENCES matches(id) ON DELETE SET NULL,
         created_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
         created_at        INTEGER NOT NULL,
         responded_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
         responded_at      INTEGER
       )`,
    )
    .run();
  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS league_challenges_by_status ON league_challenges (tournament_id, status)",
    )
    .run();
  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS league_challenges_by_opponent ON league_challenges (opponent_entry)",
    )
    .run();

  // Inscription tableau par tableau : un joueur choisit ceux qu'il joue, sans
  // être engagé sur tous les tableaux ouverts du tournoi.
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS defi_ladder_registrations (
         tournament_id   TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
         ladder          TEXT NOT NULL,
         registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
         created_at      INTEGER NOT NULL,
         PRIMARY KEY (tournament_id, ladder, registration_id)
       )`,
    )
    .run();
  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS defi_ladder_registrations_by_registration ON defi_ladder_registrations (registration_id)",
    )
    .run();
}

export function ensureDefiSchema(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = applySchema().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

export type DefiMember = {
  registrationId: string;
  userId: string | null;
  name: string;
  gender: "female" | "male" | null;
};

export type DefiTeam = {
  id: string;
  name: string;
  ladder: DefiLadder;
  status: "waiting" | "challenged" | "playing" | "closed";
  createdAt: number | null;
  members: DefiMember[];
  memberUserIds: string[];
};

/** Équipes éphémères (toutes disciplines confondues) d'un tournoi. */
export async function listDefiTeams(tournamentId: string): Promise<DefiTeam[]> {
  const teams = await rows<{
    id: string;
    name: string;
    league_ladder: string | null;
    league_status: string | null;
    created_at: number | null;
  }>(
    `SELECT id, name, league_ladder, league_status, created_at
       FROM entries
      WHERE tournament_id = ? AND league_ladder IS NOT NULL
      ORDER BY created_at, name`,
    [tournamentId],
  );

  if (teams.length === 0) return [];

  const members = await rows<{
    entry_id: string;
    registration_id: string;
    user_id: string | null;
    player_name: string;
    gender: "female" | "male" | null;
    position: number;
  }>(
    `SELECT em.entry_id, em.registration_id, r.user_id, r.player_name, u.gender, em.position
       FROM entry_members em
       JOIN registrations r ON r.id = em.registration_id
       LEFT JOIN users u ON u.id = r.user_id
      WHERE em.entry_id IN (
              SELECT id FROM entries WHERE tournament_id = ? AND league_ladder IS NOT NULL
            )
      ORDER BY em.position, r.player_name`,
    [tournamentId],
  );

  return teams
    .filter((team) => isDefiLadder(team.league_ladder))
    .map((team) => {
      const own = members
        .filter((member) => member.entry_id === team.id)
        .map((member) => ({
          registrationId: member.registration_id,
          userId: member.user_id,
          name: member.player_name,
          gender: member.gender,
        }));
      return {
        id: team.id,
        name: team.name,
        ladder: team.league_ladder as DefiLadder,
        status: (team.league_status ?? "waiting") as DefiTeam["status"],
        createdAt: team.created_at,
        members: own,
        memberUserIds: own
          .map((member) => member.userId)
          .filter((userId): userId is string => Boolean(userId)),
      };
    });
}

export type LadderRegistration = {
  ladder: DefiLadder;
  registrationId: string;
};

/** Inscriptions aux tableaux d'un tournoi (un joueur peut en choisir plusieurs). */
export async function listLadderRegistrations(tournamentId: string): Promise<LadderRegistration[]> {
  const found = await rows<{ ladder: string; registration_id: string }>(
    `SELECT ladder, registration_id
       FROM defi_ladder_registrations
      WHERE tournament_id = ?
      ORDER BY created_at`,
    [tournamentId],
  );
  return found
    .filter((entry) => isDefiLadder(entry.ladder))
    .map((entry) => ({ ladder: entry.ladder as DefiLadder, registrationId: entry.registration_id }));
}

/**
 * Inscrit des joueurs à un tableau sans créer de doublon. Utilisé par
 * l'inscription volontaire et par la formation d'équipe, pour qu'un joueur qui
 * forme directement une équipe se retrouve inscrit au tableau correspondant.
 */
export async function addLadderRegistrations(
  tournamentId: string,
  ladder: DefiLadder,
  registrationIds: string[],
): Promise<void> {
  const unique = [...new Set(registrationIds.filter(Boolean))];
  if (unique.length === 0) return;
  const db = getDb();
  const now = Date.now();
  await db.batch(
    unique.map((registrationId) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO defi_ladder_registrations (tournament_id, ladder, registration_id, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .bind(tournamentId, ladder, registrationId, now),
    ),
  );
}

export type DefiChallenge = {
  id: string;
  ladder: DefiLadder;
  challengerEntry: string;
  opponentEntry: string;
  challengerName: string;
  opponentName: string;
  message: string | null;
  status: "pending" | "accepted" | "declined" | "cancelled";
  matchId: string | null;
  createdAt: number;
};

export async function listDefiChallenges(tournamentId: string): Promise<DefiChallenge[]> {
  const found = await rows<{
    id: string;
    ladder: string;
    challenger_entry: string;
    opponent_entry: string;
    challenger_name: string | null;
    opponent_name: string | null;
    message: string | null;
    status: DefiChallenge["status"];
    match_id: string | null;
    created_at: number;
  }>(
    `SELECT c.id, c.ladder, c.challenger_entry, c.opponent_entry,
            ce.name AS challenger_name, oe.name AS opponent_name,
            c.message, c.status, c.match_id, c.created_at
       FROM league_challenges c
       LEFT JOIN entries ce ON ce.id = c.challenger_entry
       LEFT JOIN entries oe ON oe.id = c.opponent_entry
      WHERE c.tournament_id = ?
      ORDER BY c.created_at DESC`,
    [tournamentId],
  );
  return found
    .filter((challenge) => isDefiLadder(challenge.ladder))
    .map((challenge) => ({
      id: challenge.id,
      ladder: challenge.ladder as DefiLadder,
      challengerEntry: challenge.challenger_entry,
      opponentEntry: challenge.opponent_entry,
      challengerName: challenge.challenger_name ?? "Équipe",
      opponentName: challenge.opponent_name ?? "Équipe",
      message: challenge.message,
      status: challenge.status,
      matchId: challenge.match_id,
      createdAt: challenge.created_at,
    }));
}

export type DefiStandingRow = {
  registrationId: string;
  userId: string | null;
  name: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  weight: number;
  rank: number;
};

type StandingPlayer = {
  registrationId: string;
  userId: string | null;
  name: string;
  gender: "female" | "male" | null;
  level: string | null;
  licence: string | null;
  weightEstimate: number | null;
};

async function defiPlayers(tournamentId: string): Promise<StandingPlayer[]> {
  return rows<StandingPlayer>(
    `SELECT r.id AS registrationId, r.user_id AS userId, r.player_name AS name,
            u.gender, u.level, u.licence, u.weight_estimate AS weightEstimate
       FROM registrations r
       LEFT JOIN users u ON u.id = r.user_id
      WHERE r.tournament_id = ? AND r.status = 'confirmed'`,
    [tournamentId],
  );
}

/**
 * Classement individuel d'un tableau de défi, calculé à la lecture.
 *
 * Barème : en mode « points », victoire/nul/défaite du tournoi ; en mode
 * « fédéral », une victoire rapporte le poids moyen des adversaires battus et
 * une défaite ne rapporte rien. Départage : points, victoires, poids, nom.
 */
export async function defiStandings(
  tournamentId: string,
  ladder: DefiLadder,
  settings: TournamentSettings,
): Promise<DefiStandingRow[]> {
  const [players, teams, matches, links, ladderPlayers] = await Promise.all([
    defiPlayers(tournamentId),
    rows<{ id: string }>(
      "SELECT id FROM entries WHERE tournament_id = ? AND league_ladder = ?",
      [tournamentId, ladder],
    ),
    rows<{ entry_a: string | null; entry_b: string | null; score_a: number | null; score_b: number | null }>(
      `SELECT entry_a, entry_b, score_a, score_b
         FROM matches
        WHERE tournament_id = ? AND phase = 'league' AND discipline = ? AND status = 'finished'`,
      [tournamentId, ladder],
    ),
    rows<{ entry_id: string; registration_id: string }>(
      `SELECT em.entry_id, em.registration_id
         FROM entry_members em
         JOIN entries e ON e.id = em.entry_id
        WHERE e.tournament_id = ? AND e.league_ladder = ?`,
      [tournamentId, ladder],
    ),
    rows<{ registration_id: string }>(
      "SELECT registration_id FROM defi_ladder_registrations WHERE tournament_id = ? AND ladder = ?",
      [tournamentId, ladder],
    ),
  ]);

  const playerById = new Map(players.map((player) => [player.registrationId, player]));
  const membersByEntry = new Map<string, string[]>();
  for (const link of links) {
    const list = membersByEntry.get(link.entry_id) ?? [];
    list.push(link.registration_id);
    membersByEntry.set(link.entry_id, list);
  }

  // Seuls les joueurs inscrits à ce tableau entrent au classement : un simple
  // open ne doit pas afficher les joueurs de double. Un joueur inscrit mais
  // encore sans équipe figure à zéro, ce qui rend son inscription visible.
  const blankRow = (player: StandingPlayer): DefiStandingRow => ({
    registrationId: player.registrationId,
    userId: player.userId,
    name: player.name,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    points: 0,
    weight: effectiveWeight(
      {
        licence: (player.licence as "licensed" | "non_licensed" | "leisure" | null) ?? null,
        level: player.level,
        weightEstimate: player.weightEstimate,
      },
      DEFAULT_LEVEL_GRID,
    ),
    rank: 0,
  });

  const rowsById = new Map<string, DefiStandingRow>();
  for (const registration of ladderPlayers) {
    const player = playerById.get(registration.registration_id);
    if (player) rowsById.set(registration.registration_id, blankRow(player));
  }
  for (const team of teams) {
    for (const registrationId of membersByEntry.get(team.id) ?? []) {
      const player = playerById.get(registrationId);
      if (!player || rowsById.has(registrationId)) continue;
      rowsById.set(registrationId, blankRow(player));
    }
  }

  const weightOf = (registrationId: string) => rowsById.get(registrationId)?.weight ?? 0;

  for (const match of matches) {
    const sideA = (match.entry_a ? membersByEntry.get(match.entry_a) : undefined) ?? [];
    const sideB = (match.entry_b ? membersByEntry.get(match.entry_b) : undefined) ?? [];
    if (sideA.length === 0 || sideB.length === 0) continue;
    const scoreA = match.score_a ?? 0;
    const scoreB = match.score_b ?? 0;

    const credit = (side: string[], opponent: string[], won: boolean, drawn: boolean) => {
      const averageOpponent =
        opponent.reduce((total, registrationId) => total + weightOf(registrationId), 0) /
        Math.max(1, opponent.length);
      for (const registrationId of side) {
        const line = rowsById.get(registrationId);
        if (!line) continue;
        line.played += 1;
        if (drawn) {
          line.draws += 1;
          line.points += settings.pointsDraw;
        } else if (won) {
          line.wins += 1;
          line.points += settings.scoringMode === "federal" ? averageOpponent : settings.pointsWin;
        } else {
          line.losses += 1;
          line.points += settings.scoringMode === "federal" ? 0 : settings.pointsLoss;
        }
      }
    };

    if (scoreA === scoreB) {
      credit(sideA, sideB, false, true);
      credit(sideB, sideA, false, true);
    } else if (scoreA > scoreB) {
      credit(sideA, sideB, true, false);
      credit(sideB, sideA, false, false);
    } else {
      credit(sideB, sideA, true, false);
      credit(sideA, sideB, false, false);
    }
  }

  const list = [...rowsById.values()].map((line) => ({
    ...line,
    points: Math.round(line.points * 10) / 10,
  }));
  list.sort(
    (a, b) =>
      b.points - a.points ||
      b.wins - a.wins ||
      b.weight - a.weight ||
      a.name.localeCompare(b.name, "fr"),
  );
  return list.map((line, index) => ({ ...line, rank: index + 1 }));
}

export async function defiTeamById(tournamentId: string, entryId: string) {
  return row<{
    id: string;
    name: string;
    league_ladder: string | null;
    league_status: string | null;
  }>(
    "SELECT id, name, league_ladder, league_status FROM entries WHERE id = ? AND tournament_id = ?",
    [entryId, tournamentId],
  );
}

export async function defiEntryMemberIds(entryId: string): Promise<string[]> {
  const found = await rows<{ registration_id: string }>(
    "SELECT registration_id FROM entry_members WHERE entry_id = ?",
    [entryId],
  );
  return found.map((member) => member.registration_id);
}

/** Discipline stockée sur une entrée de défi : simple ou double. */
export function entryDiscipline(ladder: DefiLadder): "singles" | "doubles" {
  return ladderDiscipline(ladder);
}
