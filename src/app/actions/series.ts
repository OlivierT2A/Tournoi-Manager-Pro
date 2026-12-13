"use server";

/**
 * Conduite d'une série : départ du chrono, régénération avant le départ,
 * clôture quand tous les scores sont là, forfaits et pointage des présents.
 *
 * Le chrono appartient à la série, donc tous les terrains ont la même fin. Un
 * match terminé garde son terrain jusqu'à cette fin : la série suivante ne
 * démarre pas avant.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer, type Viewer } from "@/lib/auth";
import { id, row, rows, write } from "@/lib/db";
import { canManageTournament, canScoreTournament, isManager, isStaff } from "@/domain/permissions";
import { parseSettings } from "@/domain/types";
import { sendPushToUsers } from "@/lib/push";
import { getTournament, listMatches, listRegistrations, listSeries } from "@/lib/queries";
import {
  buildSeriesBoard,
  busyCourtNumbers,
  canClose,
  canRegenerate,
  canStart,
  canStop,
  missingScoreMatches,
  seriesLabel,
  seriesBoard,
  type SeriesRow,
} from "@/domain/series";
import { ensureSeriesRows, prepareTimedSeries, resetTimedSeries } from "@/lib/series-flow";
import { announceSeries } from "@/lib/match-notify";
import { formatTime } from "@/lib/format";
import { ensureSeriesSchema } from "@/lib/schema";
import { cleanText } from "@/lib/security";
import { getDb } from "@/lib/db";
import { advanceBracketWinner } from "@/lib/bracket";

type Tournament = NonNullable<Awaited<ReturnType<typeof getTournament>>>;

async function manager(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!isManager(viewer.role)) redirect("/accueil");
  return viewer;
}

async function staff(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!isStaff(viewer.role)) redirect("/accueil");
  return viewer;
}

function back(tournamentId: string, query = ""): string {
  return `/organisation/tournois/${tournamentId}${query ? `?${query}` : ""}`;
}

async function loadBoard(tournamentId: string) {
  const [seriesRows, matches] = await Promise.all([listSeries(tournamentId), listMatches(tournamentId)]);
  let slots = buildSeriesBoard(seriesRows as SeriesRow[], matches);

  // Un tournoi créé avant les séries a des matchs sans ligne `series` : la
  // série s'affichait sans identifiant et le chrono ne pouvait jamais partir
  // (mise à jour sur un identifiant vide, sans erreur). On crée la ligne
  // manquante avant d'agir.
  const orphans = slots.filter((slot) => slot.id === null);
  if (orphans.length > 0) {
    await ensureSeriesRows(
      getDb(),
      tournamentId,
      orphans.map((slot) => ({ phase: slot.phase, round: slot.round })),
      Date.now(),
    );
    const repaired = await listSeries(tournamentId);
    slots = buildSeriesBoard(repaired as SeriesRow[], matches);
  }

  return slots;
}

async function log(viewer: Viewer, action: string, tournament: Tournament, summary: string): Promise<void> {
  await write(
    `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, target_label, summary, created_at)
     VALUES (?, ?, ?, ?, 'tournament', ?, ?, ?, ?)`,
    [id("log"), viewer.id, viewer.name, action, tournament.id, tournament.name, summary, Date.now()],
  );
}

async function membersOfEntries(entryIds: string[]): Promise<string[]> {
  const clean = entryIds.filter(Boolean);
  if (clean.length === 0) return [];
  const found = await rows<{ user_id: string | null }>(
    `SELECT r.user_id
       FROM entry_members em JOIN registrations r ON r.id = em.registration_id
      WHERE em.entry_id IN (${clean.map(() => "?").join(",")})`,
    clean,
  );
  return [...new Set(found.map((line) => line.user_id).filter((value): value is string => Boolean(value)))];
}

async function push(tournament: Tournament, userIds: string[], title: string, body: string): Promise<void> {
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
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  revalidatePath(`/tournois/${tournamentId}`);
  revalidatePath(`/ecran/${tournamentId}`);
  revalidatePath("/organisation");
}

/** Démarre le chrono de la série en cours. */
export async function openSeries(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/organisation/tournois?erreur=introuvable");
  if (!canManageTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)) {
    redirect("/organisation/tournois?erreur=droits");
  }

  const settings = parseSettings(tournament.settings);
  const slots = await loadBoard(tournamentId);
  const board = seriesBoard(slots);
  const slot = board.current;
  if (!slot) redirect(back(tournamentId, "erreur=serie"));
  if (slot.started) redirect(back(tournamentId, "erreur=demarre"));
  if (slot.matches.length === 0 || slot.id === null) redirect(back(tournamentId, "erreur=serie"));
  // Tous les scores sont déjà saisis : il reste à clôturer, pas à démarrer.
  if (slot.missing === 0) redirect(back(tournamentId, "erreur=scores"));
  if (!canStart(slot, board.previous)) redirect(back(tournamentId, "erreur=attente"));

  // Un terrain porte un seul match à la fois. S'il y a plus de matchs que de
  // terrains, les premiers partent sur les terrains et les autres restent en
  // attente : ils se lancent un par un dès qu'un terrain se libère.
  const timed = tournament.format === "timed";

  const now = Date.now();
  const durationMs = settings.matchDurationMinutes * 60_000;
  const db = getDb();
  const statements: Array<ReturnType<typeof db.prepare>> = [];

  if (timed) {
    // Ronde continue : le chrono est commun à la série. Les matchs qui ont un
    // terrain partent tout de suite ; les autres attendent un terrain libre.
    // Un terrain déjà pris par la série précédente, ou par un match de cette
    // série parti plus tôt, n'est jamais redonné.
    const allMatches = await listMatches(tournamentId);
    const busy = busyCourtNumbers(allMatches);
    const ordered = [...slot.matches].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    for (const match of ordered) {
      // Un match déjà joué ou déjà sur un terrain ne bouge pas : le départ de
      // la série ne remet jamais un score en jeu.
      if (match.status !== "scheduled") continue;
      let court: number | null = null;
      for (let candidate = 1; candidate <= settings.courtCount; candidate += 1) {
        if (!busy.has(candidate)) {
          court = candidate;
          break;
        }
      }
      // Plus de terrain libre : le match reste en attente et part depuis la
      // fiche dès qu'un autre match est saisi.
      if (court === null) break;
      busy.add(court);
      statements.push(
        db
          .prepare(
            "UPDATE matches SET status = 'running', court = ?, started_at = ?, updated_at = ? WHERE id = ?",
          )
          .bind(court, now, now, match.id),
      );
    }
  }

  await db.batch([
    ...statements,
    db
      .prepare("UPDATE series SET starts_at = ?, ends_at = ?, updated_at = ? WHERE id = ?")
      .bind(now, now + durationMs, now, slot.id),
  ]);

  if (timed) {
    // Chaque joueur reçoit son terrain et l'heure de départ réelle : il sait où
    // et quand il joue, sans avoir à demander.
    await announceSeries({
      tournament,
      phase: slot.phase,
      round: slot.round,
      courtCount: settings.courtCount,
      timing: `départ ${formatTime(now)}`,
      headline: "Votre match",
      minutes: settings.matchDurationMinutes,
    });
  } else {
    const entryIds = slot.matches.flatMap((match) => [match.entry_a ?? "", match.entry_b ?? ""]);
    await push(
      tournament,
      await membersOfEntries(entryIds),
      `${seriesLabel(slot.phase, slot.round)} — départ`,
      `La série démarre : ${settings.matchDurationMinutes} min. Regardez le terrain affiché pour votre match.`,
    );
  }

  await log(viewer, "series.open", tournament, `${seriesLabel(slot.phase, slot.round)} lancée`);
  refresh(tournamentId);
  redirect(back(tournamentId, "serie=ouverte"));
}

/** Clôture la série : refusée tant qu'un match n'a pas de score. */
export async function closeSeries(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/organisation/tournois?erreur=introuvable");
  if (!canManageTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)) {
    redirect("/organisation/tournois?erreur=droits");
  }

  const slots = await loadBoard(tournamentId);
  const board = seriesBoard(slots);
  const slot = board.current;
  if (!slot || slot.done) redirect(back(tournamentId, "erreur=serie"));

  if (!canClose(slot)) {
    // Rappel aux joueurs dont le score manque, puis refus explicite.
    const pending = missingScoreMatches(slot) as Array<{
      entry_a: string | null;
      entry_b: string | null;
      court: number | null;
    }>;
    const entryIds = pending.flatMap((match) => [match.entry_a ?? "", match.entry_b ?? ""]);
    await push(
      tournament,
      await membersOfEntries(entryIds),
      `${seriesLabel(slot.phase, slot.round)} — score à saisir`,
      `${slot.missing} match(s) sans score. Saisissez le score pour lancer la série suivante.`,
    );
    refresh(tournamentId);
    redirect(back(tournamentId, "erreur=scores"));
  }

  // La clôture termine la série : son chrono s'arrête à cet instant, même s'il
  // restait du temps. Les terrains sont libres et la série suivante démarre
  // tout de suite, sans attendre une fin de chrono qui ne veut plus rien dire.
  // Pour fermer une série dont un score manque, `stopSeries` sert à cela.
  const now = Date.now();
  const endsAt = slot.ends_at === null ? null : Math.min(slot.ends_at, now);
  await write("UPDATE series SET closed_at = ?, ends_at = ?, updated_at = ? WHERE id = ?", [
    now,
    endsAt,
    now,
    slot.id,
  ]);
  await log(viewer, "series.close", tournament, `${seriesLabel(slot.phase, slot.round)} close`);
  refresh(tournamentId);
  redirect(back(tournamentId, "serie=close"));
}

/**
 * Arrête une série avant la fin du chrono, même si des scores manquent : un
 * match interrompu, un terrain qui ferme, un tournoi qui doit avancer. La série
 * est close, son chrono est coupé et les terrains se libèrent. Les matchs sans
 * score restent à saisir dans la liste des matchs du tournoi.
 */
export async function stopSeries(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/organisation/tournois?erreur=introuvable");
  if (!canManageTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)) {
    redirect("/organisation/tournois?erreur=droits");
  }

  const slots = await loadBoard(tournamentId);
  const slot = seriesBoard(slots).current;
  if (!slot || slot.id === null || !canStop(slot)) redirect(back(tournamentId, "erreur=serie"));

  const now = Date.now();
  const endsAt = slot.ends_at === null ? now : Math.min(slot.ends_at, now);
  const db = getDb();
  await db.batch([
    // Les matchs non joués repartent sans terrain : plus rien n'occupe un
    // terrain pour une série qui n'existe plus. Leurs scores restent à saisir.
    db
      .prepare(
        `UPDATE matches
            SET status = 'scheduled', court = NULL, started_at = NULL, updated_at = ?
          WHERE tournament_id = ? AND phase = ? AND round = ? AND status <> 'finished'`,
      )
      .bind(now, tournamentId, slot.phase, slot.round),
    db
      .prepare("UPDATE series SET closed_at = ?, ends_at = ?, updated_at = ? WHERE id = ?")
      .bind(now, endsAt, now, slot.id),
  ]);

  await log(viewer, "series.stop", tournament, `${seriesLabel(slot.phase, slot.round)} arrêtée avant son terme`);
  refresh(tournamentId);
  redirect(back(tournamentId, "serie=arretee"));
}

/** Régénère la série en cours, tant que son chrono n'est pas parti (ronde continue). */
export async function regenerateSeries(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/organisation/tournois?erreur=introuvable");
  if (!canManageTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)) {
    redirect("/organisation/tournois?erreur=droits");
  }
  if (tournament.format !== "timed") redirect(back(tournamentId, "erreur=format"));

  const settings = parseSettings(tournament.settings);
  const [slots, allMatches] = await Promise.all([loadBoard(tournamentId), listMatches(tournamentId)]);
  const slot = seriesBoard(slots).current;
  if (!slot || !canRegenerate(slot)) redirect(back(tournamentId, "erreur=demarre"));

  // Les matchs de la ronde repartent au bout de la file : `seq` est unique par
  // tournoi, donc repartir de 0 entrait en conflit avec les autres rondes et
  // faisait planter la régénération.
  const startSeq = allMatches.reduce((max, match) => Math.max(max, match.seq), 0) + 1;

  const db = getDb();
  await resetTimedSeries(db, tournamentId, slot.round);

  const registrations = (await listRegistrations(tournamentId)).filter(
    (registration) => registration.status === "confirmed",
  );
  const drawRegistrations = registrations.map((registration) => ({
    id: registration.id,
    name: registration.player_name,
    weight: registration.weight_estimate ?? 2,
    seedRank: registration.seed_rank,
    gender: registration.gender,
  }));

  const prepared = await prepareTimedSeries({
    db,
    tournamentId,
    settings,
    registrations: drawRegistrations,
    round: slot.round,
    startSeq,
    viewerId: viewer.id,
    now: Date.now(),
  });
  if (prepared.matches === 0) redirect(back(tournamentId, "erreur=inscriptions"));

  await log(viewer, "series.regenerate", tournament, `${seriesLabel(slot.phase, slot.round)} régénérée`);
  refresh(tournamentId);
  redirect(back(tournamentId, "serie=regeneree"));
}

/** Forfait : l'équipe absente perd le match, ses joueurs sont marqués forfaits. */
export async function declareForfeit(formData: FormData): Promise<void> {
  await ensureSeriesSchema();
  const viewer = await staff();
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const matchId = cleanText(formData.get("matchId"), 80);
  const side = String(formData.get("side") ?? "") === "B" ? "B" : "A";
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/organisation/tournois?erreur=introuvable");
  if (!canScoreTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)) {
    redirect("/organisation?erreur=droits");
  }

  const settings = parseSettings(tournament.settings);
  const match = await row<{
    entry_a: string | null;
    entry_b: string | null;
    status: string;
    forfeit_side: string | null;
  }>("SELECT entry_a, entry_b, status, forfeit_side FROM matches WHERE id = ? AND tournament_id = ?", [
    matchId,
    tournamentId,
  ]);
  if (!match) redirect(back(tournamentId, "erreur=introuvable"));
  if (match.status === "finished" && match.forfeit_side === null) redirect(back(tournamentId, "erreur=fini"));

  const losingEntry = side === "A" ? match.entry_a : match.entry_b;
  const winningEntry = side === "A" ? match.entry_b : match.entry_a;
  if (!losingEntry || !winningEntry) redirect(back(tournamentId, "erreur=introuvable"));

  const forfeiters = await rows<{ registration_id: string }>(
    "SELECT registration_id FROM entry_members WHERE entry_id = ?",
    [losingEntry],
  );
  const now = Date.now();
  const db = getDb();
  const statements = [
    db.prepare("DELETE FROM match_forfeits WHERE match_id = ?").bind(matchId),
    ...forfeiters.map((line) =>
      db
        .prepare("INSERT INTO match_forfeits (match_id, registration_id, entry_id, created_at) VALUES (?, ?, ?, ?)")
        .bind(matchId, line.registration_id, losingEntry, now),
    ),
    db
      .prepare(
        `UPDATE matches
            SET score_a = ?, score_b = ?, winner_entry_id = ?, forfeit_side = ?, status = 'finished',
                result_entered_by = ?, pending_score_a = NULL, pending_score_b = NULL, pending_side = NULL,
                pending_by = NULL, pending_at = NULL, updated_at = ?
          WHERE id = ?`,
      )
      .bind(
        side === "A" ? 0 : settings.pointsPerSet,
        side === "A" ? settings.pointsPerSet : 0,
        winningEntry,
        side,
        viewer.id,
        now,
        matchId,
      ),
  ];
  await db.batch(statements);
  await advanceBracketWinner(matchId);

  const names = await rows<{ player_name: string }>(
    `SELECT r.player_name FROM entry_members em JOIN registrations r ON r.id = em.registration_id
      WHERE em.entry_id = ?`,
    [losingEntry],
  );
  await push(
    tournament,
    await membersOfEntries([losingEntry, winningEntry]),
    "Forfait enregistré",
    `${names.map((line) => line.player_name).join(" / ")} : forfait sur ce match (score ${settings.pointsPerSet} – 0).`,
  );
  await log(viewer, "match.forfeit", tournament, `Forfait ${side} sur ${matchId}`);
  refresh(tournamentId);
  redirect(back(tournamentId, "score=forfait"));
}

/** Pointage d'un joueur par l'organisation. */
export async function setAttendance(formData: FormData): Promise<void> {
  await ensureSeriesSchema();
  const viewer = await staff();
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const registrationId = cleanText(formData.get("registrationId"), 80);
  const present = String(formData.get("present") ?? "") === "1";
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/organisation/tournois?erreur=introuvable");
  if (!canScoreTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)) {
    redirect("/organisation?erreur=droits");
  }

  if (present) {
    await write(
      `INSERT INTO tournament_attendance (tournament_id, registration_id, method, checked_at)
       VALUES (?, ?, 'manual', ?)
       ON CONFLICT(tournament_id, registration_id) DO UPDATE SET checked_at = excluded.checked_at, method = 'manual'`,
      [tournamentId, registrationId, Date.now()],
    );
  } else {
    await write("DELETE FROM tournament_attendance WHERE tournament_id = ? AND registration_id = ?", [
      tournamentId,
      registrationId,
    ]);
  }
  refresh(tournamentId);
  redirect(back(tournamentId));
}

/** Un joueur confirme sa présence depuis son téléphone (lien ou QR). */
export async function selfCheckIn(formData: FormData): Promise<void> {
  await ensureSeriesSchema();
  const viewer = await requireViewer();
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const registration = await row<{ id: string }>(
    "SELECT id FROM registrations WHERE tournament_id = ? AND user_id = ? AND status = 'confirmed'",
    [tournamentId, viewer.id],
  );
  if (!registration) redirect(`/tournois/${tournamentId}?presence=inscrit`);
  await write(
    `INSERT INTO tournament_attendance (tournament_id, registration_id, method, checked_at)
     VALUES (?, ?, 'self', ?)
     ON CONFLICT(tournament_id, registration_id) DO UPDATE SET checked_at = excluded.checked_at, method = 'self'`,
    [tournamentId, registration.id, Date.now()],
  );
  revalidatePath(`/tournois/${tournamentId}`);
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  redirect(`/tournois/${tournamentId}?presence=ok`);
}

