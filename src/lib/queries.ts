import { rows, row } from "./db";
import { ensureSeriesSchema } from "./schema";
import type { TournamentFormat, TournamentStatus } from "@/domain/types";

export type TournamentRecord = {
  id: string;
  name: string;
  description: string | null;
  venue_id: string | null;
  venue_name: string | null;
  format: TournamentFormat;
  status: TournamentStatus;
  start_date: number | null;
  end_date: number | null;
  max_participants: number | null;
  structure_generated: number;
  settings: string;
  club_id: string | null;
  club_name: string | null;
  created_at: number;
};

const TOURNAMENT_COLUMNS = `t.id, t.name, t.description, t.venue_id, v.name AS venue_name,
  t.format, t.status, t.start_date, t.end_date, t.max_participants, t.structure_generated,
  t.settings, t.club_id, c.name AS club_name, t.created_at`;

export async function listTournaments(options: { status?: TournamentStatus[] } = {}): Promise<TournamentRecord[]> {
  const filter =
    options.status && options.status.length > 0
      ? `WHERE t.status IN (${options.status.map(() => "?").join(",")})`
      : "";
  return rows<TournamentRecord>(
    `SELECT ${TOURNAMENT_COLUMNS}
       FROM tournaments t
       LEFT JOIN venues v ON v.id = t.venue_id
       LEFT JOIN clubs c ON c.id = t.club_id
       ${filter}
      ORDER BY (t.start_date IS NULL), t.start_date, t.created_at`,
    options.status ?? [],
  );
}

export async function getTournament(tournamentId: string): Promise<TournamentRecord | null> {
  return row<TournamentRecord>(
    `SELECT ${TOURNAMENT_COLUMNS}
       FROM tournaments t
       LEFT JOIN venues v ON v.id = t.venue_id
       LEFT JOIN clubs c ON c.id = t.club_id
      WHERE t.id = ?`,
    [tournamentId],
  );
}

export type RegistrationRecord = {
  id: string;
  tournament_id: string;
  user_id: string;
  player_name: string;
  status: "pending" | "confirmed" | "waitlist" | "cancelled";
  is_seed: number;
  seed_rank: number | null;
  partner_id: string | null;
  created_at: number;
  club_name: string | null;
  level: string | null;
  gender: "female" | "male" | null;
  weight_estimate: number | null;
  licence: string | null;
};

export async function listRegistrations(tournamentId: string): Promise<RegistrationRecord[]> {
  return rows<RegistrationRecord>(
    `SELECT r.*, c.name AS club_name, u.level, u.gender, u.weight_estimate, u.licence
       FROM registrations r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN clubs c ON c.id = u.club_id
      WHERE r.tournament_id = ? AND r.status <> 'cancelled'
      ORDER BY r.status, r.seed_rank IS NULL, r.seed_rank, r.player_name`,
    [tournamentId],
  );
}

export async function myRegistration(tournamentId: string, userId: string): Promise<RegistrationRecord | null> {
  return row<RegistrationRecord>(
    "SELECT * FROM registrations WHERE tournament_id = ? AND user_id = ? AND status <> 'cancelled'",
    [tournamentId, userId],
  );
}

export async function registrationCounts(): Promise<Map<string, number>> {
  const found = await rows<{ tournament_id: string; total: number }>(
    "SELECT tournament_id, COUNT(*) AS total FROM registrations WHERE status IN ('confirmed', 'pending') GROUP BY tournament_id",
  );
  return new Map(found.map((entry) => [entry.tournament_id, entry.total]));
}

export type EntryRecord = {
  id: string;
  tournament_id: string;
  name: string;
  pool_index: number | null;
  seed_rank: number | null;
  round_index: number | null;
  is_joker: number;
  members: string | null;
};

export async function listEntries(tournamentId: string): Promise<EntryRecord[]> {
  return rows<EntryRecord>(
    `SELECT e.id, e.tournament_id, e.name, e.pool_index, e.seed_rank, e.round_index, e.is_joker,
            (SELECT GROUP_CONCAT(r.player_name, ' / ')
               FROM entry_members em JOIN registrations r ON r.id = em.registration_id
              WHERE em.entry_id = e.id) AS members
       FROM entries e
      WHERE e.tournament_id = ?
      ORDER BY (e.round_index IS NULL), e.round_index, (e.pool_index IS NULL), e.pool_index, e.name`,
    [tournamentId],
  );
}

/** Entrées du tournoi dont le joueur est membre (identifiants d'équipes). */
export async function myEntryIds(tournamentId: string, userId: string): Promise<string[]> {
  const found = await rows<{ entry_id: string }>(
    `SELECT DISTINCT em.entry_id
       FROM entry_members em
       JOIN registrations r ON r.id = em.registration_id
      WHERE r.user_id = ? AND r.tournament_id = ?`,
    [userId, tournamentId],
  );
  return found.map((entry) => entry.entry_id);
}

export type MatchRecord = {
  id: string;
  tournament_id: string;
  seq: number;
  phase: "pool" | "bracket" | "timed" | "interclub" | "league";
  pool_index: number | null;
  round: number;
  label: string;
  entry_a: string | null;
  entry_b: string | null;
  entry_a_name: string | null;
  entry_b_name: string | null;
  score_a: number | null;
  score_b: number | null;
  status: "scheduled" | "running" | "finished";
  court: number | null;
  scheduled_at: number | null;
  pending_score_a: number | null;
  pending_score_b: number | null;
  pending_side: "A" | "B" | null;
  pending_by: string | null;
  discipline: string | null;
  series_id: string | null;
  forfeit_side: "A" | "B" | null;
};

export type SeriesRecord = {
  id: string;
  tournament_id: string;
  phase: "pool" | "timed" | "bracket";
  round: number;
  starts_at: number | null;
  ends_at: number | null;
  closed_at: number | null;
  mixed_confirmed: number;
  created_at: number;
};

/** Séries d'un tournoi : une ligne par ronde, avec son chrono. */
export async function listSeries(tournamentId: string): Promise<SeriesRecord[]> {
  await ensureSeriesSchema();
  return rows<SeriesRecord>(
    `SELECT id, tournament_id, phase, round, starts_at, ends_at, closed_at, mixed_confirmed, created_at
       FROM series WHERE tournament_id = ? ORDER BY round, phase`,
    [tournamentId],
  );
}

export async function listMatches(tournamentId: string): Promise<MatchRecord[]> {
  return rows<MatchRecord>(
    `SELECT m.*, ea.name AS entry_a_name, eb.name AS entry_b_name
       FROM matches m
       LEFT JOIN entries ea ON ea.id = m.entry_a
       LEFT JOIN entries eb ON eb.id = m.entry_b
      WHERE m.tournament_id = ?
      ORDER BY m.round, m.seq`,
    [tournamentId],
  );
}

export type NotificationRecord = {
  id: string;
  kind: "announcement" | "registration" | "match" | "system";
  title: string;
  body: string;
  tournament_id: string | null;
  tournament_name: string | null;
  created_at: number;
  read_at: number | null;
};

export async function listNotifications(userId: string, limit = 30): Promise<NotificationRecord[]> {
  return rows<NotificationRecord>(
    `SELECT id, kind, title, body, tournament_id, tournament_name, created_at, read_at
       FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    [userId, limit],
  );
}

export async function unreadNotifications(userId: string): Promise<number> {
  const found = await row<{ total: number }>(
    "SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL",
    [userId],
  );
  return found?.total ?? 0;
}

export type MyTournamentRecord = {
  id: string;
  name: string;
  status: TournamentStatus;
  start_date: number | null;
  venue_name: string | null;
  registration_status: "pending" | "confirmed" | "waitlist";
  pool_index: number | null;
};

export async function myTournaments(userId: string): Promise<MyTournamentRecord[]> {
  return rows<MyTournamentRecord>(
    `SELECT t.id, t.name, t.status, t.start_date, v.name AS venue_name, r.status AS registration_status,
            (SELECT e.pool_index FROM entries e
               JOIN entry_members em ON em.entry_id = e.id
               JOIN registrations r2 ON r2.id = em.registration_id
              WHERE r2.user_id = r.user_id AND e.tournament_id = t.id
              LIMIT 1) AS pool_index
       FROM registrations r
       JOIN tournaments t ON t.id = r.tournament_id
       LEFT JOIN venues v ON v.id = t.venue_id
      WHERE r.user_id = ? AND r.status <> 'cancelled'
      ORDER BY (t.start_date IS NULL), t.start_date`,
    [userId],
  );
}

export type MyMatchRecord = {
  id: string;
  tournament_id: string;
  tournament_name: string;
  label: string;
  entry_a_name: string | null;
  entry_b_name: string | null;
  status: "scheduled" | "running" | "finished";
  score_a: number | null;
  score_b: number | null;
  court: number | null;
  scheduled_at: number | null;
  round: number;
};

export async function nextMatchFor(userId: string): Promise<MyMatchRecord | null> {
  return row<MyMatchRecord>(
    `SELECT m.id, m.tournament_id, t.name AS tournament_name, m.label,
            ea.name AS entry_a_name, eb.name AS entry_b_name, m.status,
            m.score_a, m.score_b, m.court, m.scheduled_at, m.round
       FROM matches m
       JOIN tournaments t ON t.id = m.tournament_id
       LEFT JOIN entries ea ON ea.id = m.entry_a
       LEFT JOIN entries eb ON eb.id = m.entry_b
       JOIN entry_members em ON em.entry_id = m.entry_a OR em.entry_id = m.entry_b
       JOIN registrations r ON r.id = em.registration_id
      WHERE r.user_id = ? AND m.status IN ('scheduled', 'running')
      ORDER BY (m.scheduled_at IS NULL), m.scheduled_at, m.round, m.seq
      LIMIT 1`,
    [userId],
  );
}

export async function playerStats(userId: string): Promise<{ played: number; won: number }> {
  const found = await row<{ played: number; won: number }>(
    `SELECT COUNT(*) AS played,
            SUM(CASE
                  WHEN (m.entry_a IN (SELECT em.entry_id FROM entry_members em JOIN registrations r ON r.id = em.registration_id WHERE r.user_id = ?)
                        AND m.score_a > m.score_b)
                    OR (m.entry_b IN (SELECT em.entry_id FROM entry_members em JOIN registrations r ON r.id = em.registration_id WHERE r.user_id = ?)
                        AND m.score_b > m.score_a)
                  THEN 1 ELSE 0 END) AS won
       FROM matches m
      WHERE m.status = 'finished'
        AND (m.entry_a IN (SELECT em.entry_id FROM entry_members em JOIN registrations r ON r.id = em.registration_id WHERE r.user_id = ?)
          OR m.entry_b IN (SELECT em.entry_id FROM entry_members em JOIN registrations r ON r.id = em.registration_id WHERE r.user_id = ?))`,
    [userId, userId, userId, userId],
  );
  return { played: found?.played ?? 0, won: found?.won ?? 0 };
}
