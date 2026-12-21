"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer, setPassword, type Viewer } from "@/lib/auth";
import { getDb, id, row, rows, write } from "@/lib/db";
import { blindIndex, decryptField, encryptField } from "@/lib/crypto";
import { isManager, isStaff, canManageTournament, canScoreTournament } from "@/domain/permissions";
import { DEFAULT_SETTINGS, parseSettings, settingsSchema, type TournamentSettings } from "@/domain/types";
import { clampInt, cleanText } from "@/lib/security";
import { capacityIssue } from "@/domain/capacity";
import { effectiveWeight, DEFAULT_LEVEL_GRID } from "@/domain/badminton";
import { parseSportsProfile } from "@/domain/profile";
import { DEFAULT_DEFI_LADDERS, normalizeDefiLadders } from "@/domain/defi";
import {
  computeStandings,
  distributeIntoPools,
  formEntries,
  formTimedRound,
  generatePoolMatches,
  timedMatchDrafts,
  type RegistrationForDraw,
} from "@/domain/draw";
import { bracketMatchRows, buildBracket, correctionBlocked } from "@/domain/bracket";
import { advanceBracketWinner } from "@/lib/bracket";
import {
  buildSeriesBoard,
  busyCourtNumbers,
  busyPlayerIds,
  playersFree,
  seriesBoard,
  seriesPhase,
} from "@/domain/series";
import { createWaveFromPool, dissolveSeries, ensureSeriesRows, prepareNextWave } from "@/lib/series-flow";
import { announceMatchStart, announceSeries } from "@/lib/match-notify";
import { ensureSeriesSchema } from "@/lib/schema";
import {
  getTournament,
  listEntries,
  listMatches,
  listRegistrations,
  listSeries,
  type RegistrationRecord,
} from "@/lib/queries";
import { parseDateInput } from "@/lib/format";
import { pushStatusOf, sendPushToUsers } from "@/lib/push";

/* -------------------------------------------------------------------------- */
/*                                  Garde-fous                                */
/* -------------------------------------------------------------------------- */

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

async function assertTournament(tournamentId: string, viewer: Viewer) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/organisation/tournois?erreur=introuvable");
  if (!canManageTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)) {
    redirect("/organisation/tournois?erreur=droits");
  }
  return tournament;
}

/** Même garde que `assertTournament`, mais ouverte aux arbitres du club. */
async function staffTournament(tournamentId: string, viewer: Viewer) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/organisation/tournois?erreur=introuvable");
  if (!canScoreTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)) {
    redirect("/organisation?erreur=droits");
  }
  return tournament;
}

async function log(
  viewer: Viewer,
  action: string,
  targetType: string,
  targetId: string,
  targetLabel: string,
  summary: string,
): Promise<void> {
  await write(
    `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, target_label, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id("log"), viewer.id, viewer.name, action, targetType, targetId, targetLabel, summary, Date.now()],
  );
}

function combinedDate(date: string, time: string): number | null {
  const day = parseDateInput(date);
  if (day === null) return null;
  if (!time) return day;
  const [hours, minutes] = time.split(":").map(Number);
  return day + (Number(hours) || 0) * 3_600_000 + (Number(minutes) || 0) * 60_000;
}

function drawRegistrations(registrations: RegistrationRecord[]): RegistrationForDraw[] {
  return registrations
    .filter((registration) => registration.status === "confirmed")
    .map((registration) => ({
      id: registration.id,
      name: registration.player_name,
      weight: effectiveWeight(
        {
          licence: (registration.licence as "licensed" | "non_licensed" | "leisure" | null) ?? null,
          level: registration.level,
          weightEstimate: registration.weight_estimate,
        },
        DEFAULT_LEVEL_GRID,
      ),
      seedRank: registration.seed_rank,
      gender: registration.gender,
    }));
}

/**
 * Lignes d'insertion d'un tableau à élimination directe. Les matchs sont créés
 * du tour final vers le premier tour : chaque match connaît déjà l'identifiant
 * de celui qui reçoit son vainqueur.
 */
function bracketStatements(
  db: ReturnType<typeof getDb>,
  tournamentId: string,
  drafts: Parameters<typeof bracketMatchRows>[1],
  startSeq: number,
  now: number,
): Array<ReturnType<ReturnType<typeof getDb>["prepare"]>> {
  return bracketMatchRows(tournamentId, drafts, startSeq).map((row) =>
    db
      .prepare(
        `INSERT INTO matches (id, tournament_id, seq, phase, pool_index, round, label, entry_a, entry_b,
                              status, next_match_id, next_slot, created_at, updated_at)
         VALUES (?, ?, ?, 'bracket', NULL, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)`,
      )
      .bind(
        row.id,
        tournamentId,
        row.seq,
        row.draft.round,
        row.draft.label,
        row.draft.entryA,
        row.draft.entryB,
        row.nextId,
        row.draft.nextSlot,
        now,
        now,
      ),
  );
}

/* -------------------------------------------------------------------------- */
/*                                  Tournois                                  */
/* -------------------------------------------------------------------------- */

export async function createTournament(formData: FormData): Promise<void> {
  const viewer = await manager();
  const name = cleanText(formData.get("name"), 120);
  if (name.length < 2) redirect("/organisation/tournois/nouveau?erreur=nom");

  const startDate = String(formData.get("startDate") ?? "");
  const startTime = String(formData.get("startTime") ?? "09:00");
  const venueId = cleanText(formData.get("venueId"), 80);
  const description = cleanText(formData.get("description"), 2000);
  const maxParticipantsRaw = String(formData.get("maxParticipants") ?? "").trim();

  // Le formulaire peut envoyer n'importe quoi : le schéma zod borne chaque
  // réglage avant qu'il ne parte en base ou ne pilote un tirage.
  const parsedSettings = settingsSchema.safeParse({
    ...DEFAULT_SETTINGS,
    format: String(formData.get("format") ?? "classic"),
    discipline: String(formData.get("discipline") ?? "doubles"),
    poolCount: clampInt(formData.get("poolCount"), 1, 16, 2),
    courtCount: clampInt(formData.get("courtCount"), 1, 24, 2),
    hasPools: formData.get("hasPools") === "on",
    registrationApproval: formData.get("registrationApproval") === "on",
    scoreEntry: formData.get("scoreEntry") === "players" ? "players" : "officials",
    pointsPerSet: clampInt(formData.get("pointsPerSet"), 1, 30, 21),
    roundCount: clampInt(formData.get("roundCount"), 1, 12, 6),
    pairsRotation: formData.get("pairsRotation") === "fixed" ? "fixed" : "rotating",
    defiLadders: normalizeDefiLadders(formData.getAll("ladders")),
  });
  const numericSettings: TournamentSettings = parsedSettings.success ? parsedSettings.data : DEFAULT_SETTINGS;
  // Un défi sans tableau coché retombe sur les deux tableaux ouverts : mieux
  // vaut un tournoi jouable qu'un écran vide.
  if (numericSettings.format === "championship" && numericSettings.defiLadders.length === 0) {
    numericSettings.defiLadders = [...DEFAULT_DEFI_LADDERS];
  }

  const maxParticipants = maxParticipantsRaw ? clampInt(formData.get("maxParticipants"), 2, 256, 40) : null;
  const capacity = capacityIssue(numericSettings, maxParticipants);
  if (capacity) {
    redirect(
      `/organisation/tournois/nouveau?erreur=plafond&plafond=${maxParticipants ?? 0}&unite=${capacity.unit}&minimum=${capacity.minimum}`,
    );
  }

  const tournamentId = id("trn");
  const now = Date.now();
  await write(
    `INSERT INTO tournaments (id, club_id, name, description, venue_id, format, status, start_date, end_date,
                              max_participants, structure_generated, settings, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, 0, ?, ?, ?, ?)`,
    [
      tournamentId,
      viewer.clubId,
      name,
      description || null,
      venueId || null,
      numericSettings.format,
      combinedDate(startDate, startTime),
      combinedDate(startDate, startTime),
      maxParticipants,
      JSON.stringify(numericSettings),
      viewer.id,
      now,
      now,
    ],
  );

  await log(viewer, "tournament.create", "tournament", tournamentId, name, `Création du tournoi ${name}`);
  revalidatePath("/organisation/tournois");
  redirect(`/organisation/tournois/${tournamentId}`);
}

/** Les matchs ont-ils commencé ? Tant qu'aucun n'est lancé, la fiche reste modifiable. */
async function matchesStarted(tournamentId: string): Promise<boolean> {
  const found = await row<{ total: number }>(
    `SELECT COUNT(*) AS total FROM matches
      WHERE tournament_id = ? AND (status IN ('running', 'finished') OR started_at IS NOT NULL)`,
    [tournamentId],
  );
  return (found?.total ?? 0) > 0;
}

/**
 * Modification d'un tournoi pendant la phase d'inscription. Dès qu'un match est
 * lancé ou terminé, la fiche est verrouillée : seuls la suppression et les
 * gestes de terrain restent possibles, car les tableaux existants dépendent des
 * réglages enregistrés.
 */
export async function updateTournament(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const tournament = await assertTournament(tournamentId, viewer);
  const back = `/organisation/tournois/${tournamentId}/modifier`;

  if (await matchesStarted(tournamentId)) redirect(`${back}?erreur=verrouille`);

  const name = cleanText(formData.get("name"), 120);
  if (name.length < 2) redirect(`${back}?erreur=nom`);

  const description = cleanText(formData.get("description"), 2000);
  const venueId = cleanText(formData.get("venueId"), 80);
  const startDate = String(formData.get("startDate") ?? "");
  const startTime = String(formData.get("startTime") ?? "09:00");
  const startsAt = combinedDate(startDate, startTime);
  if (startsAt === null) redirect(`${back}?erreur=date`);

  const previous = parseSettings(tournament.settings);
  // Une structure déjà générée fige les réglages qui la décrivent ; le reste
  // (nom, date, plafond, options d'inscription) reste modifiable.
  const structureLocked = tournament.structure_generated === 1;
  const parsed = settingsSchema.safeParse({
    ...previous,
    format: structureLocked ? previous.format : String(formData.get("format") ?? previous.format),
    discipline: structureLocked ? previous.discipline : String(formData.get("discipline") ?? previous.discipline),
    hasPools: structureLocked ? previous.hasPools : formData.get("hasPools") === "on",
    poolCount: structureLocked ? previous.poolCount : clampInt(formData.get("poolCount"), 1, 16, previous.poolCount),
    roundCount: structureLocked ? previous.roundCount : clampInt(formData.get("roundCount"), 1, 12, previous.roundCount),
    pairsRotation: structureLocked
      ? previous.pairsRotation
      : formData.get("pairsRotation") === "fixed"
        ? "fixed"
        : "rotating",
    courtCount: clampInt(formData.get("courtCount"), 1, 24, previous.courtCount),
    registrationApproval: formData.get("registrationApproval") === "on",
    scoreEntry: formData.get("scoreEntry") === "players" ? "players" : "officials",
    pointsPerSet: clampInt(formData.get("pointsPerSet"), 1, 30, previous.pointsPerSet),
    defiLadders: structureLocked ? previous.defiLadders : normalizeDefiLadders(formData.getAll("ladders")),
  });
  const settings = parsed.success ? parsed.data : previous;
  if (settings.format === "championship" && settings.defiLadders.length === 0) {
    settings.defiLadders = [...DEFAULT_DEFI_LADDERS];
  }

  const maxRaw = String(formData.get("maxParticipants") ?? "").trim();
  const maxParticipants = maxRaw ? clampInt(formData.get("maxParticipants"), 2, 256, 40) : null;

  const registrations = await listRegistrations(tournamentId);
  const confirmed = registrations.filter((registration) => registration.status === "confirmed").length;
  if (maxParticipants !== null && maxParticipants < confirmed) {
    redirect(`${back}?erreur=plafond-bas&confirmes=${confirmed}`);
  }
  const capacity = capacityIssue(settings, maxParticipants);
  if (capacity) {
    redirect(
      `${back}?erreur=plafond&plafond=${maxParticipants ?? 0}&unite=${capacity.unit}&minimum=${capacity.minimum}`,
    );
  }

  await write(
    `UPDATE tournaments
        SET name = ?, description = ?, venue_id = ?, format = ?, start_date = ?, end_date = ?,
            max_participants = ?, settings = ?, updated_at = ?
      WHERE id = ?`,
    [
      name,
      description || null,
      venueId || null,
      settings.format,
      startsAt,
      startsAt,
      maxParticipants,
      JSON.stringify(settings),
      Date.now(),
      tournamentId,
    ],
  );

  await log(viewer, "tournament.update", "tournament", tournamentId, name, `Modification du tournoi ${name}`);
  revalidatePath("/organisation/tournois");
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  revalidatePath("/tournois");
  revalidatePath(`/tournois/${tournamentId}`);
  redirect(`${back}?modifie=ok`);
}

export async function setTournamentStatus(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const status = String(formData.get("status") ?? "");
  const tournament = await assertTournament(tournamentId, viewer);
  if (!["draft", "open", "running", "finished"].includes(status)) redirect(`/organisation/tournois/${tournamentId}`);

  const now = Date.now();
  if (status === "finished") {
    await ensureSeriesSchema();
    const db = getDb();
    // Tournoi terminé : une série préparée mais jamais lancée retourne dans la
    // file, sinon elle réapparaîtrait « prête » après l'arrêt du tournoi.
    const prepared = await db
      .prepare(
        `SELECT s.id FROM series s
          WHERE s.tournament_id = ? AND s.starts_at IS NULL AND s.closed_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM matches m
                             WHERE m.series_id = s.id
                               AND (m.status <> 'scheduled' OR m.score_a IS NOT NULL OR m.score_b IS NOT NULL))`,
      )
      .bind(tournamentId)
      .all<{ id: string }>();
    for (const line of prepared.results ?? []) {
      await dissolveSeries(db, tournamentId, line.id);
    }
    // Les séries encore ouvertes sont closes et leur chrono coupé : plus rien
    // ne tourne après la fin du tournoi.
    await db.batch([
      db
        .prepare(
          `UPDATE matches SET status = 'scheduled', court = NULL, started_at = NULL, updated_at = ?
            WHERE tournament_id = ? AND status = 'running'
              AND series_id IN (SELECT id FROM series WHERE tournament_id = ? AND closed_at IS NULL)`,
        )
        .bind(now, tournamentId, tournamentId),
      db
        .prepare(
          `UPDATE series
              SET closed_at = ?, ends_at = CASE WHEN ends_at IS NULL OR ends_at > ? THEN ? ELSE ends_at END,
                  updated_at = ?
            WHERE tournament_id = ? AND closed_at IS NULL`,
        )
        .bind(now, now, now, now, tournamentId),
    ]);
  }

  await write("UPDATE tournaments SET status = ?, updated_at = ? WHERE id = ?", [status, now, tournamentId]);
  await log(viewer, "tournament.status", "tournament", tournamentId, tournament.name, `Statut : ${status}`);
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  revalidatePath(`/tournois/${tournamentId}`);
  revalidatePath(`/ecran/${tournamentId}`);
  revalidatePath("/organisation");
}

export async function deleteTournament(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const tournament = await assertTournament(tournamentId, viewer);

  // Suppression définitive : inscriptions, tableaux, matchs, défis, annonces et
  // notifications partent avec le tournoi. On les retire explicitement, dans
  // l'ordre des dépendances, pour ne dépendre ni du cascade SQLite ni de
  // `PRAGMA foreign_keys` (D1 peut le désactiver selon la configuration).
  const db = getDb();
  const statements = [
    db
      .prepare("DELETE FROM email_outbox WHERE announcement_id IN (SELECT id FROM announcements WHERE tournament_id = ?)")
      .bind(tournamentId),
    db
      .prepare("DELETE FROM announcement_reads WHERE announcement_id IN (SELECT id FROM announcements WHERE tournament_id = ?)")
      .bind(tournamentId),
    db.prepare("DELETE FROM notifications WHERE tournament_id = ?").bind(tournamentId),
    db.prepare("DELETE FROM announcements WHERE tournament_id = ?").bind(tournamentId),
    db.prepare("DELETE FROM league_challenges WHERE tournament_id = ?").bind(tournamentId),
    db.prepare("DELETE FROM matches WHERE tournament_id = ?").bind(tournamentId),
    db
      .prepare("DELETE FROM entry_members WHERE entry_id IN (SELECT id FROM entries WHERE tournament_id = ?)")
      .bind(tournamentId),
    db.prepare("DELETE FROM entries WHERE tournament_id = ?").bind(tournamentId),
    db.prepare("DELETE FROM registrations WHERE tournament_id = ?").bind(tournamentId),
    db.prepare("DELETE FROM tournaments WHERE id = ?").bind(tournamentId),
  ];

  await db.batch(statements);
  await log(viewer, "tournament.delete", "tournament", tournamentId, tournament.name, `Suppression du tournoi ${tournament.name}`);
  revalidatePath("/organisation/tournois");
  revalidatePath("/tournois");
  revalidatePath("/accueil");
  redirect(`/organisation/tournois?supprime=${encodeURIComponent(tournament.name)}`);
}

/* -------------------------------------------------------------------------- */
/*                            Structure et matchs                             */
/* -------------------------------------------------------------------------- */

export async function generateStructure(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const tournament = await assertTournament(tournamentId, viewer);
  const settings = parseSettings(tournament.settings);

  if (tournament.structure_generated === 1) {
    redirect(`/organisation/tournois/${tournamentId}?erreur=deja`);
  }

  const registrations = drawRegistrations(await listRegistrations(tournamentId));
  if (registrations.length < 2) {
    redirect(`/organisation/tournois/${tournamentId}?erreur=inscriptions`);
  }

  // La rencontre par équipes n'a pas encore de moteur de structure en v2 :
  // mieux vaut refuser que créer un tournoi vide.
  if (settings.format === "interclub") {
    redirect(`/organisation/tournois/${tournamentId}?erreur=format`);
  }

  // Ronde continue en double : la première ronde compose les paires avec la même
  // règle que les suivantes. Tournantes, elle ouvre le tourniquet (aucune paire
  // ne revient) ; fixes, elle garde les mêmes paires d'un bout à l'autre.
  let entries =
    settings.format === "timed" && settings.discipline !== "singles"
      ? formTimedRound(registrations, settings, 0)
      : formEntries(registrations, settings);
  // Un joker fusionné dans une paire joue normalement ; un joker seul (jokers
  // refusés) attend en dehors des poules et du tableau.
  const sittingOut = entries.filter((entry) => entry.isJoker && entry.registrationIds.length === 1);
  const playable = entries.filter((entry) => !sittingOut.includes(entry));
  const pools = settings.format === "classic" && settings.hasPools;
  if (pools) {
    entries = [...distributeIntoPools(playable, settings.poolCount), ...sittingOut];
  }

  const db = getDb();
  const now = Date.now();
  const statements = [];
  // Tournoi classique sans poule : le tableau final se joue d'entrée.
  const directBracket =
    settings.format === "classic" && !settings.hasPools
      ? buildBracket(playable.map((entry) => ({ id: entry.id, name: entry.name })))
      : null;
  const drafts = directBracket
    ? []
    : settings.format === "timed"
      ? timedMatchDrafts(entries, 1, 0)
      : generatePoolMatches(entries);

  for (const entry of entries) {
    statements.push(
      db
        .prepare(
          `INSERT INTO entries (id, tournament_id, name, pool_index, seed_rank, is_joker, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(entry.id, tournamentId, entry.name, entry.poolIndex, entry.seedRank, entry.isJoker ? 1 : 0, viewer.id, now, now),
    );
    for (const [position, registrationId] of entry.registrationIds.entries()) {
      statements.push(
        db
          .prepare("INSERT INTO entry_members (entry_id, registration_id, position) VALUES (?, ?, ?)")
          .bind(entry.id, registrationId, position),
      );
    }
  }

  if (directBracket) {
    statements.push(...bracketStatements(db, tournamentId, directBracket, 0, now));
  } else {
    for (const draft of drafts) {
      statements.push(
        db
          .prepare(
            `INSERT INTO matches (id, tournament_id, seq, phase, pool_index, round, label, entry_a, entry_b,
                                  status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
          )
          .bind(
            id("mat"),
            tournamentId,
            draft.seq,
            draft.phase,
            draft.poolIndex,
            draft.round,
            draft.label,
            draft.entryA,
            draft.entryB,
            now,
            now,
          ),
      );
    }
  }

  statements.push(
    db
      .prepare("UPDATE tournaments SET structure_generated = 1, status = 'running', updated_at = ? WHERE id = ?")
      .bind(now, tournamentId),
  );

  await db.batch(statements);
  // Chaque tour de terrains devient une série : chrono commun, clôture, écran
  // public. En ronde continue, la première série ne prend que les matchs que
  // les terrains peuvent recevoir : le reste de la ronde attend la suivante.
  let firstWave: { id: string } | null = null;
  if (settings.format === "timed") {
    firstWave = await createWaveFromPool({ db, tournamentId, courtCount: settings.courtCount, now });
    if (!firstWave) {
      await ensureSeriesRows(
        db,
        tournamentId,
        drafts.map((draft) => ({ phase: draft.phase, round: draft.round })),
        now,
      );
    }
  } else {
    await ensureSeriesRows(
      db,
      tournamentId,
      directBracket
        ? directBracket.map((draft) => ({ phase: "bracket" as const, round: draft.round }))
        : drafts.map((draft) => ({ phase: draft.phase, round: draft.round })),
      now,
    );
  }
  // Premier match : le joueur est prévenu tout de suite, même si sa série
  // n'est que la troisième de la journée.
  if (directBracket || drafts.length > 0) {
    await announceSeries({
      tournament,
      phase: directBracket ? "bracket" : settings.format === "timed" ? "timed" : "pool",
      seriesId: firstWave?.id ?? null,
      round: directBracket ? 1 : Math.min(...drafts.map((draft) => draft.round)),
      courtCount: settings.format === "timed" ? settings.courtCount : 0,
      timing: settings.format === "timed" ? "au départ du chrono" : "au lancement du match",
      headline: "Votre premier match",
      minutes: settings.matchDurationMinutes,
    });
  }
  await log(viewer, "tournament.generate", "tournament", tournamentId, tournament.name, "Structure générée");
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  redirect(`/organisation/tournois/${tournamentId}?structure=ok`);
}

/**
 * Passe les qualifiés des poules dans le tableau final. Tous les matchs de
 * poule doivent être terminés : le classement de chaque poule est recalculé à
 * cet instant, puis les `qualifiersPerPool` premiers sont placés dans l'arbre.
 */
export async function startBracket(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const tournament = await assertTournament(tournamentId, viewer);
  const settings = parseSettings(tournament.settings);
  const back = `/organisation/tournois/${tournamentId}`;

  if (settings.format !== "classic" || !settings.hasPools) redirect(`${back}?erreur=tableau`);

  const matches = await listMatches(tournamentId);
  if (matches.some((match) => match.phase === "bracket")) redirect(`${back}?erreur=tableau`);

  const poolMatches = matches.filter((match) => match.phase === "pool");
  if (poolMatches.length === 0 || poolMatches.some((match) => match.status !== "finished")) {
    redirect(`${back}?erreur=poules`);
  }

  const entries = await listEntries(tournamentId);
  const poolIndexes = [...new Set(poolMatches.map((match) => match.pool_index ?? 0))].sort((a, b) => a - b);
  const points = { win: settings.pointsWin, draw: settings.pointsDraw, loss: settings.pointsLoss };

  const qualifiers: Array<{ id: string; name: string }> = [];
  for (let rank = 0; rank < settings.qualifiersPerPool; rank += 1) {
    for (const poolIndex of poolIndexes) {
      const table = computeStandings(
        entries.filter((entry) => entry.pool_index === poolIndex),
        poolMatches
          .filter((match) => match.pool_index === poolIndex)
          .map((match) => ({
            entryA: match.entry_a,
            entryB: match.entry_b,
            scoreA: match.score_a,
            scoreB: match.score_b,
            status: match.status,
          })),
        points,
      );
      const line = table[rank];
      if (line) qualifiers.push({ id: line.entryId, name: line.name });
    }
  }
  if (qualifiers.length < 2) redirect(`${back}?erreur=qualifies`);

  const drafts = buildBracket(qualifiers);
  const db = getDb();
  const now = Date.now();
  await db.batch(bracketStatements(db, tournamentId, drafts, matches.length, now));
  await ensureSeriesRows(
    db,
    tournamentId,
    drafts.map((draft) => ({ phase: "bracket" as const, round: draft.round })),
    now,
  );
  await announceSeries({
    tournament,
    phase: "bracket",
    round: 1,
    courtCount: 0,
    timing: "au lancement du match",
    headline: "Votre match de tableau",
    minutes: settings.matchDurationMinutes,
  });
  await log(
    viewer,
    "tournament.bracket",
    "tournament",
    tournamentId,
    tournament.name,
    `Tableau final : ${qualifiers.length} qualifiés`,
  );
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  revalidatePath(`/tournois/${tournamentId}`);
  redirect(`${back}?tableau=ok`);
}

export async function addTimedRound(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const tournament = await assertTournament(tournamentId, viewer);
  const settings = parseSettings(tournament.settings);
  const back = `/organisation/tournois/${tournamentId}`;
  if (tournament.status === "finished") redirect(`${back}?erreur=termine`);

  const matches = await listMatches(tournamentId);
  const seriesRows = await listSeries(tournamentId);
  const board = seriesBoard(buildSeriesBoard(seriesRows, matches));
  const current = board.current;
  // Série ouverte dont tous les matchs sont joués : il reste à la clôturer. Une
  // nouvelle ronde attendrait les mêmes joueurs et les mêmes terrains.
  if (current && !current.done && current.total > 0 && current.missing === 0) {
    redirect(`${back}?erreur=rondes`);
  }
  // Des scores saisis sans que le chrono soit parti : la série est en cours de
  // saisie, on ne programme pas une ronde par-dessus. Une série arrêtée avant
  // son terme est close : ses matchs sans score ne bloquent rien.
  if (current && !current.done && !current.started && current.finished > 0) {
    redirect(`${back}?erreur=rondes`);
  }

  // La série suivante se prépare pendant que la série en cours se joue : elle
  // ne démarre pas avant sa clôture, mais les paires sont prêtes et les joueurs
  // reçoivent leur terrain d'avance. Une série déjà préparée (chrono pas parti,
  // aucun match joué) est refaite : ses matchs retournent dans la file et une
  // nouvelle ronde complète les terrains libres. Un match déjà joué ne bouge
  // jamais.
  const registrations = (await listRegistrations(tournamentId)).filter(
    (registration) => registration.status === "confirmed",
  );
  const outcome = await prepareNextWave({
    db: getDb(),
    tournamentId,
    settings,
    registrations: registrations.map((registration) => ({
      id: registration.id,
      name: registration.player_name,
      weight: registration.weight_estimate ?? 2,
      seedRank: registration.seed_rank,
      gender: registration.gender,
    })),
    viewerId: viewer.id,
    now: Date.now(),
    mixedOk: String(formData.get("mixedOk") ?? "") === "1",
  });
  if (!outcome.ok) {
    redirect(`${back}?erreur=${outcome.reason === "mixte" ? "mixte" : "inscriptions"}`);
  }

  // La série est prête : chaque joueur connaît déjà son terrain et son
  // adversaire, un match à l'avance.
  await announceSeries({
    tournament,
    phase: "timed",
    seriesId: outcome.id,
    courtCount: settings.courtCount,
    timing: "au départ du chrono",
    headline: "Votre match",
    minutes: settings.matchDurationMinutes,
  });

  await log(
    viewer,
    "tournament.round",
    "tournament",
    tournamentId,
    tournament.name,
    `Série ${outcome.ordinal} préparée (${outcome.matches} match(s), ${outcome.rounds.map((round) => `ronde ${round}`).join(" et ")})`,
  );
  revalidatePath(back);
  revalidatePath(`/ecran/${tournamentId}`);
  redirect(`${back}?ronde=${outcome.round}`);
}

export async function enterScore(formData: FormData): Promise<void> {
  await ensureSeriesSchema();
  const viewer = await staff();
  const matchId = cleanText(formData.get("matchId"), 80);
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  // Un arbitre ou un organisateur ne saisit que dans son propre club.
  await staffTournament(tournamentId, viewer);

  const scoreA = clampInt(formData.get("scoreA"), 0, 99, -1);
  const scoreB = clampInt(formData.get("scoreB"), 0, 99, -1);
  if (scoreA < 0 || scoreB < 0) {
    redirect(`/organisation/tournois/${tournamentId}?erreur=score`);
  }

  const match = await row<{
    entry_a: string | null;
    entry_b: string | null;
    status: string;
    winner_entry_id: string | null;
    next_match_id: string | null;
    forfeit_side: string | null;
  }>(
    "SELECT entry_a, entry_b, status, winner_entry_id, next_match_id, forfeit_side FROM matches WHERE id = ? AND tournament_id = ?",
    [matchId, tournamentId],
  );
  if (!match) redirect(`/organisation/tournois/${tournamentId}?erreur=introuvable`);
  // Un forfait est un résultat : il ne se réécrit pas comme un score joué.
  if (match.forfeit_side) redirect(`/organisation/tournois/${tournamentId}?erreur=forfait`);

  const winner = scoreA === scoreB ? null : scoreA > scoreB ? match.entry_a : match.entry_b;

  // Correction d'un match de tableau : si le tour suivant est déjà joué, un
  // nouveau vainqueur rendrait l'arbre incohérent. On refuse alors la
  // correction au lieu d'effacer silencieusement un score en aval.
  if (match.next_match_id) {
    const next = await row<{ status: string }>("SELECT status FROM matches WHERE id = ?", [match.next_match_id]);
    if (correctionBlocked(next?.status ?? null, match.winner_entry_id, winner)) {
      redirect(`/organisation/tournois/${tournamentId}?erreur=aval`);
    }
  }
  await write(
    `UPDATE matches SET score_a = ?, score_b = ?, status = 'finished', winner_entry_id = ?,
            result_entered_by = ?, pending_score_a = NULL, pending_score_b = NULL, pending_side = NULL,
            pending_by = NULL, pending_at = NULL, updated_at = ?
      WHERE id = ?`,
    [scoreA, scoreB, winner, viewer.id, Date.now(), matchId],
  );

  await advanceBracketWinner(matchId);
  await log(viewer, "match.score", "match", matchId, matchId, `Score ${scoreA} – ${scoreB}`);
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  revalidatePath("/organisation");
  redirect(`/organisation/tournois/${tournamentId}?score=ok`);
}

/**
 * Lance un match sur un terrain. C'est l'instant où la présence compte : si le
 * pointage existe et qu'une équipe n'a personne, le lancement est refusé pour
 * que l'organisation déclare le forfait.
 */
export async function startMatch(formData: FormData): Promise<void> {
  const viewer = await staff();
  const matchId = cleanText(formData.get("matchId"), 80);
  const tournamentId = cleanText(formData.get("tournamentId"), 80);
  const tournament = await staffTournament(tournamentId, viewer);
  const settings = parseSettings(tournament.settings);
  const back = `/organisation/tournois/${tournamentId}`;
  if (tournament.status === "finished") redirect(`${back}?erreur=termine`);
  const wantedCourt = clampInt(formData.get("court"), 0, 24, 0);

  const match = await row<{
    phase: string;
    round: number;
    series_id: string | null;
    entry_a: string | null;
    entry_b: string | null;
    status: string;
  }>("SELECT phase, round, series_id, entry_a, entry_b, status FROM matches WHERE id = ? AND tournament_id = ?", [
    matchId,
    tournamentId,
  ]);
  if (!match) redirect(`${back}?erreur=introuvable`);
  if (match.status === "finished") redirect(`${back}?erreur=fini`);

  const [seriesRows, matches] = await Promise.all([listSeries(tournamentId), listMatches(tournamentId)]);
  const slots = buildSeriesBoard(seriesRows, matches);
  const board = seriesBoard(slots);
  const current = board.current;
  const slot =
    slots.find((line) =>
      match.series_id
        ? line.id === match.series_id
        : line.phase === seriesPhase(match.phase) && line.round === match.round,
    ) ?? null;
  if (!slot || slot.done) redirect(`${back}?erreur=serie`);

  // Deux façons de lancer un match. Sa série est en cours : cas normal, le
  // chrono de la série est parti. Ou la série suivante prend un terrain libre
  // pendant que la précédente termine ses derniers matchs : dans ce cas aucun
  // joueur du match ne doit être encore sur un terrain.
  const early = !slot.started;
  if (!early && slot !== current) redirect(`${back}?erreur=serie`);
  if (early && (!current || !current.started || board.next === null || slot !== board.next)) {
    redirect(`${back}?erreur=chrono`);
  }

  const attendance = await row<{ total: number }>(
    "SELECT COUNT(*) AS total FROM tournament_attendance WHERE tournament_id = ?",
    [tournamentId],
  );
  if ((attendance?.total ?? 0) > 0) {
    const present = await rows<{ entry_id: string; total: number; here: number }>(
      `SELECT em.entry_id, COUNT(*) AS total,
              SUM(CASE WHEN a.registration_id IS NULL THEN 0 ELSE 1 END) AS here
         FROM entry_members em
         LEFT JOIN tournament_attendance a
           ON a.registration_id = em.registration_id AND a.tournament_id = ?
        WHERE em.entry_id IN (?, ?)
        GROUP BY em.entry_id`,
      [tournamentId, match.entry_a ?? "", match.entry_b ?? ""],
    );
    const absent = present.find((line) => line.here === 0 && line.total > 0);
    if (absent) {
      const name = await row<{ name: string }>("SELECT name FROM entries WHERE id = ?", [absent.entry_id]);
      redirect(`${back}?erreur=absent&equipe=${encodeURIComponent(name?.name ?? "")}`);
    }
  }

  // Un terrain porte un seul match : on regarde tout le tournoi, pas seulement
  // la série en cours, sinon deux séries prendraient le même terrain.
  const busyCourts = busyCourtNumbers(matches);
  let court: number | null =
    wantedCourt >= 1 && wantedCourt <= settings.courtCount && !busyCourts.has(wantedCourt)
      ? wantedCourt
      : null;
  if (court === null) {
    for (let candidate = 1; candidate <= settings.courtCount; candidate += 1) {
      if (!busyCourts.has(candidate)) {
        court = candidate;
        break;
      }
    }
  }
  if (court === null) redirect(`${back}?erreur=terrains&matchs=1&terrains=${settings.courtCount}`);

  if (early) {
    const entries = await listEntries(tournamentId);
    const members = new Map(
      entries.map((entry) => [entry.id, (entry.member_ids ?? "").split(",").filter(Boolean)]),
    );
    if (!playersFree(match, members, busyPlayerIds(matches, members))) {
      redirect(`${back}?erreur=joueurs`);
    }
  }

  const now = Date.now();
  await write(
    "UPDATE matches SET status = 'running', court = ?, started_at = ?, updated_at = ? WHERE id = ? AND tournament_id = ?",
    [court, now, now, matchId, tournamentId],
  );
  // Le créneau de la série suit le dernier match parti : un match lancé en
  // retard repousse la fin du chrono, sinon l'écran afficherait 00:00 pendant
  // que des joueurs jouent encore.
  if (slot === current && slot.id !== null) {
    const endsAt = now + settings.matchDurationMinutes * 60_000;
    await write("UPDATE series SET ends_at = ?, updated_at = ? WHERE id = ? AND (ends_at IS NULL OR ends_at < ?)", [
      endsAt,
      now,
      slot.id,
      endsAt,
    ]);
  }
  await announceMatchStart({
    tournament,
    matchId,
    court,
    minutes: settings.matchDurationMinutes,
  });
  revalidatePath("/organisation");
  revalidatePath(back);
  revalidatePath(`/ecran/${tournamentId}`);
  redirect(`${back}?serie=lance`);
}

/* -------------------------------------------------------------------------- */
/*                                Inscriptions                                */
/* -------------------------------------------------------------------------- */

export async function decideRegistration(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const registrationId = String(formData.get("registrationId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const tournament = await assertTournament(tournamentId, viewer);
  if (!["confirmed", "waitlist", "cancelled"].includes(decision)) {
    redirect(`/organisation/tournois/${tournamentId}`);
  }

  const registration = await row<{ user_id: string; player_name: string }>(
    "SELECT user_id, player_name FROM registrations WHERE id = ? AND tournament_id = ?",
    [registrationId, tournamentId],
  );
  if (!registration) redirect(`/organisation/tournois/${tournamentId}`);

  // Confirmer une demande ne doit pas faire dépasser le plafond de joueurs.
  if (decision === "confirmed" && tournament.max_participants !== null) {
    const confirmedCount = await row<{ total: number }>(
      "SELECT COUNT(*) AS total FROM registrations WHERE tournament_id = ? AND status = 'confirmed'",
      [tournamentId],
    );
    if ((confirmedCount?.total ?? 0) >= tournament.max_participants) {
      redirect(`/organisation/tournois/${tournamentId}?erreur=complet`);
    }
  }

  await write(
    "UPDATE registrations SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
    [decision, viewer.id, Date.now(), registrationId],
  );
  const notificationId = id("ntf");
  const noticeTitle =
    decision === "confirmed"
      ? "Inscription confirmée"
      : decision === "waitlist"
        ? "Inscription en liste d'attente"
        : "Inscription annulée";
  const noticeBody =
    decision === "confirmed"
      ? `Votre inscription à ${tournament.name} est confirmée.`
      : decision === "waitlist"
        ? `Le tournoi ${tournament.name} est complet : vous êtes en liste d'attente.`
        : `Votre inscription à ${tournament.name} a été annulée par l'organisation.`;
  await write(
    `INSERT INTO notifications (id, user_id, kind, title, body, tournament_id, tournament_name, created_at)
     VALUES (?, ?, 'registration', ?, ?, ?, ?, ?)`,
    [notificationId, registration.user_id, noticeTitle, noticeBody, tournamentId, tournament.name, Date.now()],
  );
  const pushOutcome = await sendPushToUsers([registration.user_id], {
    title: noticeTitle,
    body: noticeBody,
    url: `/tournois/${tournamentId}`,
  });
  if (pushOutcome !== "skipped") {
    await write("UPDATE notifications SET push_status = ? WHERE id = ?", [
      pushStatusOf(pushOutcome),
      notificationId,
    ]);
  }

  revalidatePath(`/organisation/tournois/${tournamentId}`);
  redirect(`/organisation/tournois/${tournamentId}?inscription=${decision}`);
}

export async function addRegistrationByAdmin(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const userId = String(formData.get("userId") ?? "");
  const tournament = await assertTournament(tournamentId, viewer);
  if (!userId) redirect(`/organisation/tournois/${tournamentId}`);

  const player = await row<{ id: string; name: string }>("SELECT id, name FROM users WHERE id = ?", [userId]);
  if (!player) redirect(`/organisation/tournois/${tournamentId}?erreur=joueur`);

  const existing = await row<{ id: string }>(
    "SELECT id FROM registrations WHERE tournament_id = ? AND user_id = ? AND status <> 'cancelled'",
    [tournamentId, userId],
  );
  if (existing) redirect(`/organisation/tournois/${tournamentId}?erreur=deja`);

  // Le plafond vaut aussi pour l'inscription faite par l'organisation.
  const confirmed = await row<{ total: number }>(
    "SELECT COUNT(*) AS total FROM registrations WHERE tournament_id = ? AND status = 'confirmed'",
    [tournamentId],
  );
  if (tournament.max_participants !== null && (confirmed?.total ?? 0) >= tournament.max_participants) {
    redirect(`/organisation/tournois/${tournamentId}?erreur=complet`);
  }

  await write(
    `INSERT INTO registrations (id, tournament_id, user_id, player_name, status, registered_by, created_at)
     VALUES (?, ?, ?, ?, 'confirmed', ?, ?)`,
    [id("reg"), tournamentId, userId, player.name, viewer.id, Date.now()],
  );
  await log(viewer, "registration.admin", "tournament", tournamentId, tournament.name, `Inscription de ${player.name}`);
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  redirect(`/organisation/tournois/${tournamentId}?inscription=ajoutee`);
}

/* -------------------------------------------------------------------------- */
/*                                   Comptes                                  */
/* -------------------------------------------------------------------------- */

export async function createPlayer(formData: FormData): Promise<void> {
  const viewer = await manager();
  const name = cleanText(formData.get("name"), 80);
  const email = cleanText(formData.get("email"), 254).toLowerCase();
  const role = String(formData.get("role") ?? "player");
  const password = String(formData.get("password") ?? "").slice(0, 256);
  const profile = parseSportsProfile({
    alias: formData.get("alias"),
    gender: formData.get("gender"),
    level: formData.get("level"),
    weightEstimate: formData.get("weightEstimate"),
  });

  if (name.length < 2 || !email.includes("@") || password.length < 10) {
    redirect("/organisation/joueurs?erreur=champs");
  }
  // Le profil sert aux tirages : sans surnom ni classement (ou niveau estimé),
  // la création est refusée plutôt que de créer un joueur impossible à peser.
  if (!profile) redirect("/organisation/joueurs?erreur=profil");
  if (!["player", "referee", "organizer"].includes(role)) redirect("/organisation/joueurs?erreur=role");
  if (viewer.role !== "admin" && role !== "player" && role !== "referee") {
    redirect("/organisation/joueurs?erreur=droits");
  }

  const emailIndex = await blindIndex(email);
  const existing = await row<{ id: string }>("SELECT id FROM users WHERE email_index = ?", [emailIndex]);
  if (existing) redirect("/organisation/joueurs?erreur=existe");

  const userId = id("usr");
  const now = Date.now();
  await write(
    `INSERT INTO users (id, email, email_index, name, alias, gender, club_id, role, level, weight_estimate,
                        sports_updated_by, sports_updated_at, must_change_password, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    [
      userId,
      await encryptField(email),
      emailIndex,
      name,
      profile.alias,
      profile.gender,
      viewer.clubId,
      role,
      profile.level,
      profile.weightEstimate,
      viewer.id,
      now,
      now,
      now,
    ],
  );
  await setPassword(userId, email, password);
  await log(viewer, "user.create", "user", userId, name, `Création du compte ${name} (${role})`);

  revalidatePath("/organisation/joueurs");
  redirect(`/organisation/joueurs?cree=${encodeURIComponent(name)}`);
}

export async function updatePlayerRole(formData: FormData): Promise<void> {
  const viewer = await manager();
  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");
  if (!["player", "referee", "organizer", "admin"].includes(role)) redirect("/organisation/joueurs?erreur=role");
  if (viewer.role !== "admin" && role !== "player" && role !== "referee") {
    redirect("/organisation/joueurs?erreur=droits");
  }
  if (userId === viewer.id) redirect("/organisation/joueurs?erreur=soi");

  const target = await row<{ name: string; role: string }>(
    "SELECT name, role FROM users WHERE id = ? AND deleted_at IS NULL",
    [userId],
  );
  if (!target) redirect("/organisation/joueurs?erreur=introuvable");
  // Un organisateur ne touche pas à un compte de niveau égal ou supérieur :
  // seul un administrateur peut rétrograder un autre administrateur.
  if (viewer.role !== "admin" && (target.role === "admin" || target.role === "organizer")) {
    redirect("/organisation/joueurs?erreur=droits");
  }

  await write("UPDATE users SET role = ? WHERE id = ?", [role, userId]);
  await log(viewer, "user.role", "user", userId, target.name, `Rôle modifié en ${role}`);
  revalidatePath("/organisation/joueurs");
  redirect("/organisation/joueurs?role=ok");
}

export async function resetPlayerPassword(formData: FormData): Promise<void> {
  const viewer = await manager();
  const userId = String(formData.get("userId") ?? "");
  const password = String(formData.get("password") ?? "").slice(0, 256);
  if (password.length < 10) redirect("/organisation/joueurs?erreur=motdepasse");

  const target = await row<{ name: string; email: string; role: string }>(
    "SELECT name, email, role FROM users WHERE id = ?",
    [userId],
  );
  if (!target) redirect("/organisation/joueurs?erreur=introuvable");
  if (viewer.role !== "admin" && (target.role === "admin" || target.role === "organizer")) {
    redirect("/organisation/joueurs?erreur=droits");
  }

  const targetEmail = await decryptField(target.email);
  if (!targetEmail) redirect("/organisation/joueurs?erreur=introuvable");
  await setPassword(userId, targetEmail, password);
  await write("UPDATE users SET must_change_password = 1 WHERE id = ?", [userId]);
  await log(viewer, "user.password", "user", userId, target.name, "Mot de passe provisoire réinitialisé");
  revalidatePath("/organisation/joueurs");
  redirect("/organisation/joueurs?motdepasse=ok");
}

export async function deletePlayer(formData: FormData): Promise<void> {
  const viewer = await manager();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) redirect("/organisation/joueurs?erreur=introuvable");
  if (userId === viewer.id) redirect("/organisation/joueurs?erreur=soi");

  const target = await row<{ name: string; role: string }>(
    "SELECT name, role FROM users WHERE id = ? AND deleted_at IS NULL",
    [userId],
  );
  if (!target) redirect("/organisation/joueurs?erreur=introuvable");
  if (viewer.role !== "admin" && (target.role === "admin" || target.role === "organizer")) {
    redirect("/organisation/joueurs?erreur=droits");
  }
  if (target.role === "admin") {
    const admins = await row<{ total: number }>(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND deleted_at IS NULL",
    );
    if ((admins?.total ?? 0) <= 1) redirect("/organisation/joueurs?erreur=dernier");
  }

  // Suppression logique : le compte sort des listes et ne peut plus se
  // connecter (identités et sessions retirées), mais les tournois passés
  // gardent le nom du joueur. L'index aveugle est libéré pour que l'adresse
  // puisse servir à un nouveau compte.
  const now = Date.now();
  await write(
    `UPDATE users SET deleted_at = ?, email_index = ?, email = ?, must_change_password = 0,
            last_seen_at = ?
      WHERE id = ?`,
    [now, `supprime:${userId}`, await encryptField(`supprime-${userId}@invalide.local`), now, userId],
  );
  await write("DELETE FROM auth_identities WHERE user_id = ?", [userId]);
  await write("DELETE FROM sessions WHERE user_id = ?", [userId]);
  await log(viewer, "user.delete", "user", userId, target.name, `Suppression du compte ${target.name}`);
  revalidatePath("/organisation/joueurs");
  redirect(`/organisation/joueurs?supprime=${encodeURIComponent(target.name)}`);
}

/* -------------------------------------------------------------------------- */
/*                                  Gymnases                                  */
/* -------------------------------------------------------------------------- */

export async function createVenue(formData: FormData): Promise<void> {
  const viewer = await manager();
  const name = cleanText(formData.get("name"), 120);
  if (name.length < 2) redirect("/organisation/gymnases?erreur=nom");

  await write(
    `INSERT INTO venues (id, name, address, city, postal_code, phone, email, is_active, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    [
      id("ven"),
      name,
      cleanText(formData.get("address"), 200) || null,
      cleanText(formData.get("city"), 80) || null,
      cleanText(formData.get("postalCode"), 16) || null,
      await encryptField(cleanText(formData.get("phone"), 40) || null),
      await encryptField(cleanText(formData.get("email"), 254) || null),
      viewer.id,
      Date.now(),
    ],
  );
  revalidatePath("/organisation/gymnases");
  redirect("/organisation/gymnases?cree=ok");
}

export async function updateVenue(formData: FormData): Promise<void> {
  const viewer = await manager();
  const venueId = String(formData.get("venueId") ?? "");
  const name = cleanText(formData.get("name"), 120);
  if (!venueId) redirect("/organisation/gymnases?erreur=introuvable");
  if (name.length < 2) redirect(`/organisation/gymnases?erreur=nom&gymnase=${venueId}`);

  const venue = await row<{ name: string }>("SELECT name FROM venues WHERE id = ?", [venueId]);
  if (!venue) redirect("/organisation/gymnases?erreur=introuvable");

  await write(
    `UPDATE venues SET name = ?, address = ?, city = ?, postal_code = ?, phone = ?, email = ?
      WHERE id = ?`,
    [
      name,
      cleanText(formData.get("address"), 200) || null,
      cleanText(formData.get("city"), 80) || null,
      cleanText(formData.get("postalCode"), 16) || null,
      await encryptField(cleanText(formData.get("phone"), 40) || null),
      await encryptField(cleanText(formData.get("email"), 254) || null),
      venueId,
    ],
  );
  await log(viewer, "venue.update", "venue", venueId, name, `Gymnase ${name} modifié`);
  revalidatePath("/organisation/gymnases");
  redirect("/organisation/gymnases?modifie=ok");
}

export async function setVenueActive(formData: FormData): Promise<void> {
  const viewer = await manager();
  const venueId = String(formData.get("venueId") ?? "");
  const venue = await row<{ name: string; is_active: number }>(
    "SELECT name, is_active FROM venues WHERE id = ?",
    [venueId],
  );
  if (!venue) redirect("/organisation/gymnases?erreur=introuvable");

  const active = venue.is_active ? 0 : 1;
  await write("UPDATE venues SET is_active = ? WHERE id = ?", [active, venueId]);
  await log(
    viewer,
    "venue.active",
    "venue",
    venueId,
    venue.name,
    active ? `Gymnase ${venue.name} réactivé` : `Gymnase ${venue.name} désactivé`,
  );
  revalidatePath("/organisation/gymnases");
  redirect(`/organisation/gymnases?${active ? "reactive" : "desactive"}=ok`);
}

export async function deleteVenue(formData: FormData): Promise<void> {
  const viewer = await manager();
  const venueId = String(formData.get("venueId") ?? "");
  if (!venueId) redirect("/organisation/gymnases?erreur=introuvable");

  const venue = await row<{ name: string }>("SELECT name FROM venues WHERE id = ?", [venueId]);
  if (!venue) redirect("/organisation/gymnases?erreur=introuvable");

  const used = await row<{ total: number }>(
    "SELECT COUNT(*) AS total FROM tournaments WHERE venue_id = ?",
    [venueId],
  );
  if ((used?.total ?? 0) > 0) {
    redirect(`/organisation/gymnases?erreur=utilise&tournois=${used!.total}`);
  }

  await write("DELETE FROM venues WHERE id = ?", [venueId]);
  await log(viewer, "venue.delete", "venue", venueId, venue.name, `Gymnase ${venue.name} supprimé`);
  revalidatePath("/organisation/gymnases");
  redirect(`/organisation/gymnases?supprime=${encodeURIComponent(venue.name)}`);
}

/* -------------------------------------------------------------------------- */
/*                                  Annonces                                  */
/* -------------------------------------------------------------------------- */

export async function createAnnouncement(formData: FormData): Promise<void> {
  const viewer = await manager();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const title = cleanText(formData.get("title"), 120);
  const body = cleanText(formData.get("body"), 4000);
  const tournament = await assertTournament(tournamentId, viewer);
  if (title.length < 2 || body.length < 2) redirect(`/organisation/tournois/${tournamentId}?erreur=annonce`);

  const recipientRows = await rows<{ user_id: string; email: string | null }>(
    `SELECT DISTINCT r.user_id, u.email
       FROM registrations r JOIN users u ON u.id = r.user_id
      WHERE r.tournament_id = ? AND r.status = 'confirmed'`,
    [tournamentId],
  );
  const recipients = await Promise.all(
    recipientRows.map(async (recipient) => ({
      user_id: recipient.user_id,
      email: await decryptField(recipient.email),
    })),
  );

  const announcementId = id("ann");
  const now = Date.now();
  const db = getDb();
  const statements = [
    db
      .prepare(
        `INSERT INTO announcements (id, tournament_id, tournament_name, title, body, created_by, created_by_name,
                                    created_at, recipient_count, email_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(announcementId, tournamentId, tournament.name, title, body, viewer.id, viewer.name, now, recipients.length, "pending"),
  ];

  for (const recipient of recipients) {
    statements.push(
      db
        .prepare(
          `INSERT INTO notifications (id, user_id, kind, title, body, tournament_id, tournament_name,
                                      announcement_id, author_name, created_at)
           VALUES (?, ?, 'announcement', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id("ntf"), recipient.user_id, title, body, tournamentId, tournament.name, announcementId, viewer.name, now),
    );
    statements.push(
      db
        .prepare(
          `INSERT INTO email_outbox (id, to_email, subject, body, status, created_at, announcement_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id("mail"),
          await encryptField(recipient.email),
          `${tournament.name} — ${title}`,
          body,
          "pending",
          now,
          announcementId,
        ),
    );
  }

  await db.batch(statements);
  const pushOutcome = await sendPushToUsers(
    recipients.map((recipient) => recipient.user_id),
    { title: `${tournament.name} — ${title}`, body, url: `/tournois/${tournamentId}` },
  );
  if (pushOutcome !== "skipped") {
    await write("UPDATE notifications SET push_status = ? WHERE announcement_id = ?", [
      pushStatusOf(pushOutcome),
      announcementId,
    ]);
  }
  await log(viewer, "announcement.create", "tournament", tournamentId, tournament.name, `Annonce « ${title} »`);
  revalidatePath(`/organisation/tournois/${tournamentId}`);
  redirect(`/organisation/tournois/${tournamentId}?annonce=ok`);
}

/* -------------------------------------------------------------------------- */
/*                                  Réglages                                  */
/* -------------------------------------------------------------------------- */

export async function updateClubSettings(formData: FormData): Promise<void> {
  const viewer = await manager();
  const clubName = String(formData.get("clubName") ?? "").trim();
  if (clubName.length < 2) redirect("/organisation/reglages?erreur=nom");
  if (viewer.role !== "admin") redirect("/organisation/reglages?erreur=droits");

  await write(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('club_name', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [JSON.stringify(clubName), viewer.id, Date.now()],
  );
  revalidatePath("/organisation/reglages");
  redirect("/organisation/reglages?enregistre=ok");
}

export async function retryEmailOutbox(): Promise<void> {
  const viewer = await manager();
  const pending = await row<{ total: number }>(
    "SELECT COUNT(*) AS total FROM email_outbox WHERE status IN ('pending', 'failed')",
  );
  await write(
    "UPDATE email_outbox SET status = 'skipped', last_error = ? WHERE status IN ('pending', 'failed')",
    [process.env.BREVO_API_KEY ? "Envoi non déclenché" : "Aucune clé Brevo configurée"],
  );
  await log(
    viewer,
    "email.retry",
    "system",
    "outbox",
    "File e-mail",
    `${pending?.total ?? 0} message(s) traités sans envoi`,
  );
  revalidatePath("/organisation/reglages");
  redirect("/organisation/reglages?outbox=ok");
}
