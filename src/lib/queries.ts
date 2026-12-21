import { batchRows, firstOf, row, rows, type Statement } from "./db";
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

const SQL_TOURNAMENTS = `SELECT ${TOURNAMENT_COLUMNS}
       FROM tournaments t
       LEFT JOIN venues v ON v.id = t.venue_id
       LEFT JOIN clubs c ON c.id = t.club_id`;

const SQL_TOURNAMENT_BY_ID = `${SQL_TOURNAMENTS} WHERE t.id = ?`;

export async function listTournaments(options: { status?: TournamentStatus[] } = {}): Promise<TournamentRecord[]> {
  const filter =
    options.status && options.status.length > 0
      ? `WHERE t.status IN (${options.status.map(() => "?").join(",")})`
      : "";
  return rows<TournamentRecord>(
    `${SQL_TOURNAMENTS}
       ${filter}
      ORDER BY (t.start_date IS NULL), t.start_date, t.created_at`,
    options.status ?? [],
  );
}

export async function getTournament(tournamentId: string): Promise<TournamentRecord | null> {
  return row<TournamentRecord>(SQL_TOURNAMENT_BY_ID, [tournamentId]);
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

const SQL_REGISTRATIONS = `SELECT r.*, c.name AS club_name, u.level, u.gender, u.weight_estimate, u.licence
       FROM registrations r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN clubs c ON c.id = u.club_id
      WHERE r.tournament_id = ? AND r.status <> 'cancelled'
      ORDER BY r.status, r.seed_rank IS NULL, r.seed_rank, r.player_name`;

export async function listRegistrations(tournamentId: string): Promise<RegistrationRecord[]> {
  return rows<RegistrationRecord>(SQL_REGISTRATIONS, [tournamentId]);
}

const SQL_MY_REGISTRATION =
  "SELECT * FROM registrations WHERE tournament_id = ? AND user_id = ? AND status <> 'cancelled'";

export async function myRegistration(tournamentId: string, userId: string): Promise<RegistrationRecord | null> {
  return row<RegistrationRecord>(SQL_MY_REGISTRATION, [tournamentId, userId]);
}

const SQL_REGISTRATION_COUNTS =
  "SELECT tournament_id, COUNT(*) AS total FROM registrations WHERE status IN ('confirmed', 'pending') GROUP BY tournament_id";

export async function registrationCounts(): Promise<Map<string, number>> {
  const found = await rows<{ tournament_id: string; total: number }>(SQL_REGISTRATION_COUNTS);
  return countMap(found);
}

function countMap(found: Array<{ tournament_id: string; total: number }>): Map<string, number> {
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
  /** Identifiants d'inscription des membres, séparés par une virgule. */
  member_ids: string | null;
};

const SQL_ENTRIES = `SELECT e.id, e.tournament_id, e.name, e.pool_index, e.seed_rank, e.round_index, e.is_joker,
            (SELECT GROUP_CONCAT(r.player_name, ' / ')
               FROM entry_members em JOIN registrations r ON r.id = em.registration_id
              WHERE em.entry_id = e.id) AS members,
            (SELECT GROUP_CONCAT(em.registration_id, ',')
               FROM entry_members em
              WHERE em.entry_id = e.id) AS member_ids
       FROM entries e
      WHERE e.tournament_id = ?
      ORDER BY (e.round_index IS NULL), e.round_index, (e.pool_index IS NULL), e.pool_index, e.name`;

export async function listEntries(tournamentId: string): Promise<EntryRecord[]> {
  return rows<EntryRecord>(SQL_ENTRIES, [tournamentId]);
}

const SQL_MY_ENTRY_IDS = `SELECT DISTINCT em.entry_id
       FROM entry_members em
       JOIN registrations r ON r.id = em.registration_id
      WHERE r.user_id = ? AND r.tournament_id = ?`;

/** Entrées du tournoi dont le joueur est membre (identifiants d'équipes). */
export async function myEntryIds(tournamentId: string, userId: string): Promise<string[]> {
  const found = await rows<{ entry_id: string }>(SQL_MY_ENTRY_IDS, [userId, tournamentId]);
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
  started_at: number | null;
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
  ordinal: number;
  starts_at: number | null;
  ends_at: number | null;
  closed_at: number | null;
  mixed_confirmed: number;
  created_at: number;
};

const SQL_MATCHES = `SELECT m.*, ea.name AS entry_a_name, eb.name AS entry_b_name
       FROM matches m
       LEFT JOIN entries ea ON ea.id = m.entry_a
       LEFT JOIN entries eb ON eb.id = m.entry_b
      WHERE m.tournament_id = ?
      ORDER BY m.round, m.seq`;

/** Séries d'un tournoi : une ligne par série, avec son chrono et son numéro. */
export async function listSeries(tournamentId: string): Promise<SeriesRecord[]> {
  await ensureSeriesSchema();
  return rows<SeriesRecord>(
    `SELECT id, tournament_id, phase, round, ordinal, starts_at, ends_at, closed_at, mixed_confirmed, created_at
       FROM series WHERE tournament_id = ? ORDER BY ordinal, round, phase`,
    [tournamentId],
  );
}

export async function listMatches(tournamentId: string): Promise<MatchRecord[]> {
  return rows<MatchRecord>(SQL_MATCHES, [tournamentId]);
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

const SQL_NOTIFICATIONS = `SELECT id, kind, title, body, tournament_id, tournament_name, created_at, read_at
       FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`;

const SQL_UNREAD = "SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL";

export async function listNotifications(userId: string, limit = 30): Promise<NotificationRecord[]> {
  return rows<NotificationRecord>(SQL_NOTIFICATIONS, [userId, limit]);
}

export async function unreadNotifications(userId: string): Promise<number> {
  const found = await row<{ total: number }>(SQL_UNREAD, [userId]);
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

const SQL_MY_TOURNAMENTS = `SELECT t.id, t.name, t.status, t.start_date, v.name AS venue_name, r.status AS registration_status,
            (SELECT e.pool_index FROM entries e
               JOIN entry_members em ON em.entry_id = e.id
               JOIN registrations r2 ON r2.id = em.registration_id
              WHERE r2.user_id = r.user_id AND e.tournament_id = t.id
              LIMIT 1) AS pool_index
       FROM registrations r
       JOIN tournaments t ON t.id = r.tournament_id
       LEFT JOIN venues v ON v.id = t.venue_id
      WHERE r.user_id = ? AND r.status <> 'cancelled'
      ORDER BY (t.start_date IS NULL), t.start_date`;

export async function myTournaments(userId: string): Promise<MyTournamentRecord[]> {
  return rows<MyTournamentRecord>(SQL_MY_TOURNAMENTS, [userId]);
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

const SQL_NEXT_MATCH = `SELECT m.id, m.tournament_id, t.name AS tournament_name, m.label,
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
      LIMIT 1`;

export async function nextMatchFor(userId: string): Promise<MyMatchRecord | null> {
  return row<MyMatchRecord>(SQL_NEXT_MATCH, [userId]);
}

const SQL_PLAYER_STATS = `SELECT COUNT(*) AS played,
            SUM(CASE
                  WHEN (m.entry_a IN (SELECT em.entry_id FROM entry_members em JOIN registrations r ON r.id = em.registration_id WHERE r.user_id = ?)
                        AND m.score_a > m.score_b)
                    OR (m.entry_b IN (SELECT em.entry_id FROM entry_members em JOIN registrations r ON r.id = em.registration_id WHERE r.user_id = ?)
                        AND m.score_b > m.score_a)
                  THEN 1 ELSE 0 END) AS won
       FROM matches m
      WHERE m.status = 'finished'
        AND (m.entry_a IN (SELECT em.entry_id FROM entry_members em JOIN registrations r ON r.id = em.registration_id WHERE r.user_id = ?)
          OR m.entry_b IN (SELECT em.entry_id FROM entry_members em JOIN registrations r ON r.id = em.registration_id WHERE r.user_id = ?))`;

export async function playerStats(userId: string): Promise<{ played: number; won: number }> {
  const found = await row<{ played: number; won: number }>(SQL_PLAYER_STATS, [
    userId,
    userId,
    userId,
    userId,
  ]);
  return { played: found?.played ?? 0, won: found?.won ?? 0 };
}

/* -------------------------------------------------------------------------- */
/*                       Pages : une seule série de requêtes                  */
/* -------------------------------------------------------------------------- */
/*
 * Chaque requête D1 est un aller-retour. Les fonctions ci-dessous regroupent
 * les requêtes indépendantes d'une même page dans un seul `batch`, ce qui
 * raccourcit l'affichage sans changer une seule ligne du rendu.
 */

/** Bandeau du shell : dernières notifications et compteur de non-lues. */
export async function shellData(
  userId: string,
  limit = 20,
): Promise<{ notifications: NotificationRecord[]; unread: number }> {
  const [notifications, unread] = await batchRows<NotificationRecord | { total: number }>([
    { query: SQL_NOTIFICATIONS, params: [userId, limit] },
    { query: SQL_UNREAD, params: [userId] },
  ]);
  const counts = (unread ?? []) as Array<{ total: number }>;
  return {
    notifications: (notifications ?? []) as NotificationRecord[],
    unread: counts[0]?.total ?? 0,
  };
}

/** Page d'accueil : tournois du joueur, prochain match, bilan, nouvelles. */
export async function dashboardData(userId: string): Promise<{
  mine: MyTournamentRecord[];
  nextMatch: MyMatchRecord | null;
  stats: { played: number; won: number };
  notifications: NotificationRecord[];
  unread: number;
}> {
  const [mine, next, stats, notifications, unread] = await batchRows([
    { query: SQL_MY_TOURNAMENTS, params: [userId] },
    { query: SQL_NEXT_MATCH, params: [userId] },
    { query: SQL_PLAYER_STATS, params: [userId, userId, userId, userId] },
    { query: SQL_NOTIFICATIONS, params: [userId, 3] },
    { query: SQL_UNREAD, params: [userId] },
  ]);
  const totals = firstOf<{ played: number; won: number }>(stats);
  const counts = firstOf<{ total: number }>(unread);
  return {
    mine: (mine ?? []) as MyTournamentRecord[],
    nextMatch: firstOf<MyMatchRecord>(next),
    stats: { played: totals?.played ?? 0, won: totals?.won ?? 0 },
    notifications: (notifications ?? []) as NotificationRecord[],
    unread: counts?.total ?? 0,
  };
}

/** Liste des tournois : catalogue, effectifs et inscriptions du joueur. */
export async function tournamentIndex(userId: string): Promise<{
  tournaments: TournamentRecord[];
  counts: Map<string, number>;
  mine: MyTournamentRecord[];
}> {
  const [tournaments, counts, mine] = await batchRows([
    {
      query: `${SQL_TOURNAMENTS}
      ORDER BY (t.start_date IS NULL), t.start_date, t.created_at`,
    },
    { query: SQL_REGISTRATION_COUNTS },
    { query: SQL_MY_TOURNAMENTS, params: [userId] },
  ]);
  return {
    tournaments: (tournaments ?? []) as TournamentRecord[],
    counts: countMap((counts ?? []) as Array<{ tournament_id: string; total: number }>),
    mine: (mine ?? []) as MyTournamentRecord[],
  };
}

/** Fiche tournoi côté joueur : tournoi, inscrits, équipes, matchs, ma place. */
export async function tournamentOverview(
  tournamentId: string,
  userId: string,
): Promise<{
  tournament: TournamentRecord | null;
  registrations: RegistrationRecord[];
  entries: EntryRecord[];
  matches: MatchRecord[];
  registration: RegistrationRecord | null;
  myEntries: string[];
}> {
  const [tournament, registrations, entries, matches, registration, myEntries] = await batchRows([
    { query: SQL_TOURNAMENT_BY_ID, params: [tournamentId] },
    { query: SQL_REGISTRATIONS, params: [tournamentId] },
    { query: SQL_ENTRIES, params: [tournamentId] },
    { query: SQL_MATCHES, params: [tournamentId] },
    { query: SQL_MY_REGISTRATION, params: [tournamentId, userId] },
    { query: SQL_MY_ENTRY_IDS, params: [userId, tournamentId] },
  ]);
  return {
    tournament: firstOf<TournamentRecord>(tournament),
    registrations: (registrations ?? []) as RegistrationRecord[],
    entries: (entries ?? []) as EntryRecord[],
    matches: (matches ?? []) as MatchRecord[],
    registration: firstOf<RegistrationRecord>(registration),
    myEntries: ((myEntries ?? []) as Array<{ entry_id: string }>).map((entry) => entry.entry_id),
  };
}

/** Page des notifications : liste longue et compteur. */
export async function notificationFeed(
  userId: string,
  limit = 50,
): Promise<{ notifications: NotificationRecord[]; unread: number }> {
  const [notifications, unread] = await batchRows([
    { query: SQL_NOTIFICATIONS, params: [userId, limit] },
    { query: SQL_UNREAD, params: [userId] },
  ]);
  const counts = firstOf<{ total: number }>(unread);
  return {
    notifications: (notifications ?? []) as NotificationRecord[],
    unread: counts?.total ?? 0,
  };
}

const SQL_PLAYER_CHOICES = "SELECT id, name FROM users WHERE deleted_at IS NULL ORDER BY name LIMIT 300";
const SQL_ATTENDANCE = "SELECT registration_id FROM tournament_attendance WHERE tournament_id = ?";
const SQL_SERIES = `SELECT id, tournament_id, phase, round, ordinal, starts_at, ends_at, closed_at, mixed_confirmed, created_at
       FROM series WHERE tournament_id = ? ORDER BY ordinal, round, phase`;

/** Fiche de gestion d'un tournoi : tout ce que l'écran d'organisation affiche. */
export async function manageTournamentData(tournamentId: string): Promise<{
  tournament: TournamentRecord | null;
  registrations: RegistrationRecord[];
  entries: EntryRecord[];
  matches: MatchRecord[];
  players: Array<{ id: string; name: string }>;
  series: SeriesRecord[];
  attendance: Array<{ registration_id: string }>;
}> {
  await ensureSeriesSchema();
  const [tournament, registrations, entries, matches, players, series, attendance] = await batchRows([
    { query: SQL_TOURNAMENT_BY_ID, params: [tournamentId] },
    { query: SQL_REGISTRATIONS, params: [tournamentId] },
    { query: SQL_ENTRIES, params: [tournamentId] },
    { query: SQL_MATCHES, params: [tournamentId] },
    { query: SQL_PLAYER_CHOICES },
    { query: SQL_SERIES, params: [tournamentId] },
    { query: SQL_ATTENDANCE, params: [tournamentId] },
  ]);
  return {
    tournament: firstOf<TournamentRecord>(tournament),
    registrations: (registrations ?? []) as RegistrationRecord[],
    entries: (entries ?? []) as EntryRecord[],
    matches: (matches ?? []) as MatchRecord[],
    players: (players ?? []) as Array<{ id: string; name: string }>,
    series: (series ?? []) as SeriesRecord[],
    attendance: (attendance ?? []) as Array<{ registration_id: string }>,
  };
}

/** Écran « Aujourd'hui » de l'organisation : tournois actifs et leurs matchs. */
export async function todayMatches(): Promise<
  Array<{ tournament: TournamentRecord; matches: MatchRecord[] }>
> {
  const active = await rows<TournamentRecord>(
    `${SQL_TOURNAMENTS}
       WHERE t.status IN (?, ?)
      ORDER BY (t.start_date IS NULL), t.start_date, t.created_at`,
    ["running", "open"],
  );
  if (active.length === 0) return [];
  const statements: Statement[] = active.map((tournament) => ({
    query: SQL_MATCHES,
    params: [tournament.id],
  }));
  const results = await batchRows<MatchRecord>(statements);
  return active.map((tournament, index) => ({
    tournament,
    matches: results[index] ?? [],
  }));
}
