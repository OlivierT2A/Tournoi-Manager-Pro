"use server";

/**
 * Saisie des scores par les joueurs, pour les tournois classiques et les rondes
 * continues : une équipe propose le score, l'équipe adverse le confirme ou le
 * refuse. Un arbitre ou un organisateur peut toujours saisir le score
 * directement (action `enterScore`), ce qui tranche la question.
 *
 * Le mode « Défi » garde ses propres actions, déjà écrites sur le même principe.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer, type Viewer } from "@/lib/auth";
import { id, row, rows, write } from "@/lib/db";
import { canScoreTournament, isStaff } from "@/domain/permissions";
import { parseSettings } from "@/domain/types";
import { sendPushToUsers } from "@/lib/push";
import { getTournament } from "@/lib/queries";
import { cleanText, clampInt } from "@/lib/security";
import { advanceBracketWinner } from "@/lib/bracket";
import { ensureSeriesSchema } from "@/lib/schema";

type Tournament = NonNullable<Awaited<ReturnType<typeof getTournament>>>;

function safeReturn(formData: FormData): string {
  const raw = String(formData.get("returnTo") ?? "").trim();
  return raw.startsWith("/") && !raw.startsWith("//") ? raw : "/tournois";
}

function fail(returnTo: string, code: string): never {
  redirect(`${returnTo}?score=${code}`);
}

async function membersOf(entryId: string | null): Promise<string[]> {
  if (!entryId) return [];
  const found = await rows<{ user_id: string | null }>(
    `SELECT r.user_id
       FROM entry_members em
       JOIN registrations r ON r.id = em.registration_id
      WHERE em.entry_id = ?`,
    [entryId],
  );
  return found.map((member) => member.user_id).filter((userId): userId is string => Boolean(userId));
}

async function isMember(entryId: string | null, userId: string): Promise<boolean> {
  if (!entryId) return false;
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

async function notifyMatch(userIds: string[], title: string, body: string, tournament: Tournament): Promise<void> {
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
  await sendPushToUsers(unique, { title, body, url: `/tournois/${tournament.id}` });
}

function refresh(tournamentId: string): void {
  revalidatePath(`/tournois/${tournamentId}`);
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  revalidatePath(`/ecran/${tournamentId}`);
  revalidatePath("/organisation");
}

async function log(viewer: Viewer, action: string, matchId: string, summary: string): Promise<void> {
  await write(
    `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, target_label, summary, created_at)
     VALUES (?, ?, ?, ?, 'match', ?, ?, ?, ?)`,
    [id("log"), viewer.id, viewer.name, action, matchId, matchId, summary, Date.now()],
  );
}

/** Une équipe du match propose son score ; l'adversaire devra le confirmer. */
export async function proposeScore(formData: FormData): Promise<void> {
  await ensureSeriesSchema();
  const viewer = await requireViewer();
  const returnTo = safeReturn(formData);
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const matchId = cleanText(formData.get("matchId"), 80);
  const tournament = await getTournament(tournamentId);
  if (!tournament) fail(returnTo, "introuvable");
  if (tournament.format === "championship") fail(returnTo, "format");
  if (tournament.status === "finished") fail(returnTo, "fini");

  const settings = parseSettings(tournament.settings);
  if (settings.scoreEntry !== "players") fail(returnTo, "ferme");

  const scoreA = clampInt(formData.get("scoreA"), 0, 99, -1);
  const scoreB = clampInt(formData.get("scoreB"), 0, 99, -1);
  if (scoreA < 0 || scoreB < 0) fail(returnTo, "invalide");

  const match = await row<{
    entry_a: string | null;
    entry_b: string | null;
    status: string;
    pending_by: string | null;
    forfeit_side: string | null;
  }>(
    `SELECT entry_a, entry_b, status, pending_by, forfeit_side FROM matches
      WHERE id = ? AND tournament_id = ? AND phase <> 'league'`,
    [matchId, tournamentId],
  );
  if (!match) fail(returnTo, "introuvable");
  if (match.forfeit_side) fail(returnTo, "forfait");
  if (match.status === "finished") fail(returnTo, "fini");

  // L'appartenance au match passe avant l'attente : un joueur extérieur reçoit
  // « droits » et n'apprend pas qu'un score est en attente sur ce match.
  const sideA = await isMember(match.entry_a, viewer.id);
  const sideB = !sideA && (await isMember(match.entry_b, viewer.id));
  if (!sideA && !sideB) fail(returnTo, "droits");
  if (match.pending_by && match.pending_by !== viewer.id) fail(returnTo, "attente");

  await write(
    `UPDATE matches SET pending_score_a = ?, pending_score_b = ?, pending_side = ?, pending_by = ?, pending_at = ?, updated_at = ?
      WHERE id = ?`,
    [scoreA, scoreB, sideA ? "A" : "B", viewer.id, Date.now(), Date.now(), matchId],
  );

  const opponents = sideA ? match.entry_b : match.entry_a;
  await notifyMatch(
    await membersOf(opponents),
    "Score à confirmer",
    `${viewer.name} propose ${scoreA} – ${scoreB}. Confirmez ou refusez dans ${tournament.name}.`,
    tournament,
  );
  refresh(tournamentId);
  redirect(`${returnTo}?score=propose`);
}

/** L'équipe adverse confirme (le match compte) ou refuse (la proposition tombe). */
export async function respondScore(formData: FormData): Promise<void> {
  await ensureSeriesSchema();
  const viewer = await requireViewer();
  const returnTo = safeReturn(formData);
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const matchId = cleanText(formData.get("matchId"), 80);
  const accept = String(formData.get("accept") ?? "") === "1";
  const tournament = await getTournament(tournamentId);
  if (!tournament) fail(returnTo, "introuvable");
  if (tournament.format === "championship") fail(returnTo, "format");

  const match = await row<{
    entry_a: string | null;
    entry_b: string | null;
    status: string;
    pending_score_a: number | null;
    pending_score_b: number | null;
    pending_side: "A" | "B" | null;
    pending_by: string | null;
  }>(
    `SELECT entry_a, entry_b, status, pending_score_a, pending_score_b, pending_side, pending_by
       FROM matches WHERE id = ? AND tournament_id = ? AND phase <> 'league'`,
    [matchId, tournamentId],
  );
  if (!match) fail(returnTo, "introuvable");
  if (match.pending_score_a === null || match.pending_score_b === null || !match.pending_side) {
    fail(returnTo, "attente");
  }

  const staff = isStaff(viewer.role) && canScoreTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id);
  const waitingEntry = match.pending_side === "A" ? match.entry_b : match.entry_a;
  if (!staff && !(await isMember(waitingEntry, viewer.id))) fail(returnTo, "droits");

  if (!accept) {
    await write(
      `UPDATE matches SET pending_score_a = NULL, pending_score_b = NULL, pending_side = NULL,
              pending_by = NULL, pending_at = NULL, updated_at = ? WHERE id = ?`,
      [Date.now(), matchId],
    );
    if (match.pending_by) {
      await notifyMatch([match.pending_by], "Score refusé", `${viewer.name} a refusé le score proposé.`, tournament);
    }
    refresh(tournamentId);
    redirect(`${returnTo}?score=refus`);
  }

  const scoreA = match.pending_score_a;
  const scoreB = match.pending_score_b;
  const winner = scoreA === scoreB ? null : scoreA > scoreB ? match.entry_a : match.entry_b;
  await write(
    `UPDATE matches SET score_a = ?, score_b = ?, winner_entry_id = ?, status = 'finished',
            result_entered_by = ?, pending_score_a = NULL, pending_score_b = NULL, pending_side = NULL,
            pending_by = NULL, pending_at = NULL, updated_at = ?
      WHERE id = ?`,
    [scoreA, scoreB, winner, viewer.id, Date.now(), matchId],
  );
  await advanceBracketWinner(matchId);
  await log(viewer, "match.score_confirmed", matchId, `Score confirmé ${scoreA} – ${scoreB}`);
  await notifyMatch(
    [...(await membersOf(match.entry_a)), ...(await membersOf(match.entry_b))],
    "Match terminé",
    `${scoreA} – ${scoreB} : le classement est à jour.`,
    tournament,
  );
  refresh(tournamentId);
  redirect(`${returnTo}?score=confirme`);
}
