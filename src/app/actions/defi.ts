"use server";

/**
 * Actions du mode « Défi ».
 *
 * Le principe est volontairement le même pour tout le monde : on forme une
 * équipe éphémère, on défie une équipe en attente, l'adversaire accepte, un
 * joueur propose le score et l'autre camp le confirme. L'organisation peut
 * faire chacun de ces gestes à la place des joueurs et trancher un score.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer, type Viewer } from "@/lib/auth";
import { getDb, id, row, rows, write } from "@/lib/db";
import { canScoreTournament, isStaff } from "@/domain/permissions";
import { parseSettings, type TournamentSettings } from "@/domain/types";
import { sendPushToUsers } from "@/lib/push";
import {
  isDefiLadder,
  ladderAcceptsGender,
  ladderDiscipline,
  type DefiLadder,
} from "@/domain/defi";
import { addLadderRegistrations, ensureDefiSchema, listDefiTeams } from "@/lib/defi";
import { getTournament, listRegistrations, type RegistrationRecord } from "@/lib/queries";
import { cleanText, clampInt } from "@/lib/security";

type Tournament = NonNullable<Awaited<ReturnType<typeof getTournament>>>;

function safeReturn(formData: FormData): string {
  const raw = String(formData.get("returnTo") ?? "").trim();
  return raw.startsWith("/") && !raw.startsWith("//") ? raw : "/tournois";
}

function fail(returnTo: string, code: string): never {
  redirect(`${returnTo}?defi=${code}`);
}

async function loadContext(formData: FormData): Promise<{
  viewer: Viewer;
  tournament: Tournament;
  settings: TournamentSettings;
  returnTo: string;
}> {
  const viewer = await requireViewer();
  const returnTo = safeReturn(formData);
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const tournament = await getTournament(tournamentId);
  if (!tournament) fail(returnTo, "introuvable");
  if (tournament.format !== "championship") fail(returnTo, "format");
  await ensureDefiSchema();
  return { viewer, tournament, settings: parseSettings(tournament.settings), returnTo };
}

function canDrive(viewer: Viewer, tournament: Tournament): boolean {
  return isStaff(viewer.role) && canScoreTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id);
}

async function isEntryMember(entryId: string, userId: string): Promise<boolean> {
  const found = await row<{ ok: number }>(
    `SELECT 1 AS ok
       FROM entry_members em
       JOIN registrations r ON r.id = em.registration_id
      WHERE em.entry_id = ? AND r.user_id = ?
      LIMIT 1`,
    [entryId, userId],
  );
  return Boolean(found);
}

async function memberUserIds(entryId: string): Promise<string[]> {
  const found = await rows<{ user_id: string | null }>(
    `SELECT r.user_id
       FROM entry_members em
       JOIN registrations r ON r.id = em.registration_id
      WHERE em.entry_id = ?`,
    [entryId],
  );
  return found.map((member) => member.user_id).filter((userId): userId is string => Boolean(userId));
}

async function notify(
  userIds: string[],
  title: string,
  body: string,
  tournament: Tournament,
): Promise<void> {
  const unique = [...new Set(userIds)].filter(Boolean);
  if (unique.length === 0) return;
  const now = Date.now();
  await Promise.all(
    unique.map((userId) =>
      write(
        `INSERT INTO notifications (id, user_id, kind, title, body, tournament_id, tournament_name, created_at)
         VALUES (?, ?, 'match', ?, ?, ?, ?, ?)`,
        [id("ntf"), userId, title, body, tournament.id, tournament.name, now],
      ),
    ),
  );
  await sendPushToUsers(unique, {
    title,
    body,
    url: `/tournois/${tournament.id}`,
  });
}

async function log(viewer: Viewer, action: string, targetId: string, summary: string): Promise<void> {
  await write(
    `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, target_label, summary, created_at)
     VALUES (?, ?, ?, ?, 'tournament', ?, ?, ?, ?)`,
    [id("log"), viewer.id, viewer.name, action, targetId, targetId, summary, Date.now()],
  );
}

function refresh(tournamentId: string): void {
  revalidatePath(`/tournois/${tournamentId}`);
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  revalidatePath("/organisation");
}

function pickLadder(formData: FormData, settings: TournamentSettings, returnTo: string): DefiLadder {
  const value = String(formData.get("ladder") ?? "");
  if (!isDefiLadder(value) || !settings.defiLadders.includes(value)) {
    fail(returnTo, "tableau");
  }
  return value;
}

/* -------------------------------------------------------------------------- */
/*                                  Équipes                                   */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/*                            Inscription aux tableaux                        */
/* -------------------------------------------------------------------------- */

/**
 * Inscrit le joueur connecté à un tableau précis. L'inscription au tournoi
 * reste nécessaire, mais chaque tableau se choisit séparément : un joueur peut
 * s'aligner sur un seul tableau même si le tournoi en ouvre plusieurs.
 */
export async function joinDefiLadder(formData: FormData): Promise<void> {
  const { viewer, tournament, settings, returnTo } = await loadContext(formData);
  const ladder = pickLadder(formData, settings, returnTo);

  const mine = (await listRegistrations(tournament.id)).find(
    (registration) => registration.user_id === viewer.id && registration.status === "confirmed",
  );
  if (!mine) fail(returnTo, "inscrit");
  if (!ladderAcceptsGender(ladder, mine.gender)) fail(returnTo, "sexe");

  await addLadderRegistrations(tournament.id, ladder, [mine.id]);
  await log(viewer, "defi.ladder.join", tournament.id, `Inscription au tableau ${ladder}`);
  refresh(tournament.id);
  redirect(`${returnTo}?defi=inscritTableau`);
}

/**
 * Retire le joueur d'un tableau. Impossible tant qu'une équipe active de ce
 * tableau le contient : il faut d'abord dissoudre l'équipe.
 */
export async function leaveDefiLadder(formData: FormData): Promise<void> {
  const { viewer, tournament, settings, returnTo } = await loadContext(formData);
  const ladder = pickLadder(formData, settings, returnTo);

  const mine = (await listRegistrations(tournament.id)).find(
    (registration) => registration.user_id === viewer.id && registration.status === "confirmed",
  );
  if (!mine) fail(returnTo, "inscrit");

  const active = (await listDefiTeams(tournament.id)).filter(
    (team) => team.ladder === ladder && team.status !== "closed",
  );
  if (active.some((team) => team.members.some((member) => member.registrationId === mine.id))) {
    fail(returnTo, "engagee");
  }

  await write(
    "DELETE FROM defi_ladder_registrations WHERE tournament_id = ? AND ladder = ? AND registration_id = ?",
    [tournament.id, ladder, mine.id],
  );
  await log(viewer, "defi.ladder.leave", tournament.id, `Retrait du tableau ${ladder}`);
  refresh(tournament.id);
  redirect(`${returnTo}?defi=quitteTableau`);
}

/**
 * Forme une équipe éphémère dans un tableau. Un joueur agit pour lui-même ;
 * l'organisation peut former l'équipe d'un joueur en passant `forRegistrationId`.
 * Les membres sont inscrits au tableau au passage, pour que l'équipe et
 * l'inscription ne divergent jamais.
 */
export async function formDefiTeam(formData: FormData): Promise<void> {
  const { viewer, tournament, settings, returnTo } = await loadContext(formData);
  const ladder = pickLadder(formData, settings, returnTo);
  const staff = canDrive(viewer, tournament);
  const forRegistrationId = cleanText(formData.get("forRegistrationId"), 80);

  const registrations = (await listRegistrations(tournament.id)).filter(
    (registration) => registration.status === "confirmed",
  );
  const mine: RegistrationRecord | undefined =
    staff && forRegistrationId
      ? registrations.find((registration) => registration.id === forRegistrationId)
      : registrations.find((registration) => registration.user_id === viewer.id);

  if (!mine) fail(returnTo, "inscrit");
  if (!ladderAcceptsGender(ladder, mine.gender)) fail(returnTo, "sexe");

  const members = [mine.id];
  if (ladderDiscipline(ladder) === "doubles") {
    const partnerId = cleanText(formData.get("partnerRegistrationId"), 80);
    if (!partnerId || partnerId === mine.id) fail(returnTo, "partenaire");
    const partner = registrations.find((registration) => registration.id === partnerId);
    if (!partner) fail(returnTo, "partenaire");
    if (!ladderAcceptsGender(ladder, partner.gender)) fail(returnTo, "sexe");
    members.push(partner.id);
  }

  const active = (await listDefiTeams(tournament.id)).filter(
    (team) => team.ladder === ladder && team.status !== "closed",
  );
  if (active.some((team) => team.members.some((member) => members.includes(member.registrationId)))) {
    fail(returnTo, "deja");
  }

  await addLadderRegistrations(tournament.id, ladder, members);

  const names = members
    .map((registrationId) => registrations.find((registration) => registration.id === registrationId)?.player_name)
    .filter((name): name is string => Boolean(name));

  const entryId = id("ent");
  const now = Date.now();
  const db = getDb();
  await db.batch([
    db
      .prepare(
        `INSERT INTO entries (id, tournament_id, name, league_discipline, league_ladder, league_status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?, ?)`,
      )
      .bind(entryId, tournament.id, names.join(" / ") || "Équipe", ladderDiscipline(ladder), ladder, viewer.id, now, now),
    ...members.map((registrationId, position) =>
      db
        .prepare("INSERT INTO entry_members (entry_id, registration_id, position) VALUES (?, ?, ?)")
        .bind(entryId, registrationId, position),
    ),
  ]);

  await log(viewer, "defi.team.create", tournament.id, `Équipe ${names.join(" / ")} formée`);
  refresh(tournament.id);
  redirect(`${returnTo}?defi=equipe`);
}

export async function cancelDefiTeam(formData: FormData): Promise<void> {
  const { viewer, tournament, returnTo } = await loadContext(formData);
  const entryId = cleanText(formData.get("entryId"), 80);
  const team = await row<{ id: string; league_status: string | null; name: string }>(
    "SELECT id, league_status, name FROM entries WHERE id = ? AND tournament_id = ?",
    [entryId, tournament.id],
  );
  if (!team) fail(returnTo, "introuvable");
  if (!canDrive(viewer, tournament) && !(await isEntryMember(entryId, viewer.id))) fail(returnTo, "droits");
  if (team.league_status !== "waiting") fail(returnTo, "engagee");

  await write("DELETE FROM entries WHERE id = ?", [entryId]);
  await log(viewer, "defi.team.cancel", tournament.id, `Équipe ${team.name} dissoute`);
  refresh(tournament.id);
  redirect(`${returnTo}?defi=dissoute`);
}

/* -------------------------------------------------------------------------- */
/*                                   Défis                                    */
/* -------------------------------------------------------------------------- */

export async function challengeDefiTeam(formData: FormData): Promise<void> {
  const { viewer, tournament, returnTo } = await loadContext(formData);
  const challengerId = cleanText(formData.get("challengerEntryId"), 80);
  const opponentId = cleanText(formData.get("opponentEntryId"), 80);
  const message = cleanText(formData.get("message"), 280);
  if (challengerId === opponentId) fail(returnTo, "meme");

  const teams = await rows<{ id: string; name: string; league_ladder: string | null; league_status: string | null }>(
    "SELECT id, name, league_ladder, league_status FROM entries WHERE tournament_id = ? AND id IN (?, ?)",
    [tournament.id, challengerId, opponentId],
  );
  const challenger = teams.find((team) => team.id === challengerId);
  const opponent = teams.find((team) => team.id === opponentId);
  if (!challenger || !opponent || !challenger.league_ladder || !opponent.league_ladder) {
    fail(returnTo, "introuvable");
  }
  if (challenger.league_ladder !== opponent.league_ladder) fail(returnTo, "tableau");
  if (challenger.league_status !== "waiting" || opponent.league_status !== "waiting") {
    fail(returnTo, "engagee");
  }
  if (!canDrive(viewer, tournament) && !(await isEntryMember(challengerId, viewer.id))) {
    fail(returnTo, "droits");
  }

  const pending = await row<{ ok: number }>(
    `SELECT 1 AS ok FROM league_challenges
      WHERE tournament_id = ? AND status = 'pending'
        AND (challenger_entry IN (?, ?) OR opponent_entry IN (?, ?))
      LIMIT 1`,
    [tournament.id, challengerId, opponentId, challengerId, opponentId],
  );
  if (pending) fail(returnTo, "deja");

  const now = Date.now();
  const db = getDb();
  await db.batch([
    db
      .prepare(
        `INSERT INTO league_challenges (id, tournament_id, ladder, challenger_entry, opponent_entry, message, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .bind(id("chl"), tournament.id, challenger.league_ladder, challengerId, opponentId, message || null, viewer.id, now),
    db
      .prepare("UPDATE entries SET league_status = 'challenged', updated_at = ? WHERE id IN (?, ?)")
      .bind(now, challengerId, opponentId),
  ]);

  await notify(
    await memberUserIds(opponentId),
    "Défi reçu",
    `${challenger.name} vous défie dans ${tournament.name}.`,
    tournament,
  );
  await log(viewer, "defi.challenge", tournament.id, `${challenger.name} défie ${opponent.name}`);
  refresh(tournament.id);
  redirect(`${returnTo}?defi=defi`);
}

export async function respondDefiChallenge(formData: FormData): Promise<void> {
  const { viewer, tournament, returnTo } = await loadContext(formData);
  const challengeId = cleanText(formData.get("challengeId"), 80);
  const accept = String(formData.get("accept") ?? "") === "1";

  const challenge = await row<{
    id: string;
    ladder: string;
    challenger_entry: string;
    opponent_entry: string;
    status: string;
    message: string | null;
  }>("SELECT * FROM league_challenges WHERE id = ? AND tournament_id = ?", [challengeId, tournament.id]);
  if (!challenge) fail(returnTo, "introuvable");
  if (challenge.status !== "pending") fail(returnTo, "engagee");

  const driver = canDrive(viewer, tournament);
  if (!driver && !(await isEntryMember(challenge.opponent_entry, viewer.id))) fail(returnTo, "droits");

  const teams = await rows<{ id: string; name: string }>(
    "SELECT id, name FROM entries WHERE id IN (?, ?)",
    [challenge.challenger_entry, challenge.opponent_entry],
  );
  const challengerName = teams.find((team) => team.id === challenge.challenger_entry)?.name ?? "Une équipe";
  const opponentName = teams.find((team) => team.id === challenge.opponent_entry)?.name ?? "votre équipe";
  const now = Date.now();

  if (!accept) {
    const db = getDb();
    await db.batch([
      db
        .prepare("UPDATE league_challenges SET status = 'declined', responded_by = ?, responded_at = ? WHERE id = ?")
        .bind(viewer.id, now, challengeId),
      db
        .prepare("UPDATE entries SET league_status = 'waiting', updated_at = ? WHERE id IN (?, ?)")
        .bind(now, challenge.challenger_entry, challenge.opponent_entry),
    ]);
    await notify(
      await memberUserIds(challenge.challenger_entry),
      "Défi refusé",
      `${opponentName} a refusé votre défi. Vous pouvez en lancer un autre.`,
      tournament,
    );
    refresh(tournament.id);
    redirect(`${returnTo}?defi=refus`);
  }

  if (!isDefiLadder(challenge.ladder)) fail(returnTo, "tableau");
  const seq = await row<{ next: number }>(
    "SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM matches WHERE tournament_id = ?",
    [tournament.id],
  );
  const matchId = id("mat");
  const db = getDb();
  await db.batch([
    db
      .prepare(
        `INSERT INTO matches (id, tournament_id, seq, phase, round, label, entry_a, entry_b, status, discipline, created_at, updated_at)
         VALUES (?, ?, ?, 'league', 1, 'Défi', ?, ?, 'scheduled', ?, ?, ?)`,
      )
      .bind(matchId, tournament.id, seq?.next ?? 1, challenge.challenger_entry, challenge.opponent_entry, challenge.ladder, now, now),
    db
      .prepare("UPDATE league_challenges SET status = 'accepted', match_id = ?, responded_by = ?, responded_at = ? WHERE id = ?")
      .bind(matchId, viewer.id, now, challengeId),
    db
      .prepare("UPDATE entries SET league_status = 'playing', updated_at = ? WHERE id IN (?, ?)")
      .bind(now, challenge.challenger_entry, challenge.opponent_entry),
  ]);

  await notify(
    await memberUserIds(challenge.challenger_entry),
    "Défi accepté",
    `${opponentName} a accepté votre défi. Le match est prêt.`,
    tournament,
  );
  refresh(tournament.id);
  redirect(`${returnTo}?defi=accepte`);
}

export async function cancelDefiChallenge(formData: FormData): Promise<void> {
  const { viewer, tournament, returnTo } = await loadContext(formData);
  const challengeId = cleanText(formData.get("challengeId"), 80);
  const challenge = await row<{
    challenger_entry: string;
    opponent_entry: string;
    status: string;
  }>("SELECT challenger_entry, opponent_entry, status FROM league_challenges WHERE id = ? AND tournament_id = ?", [
    challengeId,
    tournament.id,
  ]);
  if (!challenge) fail(returnTo, "introuvable");
  if (challenge.status !== "pending") fail(returnTo, "engagee");
  if (!canDrive(viewer, tournament) && !(await isEntryMember(challenge.challenger_entry, viewer.id))) {
    fail(returnTo, "droits");
  }

  const now = Date.now();
  const db = getDb();
  await db.batch([
    db
      .prepare("UPDATE league_challenges SET status = 'cancelled', responded_by = ?, responded_at = ? WHERE id = ?")
      .bind(viewer.id, now, challengeId),
    db
      .prepare("UPDATE entries SET league_status = 'waiting', updated_at = ? WHERE id IN (?, ?)")
      .bind(now, challenge.challenger_entry, challenge.opponent_entry),
  ]);
  refresh(tournament.id);
  redirect(`${returnTo}?defi=annule`);
}

/**
 * L'organisation crée directement un match entre deux équipes en attente, sans
 * passer par un défi accepté (utile quand tout se décide au bord du terrain).
 */
export async function createDefiMatch(formData: FormData): Promise<void> {
  const { viewer, tournament, returnTo } = await loadContext(formData);
  if (!canDrive(viewer, tournament)) fail(returnTo, "droits");
  const entryA = cleanText(formData.get("entryA"), 80);
  const entryB = cleanText(formData.get("entryB"), 80);
  if (!entryA || !entryB || entryA === entryB) fail(returnTo, "meme");

  const teams = await rows<{ id: string; league_ladder: string | null; league_status: string | null }>(
    "SELECT id, league_ladder, league_status FROM entries WHERE tournament_id = ? AND id IN (?, ?)",
    [tournament.id, entryA, entryB],
  );
  const teamA = teams.find((team) => team.id === entryA);
  const teamB = teams.find((team) => team.id === entryB);
  if (!teamA || !teamB || !teamA.league_ladder || teamA.league_ladder !== teamB.league_ladder) {
    fail(returnTo, "tableau");
  }
  if (teamA.league_status !== "waiting" || teamB.league_status !== "waiting") fail(returnTo, "engagee");

  const seq = await row<{ next: number }>(
    "SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM matches WHERE tournament_id = ?",
    [tournament.id],
  );
  const now = Date.now();
  const matchId = id("mat");
  const db = getDb();
  await db.batch([
    db
      .prepare(
        `INSERT INTO matches (id, tournament_id, seq, phase, round, label, entry_a, entry_b, status, discipline, created_at, updated_at)
         VALUES (?, ?, ?, 'league', 1, 'Défi', ?, ?, 'scheduled', ?, ?, ?)`,
      )
      .bind(matchId, tournament.id, seq?.next ?? 1, entryA, entryB, teamA.league_ladder, now, now),
    db
      .prepare("UPDATE entries SET league_status = 'playing', updated_at = ? WHERE id IN (?, ?)")
      .bind(now, entryA, entryB),
  ]);
  await log(viewer, "defi.match.create", tournament.id, "Match de défi créé par l'organisation");
  refresh(tournament.id);
  redirect(`${returnTo}?defi=match`);
}

/* -------------------------------------------------------------------------- */
/*                                  Scores                                    */
/* -------------------------------------------------------------------------- */

async function finishMatch(
  tournamentId: string,
  matchId: string,
  scoreA: number,
  scoreB: number,
  actorId: string,
): Promise<{ entryA: string | null; entryB: string | null }> {
  const match = await row<{ entry_a: string | null; entry_b: string | null }>(
    "SELECT entry_a, entry_b FROM matches WHERE id = ? AND tournament_id = ? AND phase = 'league'",
    [matchId, tournamentId],
  );
  if (!match) redirect(`/tournois/${tournamentId}?defi=introuvable`);
  const winner = scoreA === scoreB ? null : scoreA > scoreB ? match.entry_a : match.entry_b;
  const now = Date.now();
  const db = getDb();
  const statements = [
    db
      .prepare(
        `UPDATE matches SET score_a = ?, score_b = ?, status = 'finished', winner_entry_id = ?,
                result_entered_by = ?, pending_score_a = NULL, pending_score_b = NULL, pending_side = NULL,
                pending_by = NULL, pending_at = NULL, updated_at = ?
          WHERE id = ?`,
      )
      .bind(scoreA, scoreB, winner, actorId, now, matchId),
  ];
  const entries = [match.entry_a, match.entry_b].filter((entry): entry is string => Boolean(entry));
  if (entries.length > 0) {
    statements.push(
      db
        .prepare(
          `UPDATE entries SET league_status = 'closed', updated_at = ?
            WHERE id IN (${entries.map(() => "?").join(", ")})`,
        )
        .bind(now, ...entries),
    );
  }
  await db.batch(statements);
  return { entryA: match.entry_a, entryB: match.entry_b };
}

/** Un joueur propose le score de son match ; l'adversaire devra le confirmer. */
export async function proposeDefiScore(formData: FormData): Promise<void> {
  const { viewer, tournament, returnTo } = await loadContext(formData);
  const matchId = cleanText(formData.get("matchId"), 80);
  const scoreA = clampInt(formData.get("scoreA"), 0, 99, -1);
  const scoreB = clampInt(formData.get("scoreB"), 0, 99, -1);
  if (scoreA < 0 || scoreB < 0) fail(returnTo, "score");

  const match = await row<{
    entry_a: string | null;
    entry_b: string | null;
    status: string;
    pending_by: string | null;
  }>(
    "SELECT entry_a, entry_b, status, pending_by FROM matches WHERE id = ? AND tournament_id = ? AND phase = 'league'",
    [matchId, tournament.id],
  );
  if (!match) fail(returnTo, "introuvable");
  if (match.status === "finished") fail(returnTo, "fini");
  if (match.pending_by && match.pending_by !== viewer.id) fail(returnTo, "attente");

  const sideA = match.entry_a ? await isEntryMember(match.entry_a, viewer.id) : false;
  const sideB = match.entry_b ? await isEntryMember(match.entry_b, viewer.id) : false;
  if (!sideA && !sideB) fail(returnTo, "droits");

  await write(
    `UPDATE matches SET pending_score_a = ?, pending_score_b = ?, pending_side = ?, pending_by = ?, pending_at = ?, updated_at = ?
      WHERE id = ?`,
    [scoreA, scoreB, sideA ? "A" : "B", viewer.id, Date.now(), Date.now(), matchId],
  );

  const opponents = sideA ? match.entry_b : match.entry_a;
  if (opponents) {
    await notify(
      await memberUserIds(opponents),
      "Score à confirmer",
      `${viewer.name} propose ${scoreA} – ${scoreB}. Confirmez ou refusez dans ${tournament.name}.`,
      tournament,
    );
  }
  refresh(tournament.id);
  redirect(`${returnTo}?defi=propose`);
}

export async function respondDefiScore(formData: FormData): Promise<void> {
  const { viewer, tournament, returnTo } = await loadContext(formData);
  const matchId = cleanText(formData.get("matchId"), 80);
  const accept = String(formData.get("accept") ?? "") === "1";
  const match = await row<{
    entry_a: string | null;
    entry_b: string | null;
    status: string;
    pending_score_a: number | null;
    pending_score_b: number | null;
    pending_side: "A" | "B" | null;
    pending_by: string | null;
  }>("SELECT * FROM matches WHERE id = ? AND tournament_id = ? AND phase = 'league'", [
    matchId,
    tournament.id,
  ]);
  if (!match) fail(returnTo, "introuvable");
  if (match.pending_score_a === null || match.pending_score_b === null || !match.pending_side) {
    fail(returnTo, "attente");
  }

  const staff = canDrive(viewer, tournament);
  const waitingEntry = match.pending_side === "A" ? match.entry_b : match.entry_a;
  if (!staff && !(waitingEntry && (await isEntryMember(waitingEntry, viewer.id)))) fail(returnTo, "droits");

  if (!accept) {
    await write(
      `UPDATE matches SET pending_score_a = NULL, pending_score_b = NULL, pending_side = NULL,
              pending_by = NULL, pending_at = NULL, updated_at = ? WHERE id = ?`,
      [Date.now(), matchId],
    );
    if (match.pending_by) {
      await notify([match.pending_by], "Score refusé", `${viewer.name} a refusé le score proposé.`, tournament);
    }
    refresh(tournament.id);
    redirect(`${returnTo}?defi=refusScore`);
  }

  const { entryA, entryB } = await finishMatch(
    tournament.id,
    matchId,
    match.pending_score_a,
    match.pending_score_b,
    viewer.id,
  );
  await notify(
    [...(await memberUserIds(entryA ?? "")), ...(await memberUserIds(entryB ?? ""))],
    "Match terminé",
    `${match.pending_score_a} – ${match.pending_score_b} : le classement est à jour.`,
    tournament,
  );
  refresh(tournament.id);
  redirect(`${returnTo}?defi=termine`);
}

/** L'organisation tranche un score : il compte immédiatement. */
export async function settleDefiScore(formData: FormData): Promise<void> {
  const { viewer, tournament, returnTo } = await loadContext(formData);
  if (!canDrive(viewer, tournament)) fail(returnTo, "droits");
  const matchId = cleanText(formData.get("matchId"), 80);
  const scoreA = clampInt(formData.get("scoreA"), 0, 99, -1);
  const scoreB = clampInt(formData.get("scoreB"), 0, 99, -1);
  if (scoreA < 0 || scoreB < 0) fail(returnTo, "score");

  const { entryA, entryB } = await finishMatch(tournament.id, matchId, scoreA, scoreB, viewer.id);
  await log(viewer, "defi.score", tournament.id, `Score ${scoreA} – ${scoreB} tranché`);
  await notify(
    [...(await memberUserIds(entryA ?? "")), ...(await memberUserIds(entryB ?? ""))],
    "Match terminé",
    `${scoreA} – ${scoreB} : le classement est à jour.`,
    tournament,
  );
  refresh(tournament.id);
  redirect(`${returnTo}?defi=termine`);
}
