import { ConvexError, v } from "convex/values";
import { AUDIT_ACTIONS } from "../lib/audit";
import {
  buildPairs,
  effectiveWeight,
  launchOrder,
  type LevelGridRow,
  type PairingMode,
} from "../lib/badminton";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { recordAudit } from "./audit";
import { loadLevelGrid } from "./grid";
import { computeInterclubStandings } from "./interclub";
import {
  canManageTournament,
  isStaff,
  requireStaff,
  requireTournamentManager,
  requireViewer,
  roleOfUser,
} from "./permissions";
import { ROLES } from "./schema";

type Ctx = QueryCtx | MutationCtx;

/**
 * Portée d'un officiel sur un match : un administrateur agit partout, un
 * organisateur de tournois seulement sur ceux de son club, un arbitre sur les
 * matchs qui lui sont confiés.
 */
async function assertStaffScope(
  ctx: Ctx,
  viewer: Doc<"users">,
  match: Doc<"matches">,
): Promise<void> {
  const role = roleOfUser(viewer);
  if (role === ROLES.ADMIN) return;
  if (role !== ROLES.ORGANIZER) return;
  const tournament = await ctx.db.get(match.tournamentId);
  if (!tournament || !canManageTournament(viewer, tournament)) {
    throw new ConvexError(
      "Vous n'intervenez que sur les tournois de votre club.",
    );
  }
}

/**
 * Qui saisit les scores. Les tournois créés avant ce réglage sont considérés
 * comme réservés aux officiels : personne ne perd de droit au passage.
 */
function scoreEntryOf(
  settings: Doc<"tournaments">["settings"],
): "officials" | "players" {
  return settings.scoreEntry ?? "officials";
}

/**
 * Côté du filet où joue une personne, ou `null` si elle n'est pas de ce match.
 * Seules les inscriptions confirmées comptent : un joueur désinscrit ne saisit
 * plus de score.
 */
async function sideOfViewer(
  ctx: Ctx,
  match: Doc<"matches">,
  userId: Id<"users">,
): Promise<"A" | "B" | null> {
  for (const side of ["A", "B"] as const) {
    const entryId = side === "A" ? match.entryA : match.entryB;
    if (!entryId) continue;
    const entry = await ctx.db.get(entryId);
    if (!entry) continue;
    for (const memberId of entry.members) {
      const registration = await ctx.db.get(memberId);
      if (
        registration?.userId === userId &&
        registration.status === "confirmed"
      ) {
        return side;
      }
    }
  }
  return null;
}

/** Ronde continue : utilisé quand un ancien tournoi n'a pas encore ce réglage. */
function pairingModeOf(settings: Doc<"tournaments">["settings"]): PairingMode {
  return settings.pairingMode ?? "balanced";
}

function pairsRotationOf(
  settings: Doc<"tournaments">["settings"],
): "fixed" | "rotating" {
  return settings.pairsRotation ?? "rotating";
}

/** Joueurs confirmés d'un tournoi, têtes de série d'abord. */
async function confirmedRegistrations(
  ctx: Ctx,
  tournamentId: Id<"tournaments">,
): Promise<Doc<"registrations">[]> {
  const rows = await ctx.db
    .query("registrations")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .take(500);
  return rows
    .filter((row) => row.status === "confirmed")
    .sort((a, b) => a._creationTime - b._creationTime);
}

/** Profils des joueurs rattachés à des comptes, indexés par utilisateur. */
async function loadProfiles(
  ctx: Ctx,
  registrations: Doc<"registrations">[],
): Promise<Map<Id<"users">, Doc<"users">>> {
  const profiles = new Map<Id<"users">, Doc<"users">>();
  for (const registration of registrations) {
    if (!registration.userId || profiles.has(registration.userId)) continue;
    const user = await ctx.db.get(registration.userId);
    if (user) profiles.set(registration.userId, user);
  }
  return profiles;
}

/** Poids de jeu d'une inscription : classement officiel ou niveau estimé. */
function weightOfRegistration(
  registration: Doc<"registrations"> | undefined,
  profiles: Map<Id<"users">, Doc<"users">>,
  grid: LevelGridRow[],
): number {
  if (!registration) return 0;
  const profile = registration.userId
    ? profiles.get(registration.userId)
    : undefined;
  return effectiveWeight(profile, grid);
}

/* -------------------------------------------------------------------------- */
/*                          Structure des tableaux                            */
/* -------------------------------------------------------------------------- */

export function poolLabel(poolIndex: number): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return letters[poolIndex] ?? String(poolIndex + 1);
}

export function bracketSizeFor(count: number): number {
  let size = 1;
  while (size < Math.max(2, count)) size *= 2;
  return size;
}

/** Standard bracket seeding: 1 vs 8, 4 vs 5, 2 vs 7, 3 vs 6 … */
export function bracketSeeds(size: number): number[] {
  let seeds = [1];
  while (seeds.length < size) {
    const next: number[] = [];
    const total = seeds.length * 2 + 1;
    for (const seed of seeds) next.push(seed, total - seed);
    seeds = next;
  }
  return seeds;
}

export function roundLabel(round: number, totalRounds: number): string {
  const entrants = 2 ** (totalRounds - round + 1);
  if (entrants === 2) return "Finale";
  if (entrants === 4) return "Demi-finales";
  if (entrants === 8) return "Quarts de finale";
  if (entrants === 16) return "Huitièmes de finale";
  if (entrants === 32) return "Seizièmes de finale";
  return `Tour ${round}`;
}

/** Seeds first, spread across the pools in a snake draw. */
export function orderEntries(entries: Doc<"entries">[]): Doc<"entries">[] {
  const seeded = entries
    .filter((entry) => entry.seedRank !== undefined)
    .sort((a, b) => (a.seedRank ?? 0) - (b.seedRank ?? 0));
  const rest = entries
    .filter((entry) => entry.seedRank === undefined)
    .sort((a, b) => a._creationTime - b._creationTime);
  return [...seeded, ...rest];
}

export function distributePools(
  entries: Doc<"entries">[],
  poolCount: number,
): Doc<"entries">[][] {
  const pools: Doc<"entries">[][] = Array.from({ length: poolCount }, () => []);
  orderEntries(entries).forEach((entry, index) => {
    const pass = Math.floor(index / poolCount);
    const position = index % poolCount;
    const target = pass % 2 === 0 ? position : poolCount - 1 - position;
    pools[target].push(entry);
  });
  return pools;
}

/** Round-robin schedule (circle method), with a bye when the pool is odd. */
export function roundRobinRounds(
  count: number,
): Array<Array<[number, number]>> {
  const rotation = Array.from({ length: count }, (_, index) => index);
  if (count % 2 === 1) rotation.push(-1);
  const size = rotation.length;
  const rounds: Array<Array<[number, number]>> = [];

  for (let round = 0; round < size - 1; round += 1) {
    const pairs: Array<[number, number]> = [];
    for (let index = 0; index < size / 2; index += 1) {
      const a = rotation[index];
      const b = rotation[size - 1 - index];
      if (a !== -1 && b !== -1) pairs.push([a, b]);
    }
    rounds.push(pairs);
    const fixed = rotation[0];
    const rest = rotation.slice(1);
    rest.unshift(rest.pop() ?? 0);
    rotation.splice(0, rotation.length, fixed, ...rest);
  }
  return rounds;
}

/** Tirage reproductible : une même ronde retentée donne les mêmes matchs. */
function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededShuffle<T>(items: T[], seed: number): T[] {
  const random = mulberry32(seed);
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

/* -------------------------------------------------------------------------- */
/*                                 Classement                                 */
/* -------------------------------------------------------------------------- */

type StandingRow = {
  rank: number;
  entryId: Id<"entries">;
  name: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  setsFor: number;
  setsAgainst: number;
  difference: number;
};

function federalPoints(
  grid: Array<{ label: string; points: number }>,
  label: string | undefined,
): number {
  if (!label) return 0;
  return grid.find((row) => row.label === label)?.points ?? 0;
}

async function computeStandings(
  ctx: Ctx,
  entries: Doc<"entries">[],
  matches: Doc<"matches">[],
  settings: Doc<"tournaments">["settings"],
): Promise<StandingRow[]> {
  const finished = matches.filter((match) => match.status === "finished");

  // Federal mode scores the opponent's ranking, so resolve each entry's ranking.
  const rankingByEntry = new Map<Id<"entries">, string | undefined>();
  for (const entry of entries) {
    const first = entry.members[0];
    if (!first) continue;
    const registration = await ctx.db.get(first);
    rankingByEntry.set(entry._id, registration?.federalRanking);
  }

  const rows = new Map<Id<"entries">, StandingRow>();
  for (const entry of entries) {
    rows.set(entry._id, {
      rank: 0,
      entryId: entry._id,
      name: entry.name,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      setsFor: 0,
      setsAgainst: 0,
      difference: 0,
    });
  }

  for (const match of finished) {
    if (!match.entryA || !match.entryB) continue;
    const rowA = rows.get(match.entryA);
    const rowB = rows.get(match.entryB);
    if (!rowA || !rowB) continue;
    const scoreA = match.scoreA ?? 0;
    const scoreB = match.scoreB ?? 0;

    rowA.played += 1;
    rowB.played += 1;
    rowA.setsFor += scoreA;
    rowA.setsAgainst += scoreB;
    rowB.setsFor += scoreB;
    rowB.setsAgainst += scoreA;

    if (settings.scoringMode === "federal") {
      rowA.points +=
        scoreA > scoreB
          ? federalPoints(settings.federalGrid, rankingByEntry.get(rowB.entryId))
          : 0;
      rowB.points +=
        scoreB > scoreA
          ? federalPoints(settings.federalGrid, rankingByEntry.get(rowA.entryId))
          : 0;
    } else {
      if (scoreA > scoreB) rowA.points += settings.pointsWin;
      else if (scoreA < scoreB) rowB.points += settings.pointsWin;
      else {
        rowA.points += settings.pointsDraw;
        rowB.points += settings.pointsDraw;
      }
      if (scoreA < scoreB) rowA.points += settings.pointsLoss;
      else if (scoreB < scoreA) rowB.points += settings.pointsLoss;
    }

    if (scoreA > scoreB) rowA.wins += 1;
    else if (scoreB > scoreA) rowB.wins += 1;
    else {
      rowA.draws += 1;
      rowB.draws += 1;
    }
    if (scoreA < scoreB) rowA.losses += 1;
    else if (scoreB < scoreA) rowB.losses += 1;
  }

  const list = [...rows.values()];
  for (const row of list) {
    row.difference = row.setsFor - row.setsAgainst;
  }
  list.sort(
    (a, b) =>
      b.points - a.points ||
      b.difference - a.difference ||
      b.wins - a.wins ||
      a.name.localeCompare(b.name),
  );
  list.forEach((row, index) => {
    row.rank = index + 1;
  });
  return list;
}

/* -------------------------------------------------------------------------- */
/*                       Classement individuel (ronde continue)               */
/* -------------------------------------------------------------------------- */

type IndividualRow = {
  rank: number;
  registrationId: Id<"registrations">;
  userId: Id<"users"> | null;
  name: string;
  weight: number;
  level: string | null;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  isJoker: boolean;
};

/**
 * Classement individuel d'une ronde continue : les points sont crédités joueur
 * par joueur, ce qui permet deux choses impossibles sur un classement par
 * équipe — les partenaires changent à chaque ronde, et les points d'un joker ne
 * sont jamais crédités (ni débités), alors que ceux de son partenaire comptent
 * normalement.
 *
 * Le barème vient d'un seul endroit : la grille des classements. En mode points,
 * on applique les points de victoire/nul/défaite du tournoi ; en mode fédéral,
 * battre un adversaire de poids élevé rapporte davantage, sans pondération
 * supplémentaire.
 */
async function computeIndividualStandings(
  ctx: Ctx,
  tournamentId: Id<"tournaments">,
  settings: Doc<"tournaments">["settings"],
  grid: LevelGridRow[],
  /**
   * Championnat : restreint le calcul à un tableau. Un championnat tient deux
   * classements en parallèle — le simple et le double — alimentés par les
   * mêmes joueurs, mais par des matchs différents.
   */
  discipline?: "singles" | "doubles",
): Promise<IndividualRow[]> {
  const registrations = await confirmedRegistrations(ctx, tournamentId);
  const profiles = await loadProfiles(ctx, registrations);
  const entries = await ctx.db
    .query("entries")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .take(500);
  const entryById = new Map(entries.map((entry) => [entry._id, entry]));
  const registrationById = new Map(
    registrations.map((registration) => [registration._id, registration]),
  );

  const rows = new Map<Id<"registrations">, IndividualRow>();
  for (const registration of registrations) {
    const profile = registration.userId
      ? profiles.get(registration.userId)
      : undefined;
    rows.set(registration._id, {
      rank: 0,
      registrationId: registration._id,
      userId: registration.userId ?? null,
      name: registration.playerName,
      weight: effectiveWeight(profile, grid),
      level:
        profile?.level ?? registration.federalRanking ?? null,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      isJoker: registration.isJoker ?? false,
    });
  }

  const finished = await ctx.db
    .query("matches")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .take(500);

  for (const match of finished) {
    if (match.status !== "finished") continue;
    if (discipline && match.discipline !== discipline) continue;
    if (!match.entryA || !match.entryB) continue;
    const entryA = entryById.get(match.entryA);
    const entryB = entryById.get(match.entryB);
    if (!entryA || !entryB) continue;
    const scoreA = match.scoreA ?? 0;
    const scoreB = match.scoreB ?? 0;

    const sideA = entryA.members
      .map((id) => registrationById.get(id))
      .filter((item): item is Doc<"registrations"> => Boolean(item));
    const sideB = entryB.members
      .map((id) => registrationById.get(id))
      .filter((item): item is Doc<"registrations"> => Boolean(item));

    const beat = (side: Doc<"registrations">[], opponent: IndividualRow[]) => {
      for (const registration of side) {
        const row = rows.get(registration._id);
        if (!row) continue;
        row.played += 1;
        // Le joker complète une équipe mais garde son classement intact.
        if (row.isJoker) continue;
        row.wins += 1;
        row.points +=
          settings.scoringMode === "federal"
            ? opponent.reduce((total, item) => total + item.weight, 0) /
              Math.max(1, opponent.length)
            : settings.pointsWin;
      }
    };

    const lose = (side: Doc<"registrations">[]) => {
      for (const registration of side) {
        const row = rows.get(registration._id);
        if (!row) continue;
        row.played += 1;
        if (row.isJoker) continue;
        row.losses += 1;
        row.points += settings.scoringMode === "federal" ? 0 : settings.pointsLoss;
      }
    };

    const sideARows = sideA
      .map((registration) => rows.get(registration._id))
      .filter((row): row is IndividualRow => Boolean(row));
    const sideBRows = sideB
      .map((registration) => rows.get(registration._id))
      .filter((row): row is IndividualRow => Boolean(row));

    if (scoreA > scoreB) {
      beat(sideA, sideBRows);
      lose(sideB);
    } else if (scoreB > scoreA) {
      beat(sideB, sideARows);
      lose(sideA);
    } else {
      for (const side of [sideA, sideB]) {
        for (const registration of side) {
          const row = rows.get(registration._id);
          if (!row) continue;
          row.played += 1;
          if (row.isJoker) continue;
          row.draws += 1;
          row.points += settings.pointsDraw;
        }
      }
    }
  }

  const list = [...rows.values()].map((row) => ({
    ...row,
    points: Math.round(row.points * 10) / 10,
  }));
  list.sort(
    (a, b) =>
      b.points - a.points ||
      b.wins - a.wins ||
      b.weight - a.weight ||
      a.name.localeCompare(b.name),
  );
  list.forEach((row, index) => {
    row.rank = index + 1;
  });
  return list;
}

/* -------------------------------------------------------------------------- */
/*                                   Queries                                  */
/* -------------------------------------------------------------------------- */

export const list = query({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const matches = await ctx.db
      .query("matches")
      .withIndex("by_tournament_and_order", (q) =>
        q.eq("tournamentId", args.tournamentId),
      )
      .take(500);
    const entries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const nameById = new Map(entries.map((entry) => [entry._id, entry.name]));
    const entryById = new Map(entries.map((entry) => [entry._id, entry]));

    // Côté du filet du spectateur, calculé une fois pour tous les matchs :
    // il décide s'il peut proposer un score ou valider celui de l'adversaire.
    const myRegistrationIds = new Set(
      registrations
        .filter(
          (registration) =>
            registration.userId === viewer._id &&
            registration.status === "confirmed",
        )
        .map((registration) => registration._id),
    );
    const sideFor = (match: Doc<"matches">): "A" | "B" | null => {
      for (const side of ["A", "B"] as const) {
        const entryId = side === "A" ? match.entryA : match.entryB;
        if (!entryId) continue;
        const entry = entryById.get(entryId);
        if (!entry) continue;
        if (entry.members.some((member) => myRegistrationIds.has(member))) {
          return side;
        }
      }
      return null;
    };

    const proposerNames = new Map<Id<"users">, string>();
    for (const match of matches) {
      if (!match.pendingBy || proposerNames.has(match.pendingBy)) continue;
      const proposer = await ctx.db.get(match.pendingBy);
      // Jamais l'e-mail : un nom, ou un libellé neutre.
      proposerNames.set(match.pendingBy, proposer?.name?.trim() || "Un joueur");
    }

    return matches.map((match) => ({
      _id: match._id,
      phase: match.phase,
      poolIndex: match.poolIndex ?? null,
      round: match.round,
      order: match.order,
      label: match.label,
      entryA: match.entryA ?? null,
      entryB: match.entryB ?? null,
      entryAName: match.entryA ? (nameById.get(match.entryA) ?? null) : null,
      entryBName: match.entryB ? (nameById.get(match.entryB) ?? null) : null,
      scoreA: match.scoreA ?? null,
      scoreB: match.scoreB ?? null,
      status: match.status,
      winner: match.winner ?? null,
      nextMatchId: match.nextMatchId ?? null,
      nextSlot: match.nextSlot ?? null,
      refereeId: match.refereeId ?? null,
      scheduledAt: match.scheduledAt ?? null,
      updatedAt: match.updatedAt ?? null,
      court: match.court ?? null,
      startedAt: match.startedAt ?? null,
      discipline: match.discipline ?? null,
      encounterIndex: match.encounterIndex ?? null,
      pendingScoreA: match.pendingScoreA ?? null,
      pendingScoreB: match.pendingScoreB ?? null,
      pendingSide: match.pendingSide ?? null,
      pendingByName: match.pendingBy
        ? (proposerNames.get(match.pendingBy) ?? null)
        : null,
      mySide: sideFor(match),
    }));
  },
});

/**
 * Les matchs du joueur connecté, tous tournois confondus.
 *
 * C'est la vue du licencié : ce qu'il doit jouer, ce qu'il doit saisir et
 * surtout ce qu'il doit valider — un score proposé par l'adversaire attend sa
 * confirmation pour compter.
 */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_user", (q) => q.eq("userId", viewer._id))
      .take(200);
    const confirmed = registrations.filter(
      (registration) => registration.status === "confirmed",
    );

    const rows: {
      _id: Id<"matches">;
      tournamentId: Id<"tournaments">;
      tournamentName: string;
      label: string;
      order: number;
      phase: "pool" | "bracket" | "timed" | "interclub" | "league";
      mySide: "A" | "B";
      myEntryName: string;
      opponentName: string | null;
      scoreA: number | null;
      scoreB: number | null;
      status: "scheduled" | "running" | "finished";
      court: number | null;
      pendingScoreA: number | null;
      pendingScoreB: number | null;
      pendingSide: "A" | "B" | null;
      pendingByName: string | null;
      awaitingMyValidation: boolean;
      scoreEntry: "officials" | "players";
    }[] = [];
    const seen = new Set<Id<"matches">>();
    const proposerNames = new Map<Id<"users">, string>();

    for (const registration of confirmed) {
      const tournament = await ctx.db.get(registration.tournamentId);
      if (!tournament) continue;
      const entries = await ctx.db
        .query("entries")
        .withIndex("by_tournament", (q) =>
          q.eq("tournamentId", tournament._id),
        )
        .take(200);
      const myEntries = entries.filter((entry) =>
        entry.members.includes(registration._id),
      );
      if (myEntries.length === 0) continue;
      const matches = await ctx.db
        .query("matches")
        .withIndex("by_tournament", (q) =>
          q.eq("tournamentId", tournament._id),
        )
        .take(300);

      for (const match of matches) {
        const myEntry =
          myEntries.find((entry) => entry._id === match.entryA) ??
          myEntries.find((entry) => entry._id === match.entryB);
        if (!myEntry) continue;
        if (seen.has(match._id)) continue;
        seen.add(match._id);

        const mySide: "A" | "B" =
          myEntry._id === match.entryA ? "A" : "B";
        const opponentId = mySide === "A" ? match.entryB : match.entryA;
        const opponent = entries.find((entry) => entry._id === opponentId);

        if (match.pendingBy && !proposerNames.has(match.pendingBy)) {
          const proposer = await ctx.db.get(match.pendingBy);
          proposerNames.set(
            match.pendingBy,
            proposer?.name?.trim() || "Un joueur",
          );
        }

        rows.push({
          _id: match._id,
          tournamentId: tournament._id,
          tournamentName: tournament.name,
          label: match.label,
          order: match.order,
          phase: match.phase,
          mySide,
          myEntryName: myEntry.name,
          opponentName: opponent?.name ?? null,
          scoreA: match.scoreA ?? null,
          scoreB: match.scoreB ?? null,
          status: match.status,
          court: match.court ?? null,
          pendingScoreA: match.pendingScoreA ?? null,
          pendingScoreB: match.pendingScoreB ?? null,
          pendingSide: match.pendingSide ?? null,
          pendingByName: match.pendingBy
            ? (proposerNames.get(match.pendingBy) ?? null)
            : null,
          awaitingMyValidation:
            match.pendingSide !== undefined && match.pendingSide !== mySide,
          scoreEntry: scoreEntryOf(tournament.settings),
        });
      }
    }

    // Ce qui attend une réponse d'abord, puis ce qui reste à jouer.
    const weightOf = (row: (typeof rows)[number]) =>
      row.awaitingMyValidation ? 0 : row.status === "finished" ? 2 : 1;
    rows.sort(
      (a, b) =>
        weightOf(a) - weightOf(b) ||
        a.tournamentName.localeCompare(b.tournamentName) ||
        a.order - b.order,
    );

    return rows;
  },
});

/** Pool tables and the overall ranking, both computed from the entered scores. */
export const standings = query({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    await requireViewer(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament) return null;
    const entries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const matches = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);

    const poolIndexes = [
      ...new Set(
        matches
          .filter((match) => match.phase === "pool")
          .map((match) => match.poolIndex ?? 0),
      ),
    ].sort((a, b) => a - b);

    const pools = [];
    for (const poolIndex of poolIndexes) {
      const poolEntries = entries.filter(
        (entry) => entry.poolIndex === poolIndex,
      );
      pools.push({
        poolIndex,
        label: poolLabel(poolIndex),
        rows: await computeStandings(
          ctx,
          poolEntries,
          matches.filter((match) => match.poolIndex === poolIndex),
          tournament.settings,
        ),
      });
    }

    const overallMatches =
      tournament.settings.format === "classic"
        ? matches
        : matches.filter(
            (match) => match.phase === "timed" || match.phase === "interclub",
          );

    const grid = await loadLevelGrid(ctx);

    return {
      pools,
      overall: await computeStandings(
        ctx,
        entries,
        overallMatches,
        tournament.settings,
      ),
      // Ronde continue : le classement se lit joueur par joueur.
      individual:
        tournament.settings.format === "timed"
          ? await computeIndividualStandings(
              ctx,
              args.tournamentId,
              tournament.settings,
              grid,
            )
          : [],
      // Championnat : un classement par tableau, joueur par joueur.
      singles:
        tournament.settings.format === "championship"
          ? await computeIndividualStandings(
              ctx,
              args.tournamentId,
              tournament.settings,
              grid,
              "singles",
            )
          : [],
      doubles:
        tournament.settings.format === "championship"
          ? await computeIndividualStandings(
              ctx,
              args.tournamentId,
              tournament.settings,
              grid,
              "doubles",
            )
          : [],
      // Interéquipes : le classement se lit rencontre par rencontre.
      teams:
        tournament.settings.format === "interclub"
          ? await computeInterclubStandings(ctx, tournament)
          : [],
      grid,
    };
  },
});

/* -------------------------------------------------------------------------- */
/*                             Génération du tableau                          */
/* -------------------------------------------------------------------------- */

export const generate = mutation({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    const settings = tournament.settings;

    if (settings.format === "championship") {
      throw new ConvexError(
        "Un championnat ne se génère pas : les matchs se créent au fil des défis.",
      );
    }

    const existing = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    for (const match of existing) await ctx.db.delete(match._id);

    if (settings.format === "interclub") {
      throw new ConvexError(
        "Les tournois interéquipes s'organisent en rencontres : créez-les depuis l'onglet Rencontres.",
      );
    }

    if (settings.format === "timed") {
      await ctx.db.patch(tournament._id, {
        structureGenerated: true,
        status: "running",
      });
      await recordAudit(ctx, {
        actor: viewer,
        action: AUDIT_ACTIONS.TOURNAMENT_STRUCTURE,
        summary: `a ouvert la ronde continue du tournoi ${tournament.name}`,
        targetType: "tournament",
        targetId: tournament._id,
        targetLabel: tournament.name,
      });
      return { pools: 0, bracketMatches: 0, poolMatches: 0 };
    }

    const allEntries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    if (allEntries.length < 2) {
      throw new ConvexError(
        "Composez au moins deux équipes avant de générer le tableau.",
      );
    }

    let order = 1;
    let poolMatches = 0;

    if (settings.hasPools) {
      const pools = distributePools(allEntries, settings.poolCount);
      if (pools.some((pool) => pool.length < 2)) {
        throw new ConvexError(
          `Chaque poule doit contenir au moins 2 équipes. Réduisez le nombre de poules ou inscrivez plus de joueurs (${allEntries.length} engagés pour ${settings.poolCount} poules).`,
        );
      }
      for (const [poolIndex, pool] of pools.entries()) {
        for (const entry of pool) {
          await ctx.db.patch(entry._id, { poolIndex });
        }
        const rounds = roundRobinRounds(pool.length);
        for (const [roundIndex, pairs] of rounds.entries()) {
          for (const [a, b] of pairs) {
            await ctx.db.insert("matches", {
              tournamentId: args.tournamentId,
              order: order++,
              phase: "pool",
              poolIndex,
              round: roundIndex + 1,
              label: `Poule ${poolLabel(poolIndex)} · J${roundIndex + 1}`,
              entryA: pool[a]._id,
              entryB: pool[b]._id,
              status: "scheduled",
            });
            poolMatches += 1;
          }
        }
      }
    }

    const entrants = settings.hasPools
      ? settings.poolCount * settings.qualifiersPerPool
      : allEntries.length;
    const size = bracketSizeFor(entrants);
    const totalRounds = Math.log2(size);
    const rounds: Id<"matches">[][] = [];

    for (let round = 1; round <= totalRounds; round += 1) {
      const count = size / 2 ** round;
      const roundMatches: Id<"matches">[] = [];
      for (let index = 0; index < count; index += 1) {
        const matchId = await ctx.db.insert("matches", {
          tournamentId: args.tournamentId,
          order: order++,
          phase: "bracket",
          round,
          label: roundLabel(round, totalRounds),
          status: "scheduled",
        });
        roundMatches.push(matchId);
      }
      rounds.push(roundMatches);
    }

    for (let index = 0; index < rounds.length - 1; index += 1) {
      for (const [position, matchId] of rounds[index].entries()) {
        const next = rounds[index + 1][Math.floor(position / 2)];
        await ctx.db.patch(matchId, {
          nextMatchId: next,
          nextSlot: position % 2 === 0 ? "A" : "B",
        });
      }
    }

    if (!settings.hasPools) {
      const ordered = orderEntries(allEntries);
      const seeds = bracketSeeds(size);
      for (const [position, matchId] of rounds[0].entries()) {
        const entryA = ordered[seeds[position * 2] - 1];
        const entryB = ordered[seeds[position * 2 + 1] - 1];
        await ctx.db.patch(matchId, {
          entryA: entryA?._id,
          entryB: entryB?._id,
        });
      }
    }

    await ctx.db.patch(tournament._id, {
      structureGenerated: true,
      status: "running",
    });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.TOURNAMENT_STRUCTURE,
      summary: `a généré le tableau du tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: tournament._id,
      targetLabel: tournament.name,
      details: [
        {
          label: "Poules",
          value: settings.hasPools ? String(settings.poolCount) : "aucune",
        },
        { label: "Matchs de poule", value: String(poolMatches) },
        { label: "Matchs à élimination", value: String(size - 1) },
      ],
    });
    return {
      pools: settings.hasPools ? settings.poolCount : 0,
      poolMatches,
      bracketMatches: size - 1,
    };
  },
});

/**
 * Once every pool match is played, the qualified entries are placed into the
 * first bracket round — that is the link between the pools and the final.
 */
export async function fillBracketFromPools(
  ctx: MutationCtx,
  tournament: Doc<"tournaments">,
): Promise<boolean> {
  const matches = await ctx.db
    .query("matches")
    .withIndex("by_tournament_and_order", (q) =>
      q.eq("tournamentId", tournament._id),
    )
    .take(500);
  const poolMatches = matches.filter((match) => match.phase === "pool");
  if (poolMatches.length === 0) return false;
  if (poolMatches.some((match) => match.status !== "finished")) return false;

  const firstRound = matches
    .filter((match) => match.phase === "bracket" && match.round === 1)
    .sort((a, b) => a.order - b.order);
  if (firstRound.length === 0) return false;
  if (firstRound.some((match) => match.entryA || match.entryB)) return false;

  const entries = await ctx.db
    .query("entries")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
    .take(500);

  const poolIndexes = [
    ...new Set(poolMatches.map((match) => match.poolIndex ?? 0)),
  ].sort((a, b) => a - b);

  const tables = new Map<number, StandingRow[]>();
  for (const poolIndex of poolIndexes) {
    tables.set(
      poolIndex,
      await computeStandings(
        ctx,
        entries.filter((entry) => entry.poolIndex === poolIndex),
        poolMatches.filter((match) => match.poolIndex === poolIndex),
        tournament.settings,
      ),
    );
  }

  const qualifiers: Id<"entries">[] = [];
  for (let rank = 0; rank < tournament.settings.qualifiersPerPool; rank += 1) {
    for (const poolIndex of poolIndexes) {
      const row = tables.get(poolIndex)?.[rank];
      if (row) qualifiers.push(row.entryId);
    }
  }

  const size = firstRound.length * 2;
  const seeds = bracketSeeds(size);
  for (const [position, match] of firstRound.entries()) {
    await ctx.db.patch(match._id, {
      entryA: qualifiers[seeds[position * 2] - 1],
      entryB: qualifiers[seeds[position * 2 + 1] - 1],
    });
  }
  return true;
}

/* -------------------------------------------------------------------------- */
/*                    Ronde continue : paires, jokers, terrains               */
/* -------------------------------------------------------------------------- */

/**
 * Compose et enregistre la ronde suivante d'un tournoi au temps.
 *
 * Une ronde rassemble tous les joueurs confirmés à cet instant : un joueur qui
 * arrive au gymnase entre deux rondes est donc intégré naturellement, sans
 * action particulière. Les paires suivent le paramétrage du tournoi : fixes
 * pour tout le créneau, ou recomposées à chaque ronde selon le mode
 * d'équilibrage choisi. Quand le nombre de joueurs est impair, le joueur restant
 * devient joker : il complète une paire, joue normalement, mais ses points ne
 * sont pas comptés.
 */
export const generateRound = mutation({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const { viewer } = await requireTournamentManager(ctx, args.tournamentId);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament) throw new ConvexError("Tournoi introuvable.");
    const settings = tournament.settings;
    if (settings.format !== "timed") {
      throw new ConvexError(
        "La ronde continue est réservée aux tournois au temps.",
      );
    }

    const grid = await loadLevelGrid(ctx);
    const registrations = await confirmedRegistrations(ctx, args.tournamentId);
    if (registrations.length < 2) {
      throw new ConvexError(
        "Il faut au moins deux joueurs confirmés pour lancer une ronde.",
      );
    }
    const profiles = await loadProfiles(ctx, registrations);

    const allMatches = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const timedMatches = allMatches.filter((match) => match.phase === "timed");
    // Un match de la ronde précédente encore à jouer bloque la suite : on ne
    // compose pas la ronde suivante avant que la précédente soit terminée.
    const previous = timedMatches.filter(
      (match) => match.round === Math.max(...timedMatches.map((m) => m.round)),
    );
    if (previous.some((match) => match.status !== "finished")) {
      throw new ConvexError(
        "Terminez les matchs en cours avant de composer la ronde suivante.",
      );
    }
    const roundIndex =
      timedMatches.reduce((max, match) => Math.max(max, match.round), 0) + 1;

    const teamSize =
      settings.discipline === "singles" ? 1 : Math.max(2, settings.teamSize);
    const allEntries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);

    type RoundPair = {
      entryId: Id<"entries">;
      memberIds: Id<"registrations">[];
      name: string;
      /** Somme des poids des joueurs : sert à placer le joker au mieux. */
      weight: number;
    };
    const pairs: RoundPair[] = [];
    // Joueurs sans partenaire dans cette ronde (nombre impair, mixte).
    let leftovers: Doc<"registrations">[] = [];
    const registrationById = new Map(
      registrations.map((registration) => [registration._id, registration]),
    );
    const weightOfMembers = (memberIds: Id<"registrations">[]) =>
      memberIds.reduce(
        (total, id) =>
          total + weightOfRegistration(registrationById.get(id), profiles, grid),
        0,
      );

    const reusable = allEntries.filter(
      (entry) => entry.roundIndex === undefined,
    );
    if (pairsRotationOf(settings) === "fixed" && reusable.length >= 2) {
      // Paires fixes : on reprend les équipes déjà composées.
      for (const entry of reusable) {
        pairs.push({
          entryId: entry._id,
          memberIds: [...entry.members],
          name: entry.name,
          weight: weightOfMembers(entry.members),
        });
      }
    } else {
      const players = registrations.map((registration) => {
        const profile = registration.userId
          ? profiles.get(registration.userId)
          : undefined;
        return {
          item: registration,
          weight: effectiveWeight(profile, grid),
          gender: profile?.gender ?? null,
        };
      });
      const { groups, leftovers: unpaired } = buildPairs(players, {
        mode: pairingModeOf(settings),
        teamSize,
        genderAware: settings.discipline === "mixed_doubles",
      });
      leftovers = unpaired;

      for (const group of groups) {
        const name = group
          .map((registration) => registration.playerName)
          .join(" / ");
        const entryId = await ctx.db.insert("entries", {
          tournamentId: args.tournamentId,
          name,
          members: group.map((registration) => registration._id),
          roundIndex,
        });
        pairs.push({
          entryId,
          memberIds: group.map((registration) => registration._id),
          name,
          weight: group.reduce(
            (total, registration) =>
              total + effectiveWeight(
                registration.userId ? profiles.get(registration.userId) : undefined,
                grid,
              ),
            0,
          ),
        });
      }
    }

    /**
     * Nombre impair de joueurs : le joueur en trop devient joker.
     *
     * En double, il complète la paire la plus légère — de sorte qu'aucune paire
     * ne devienne hors de portée — et ne marque aucun point. En double mixte, un
     * joueur sans partenaire du sexe opposé attend la ronde suivante : mieux vaut
     * ne pas jouer que fausser la ronde. En simple, il est simplement exempt.
     */
    const waiting: string[] = [];
    for (const leftover of leftovers) {
      if (teamSize < 2 || settings.discipline === "mixed_doubles") {
        waiting.push(leftover.playerName);
        continue;
      }
      const target = [...pairs].sort((a, b) => a.weight - b.weight)[0];
      if (!target) {
        waiting.push(leftover.playerName);
        continue;
      }
      target.memberIds.push(leftover._id);
      target.weight += effectiveWeight(
        leftover.userId ? profiles.get(leftover.userId) : undefined,
        grid,
      );
      target.name = `${target.name} + ${leftover.playerName} (joker)`;
      await ctx.db.patch(leftover._id, { isJoker: true });
      await ctx.db.patch(target.entryId, {
        members: target.memberIds,
        name: target.name,
        isJoker: true,
      });
    }

    if (pairs.length < 2) {
      throw new ConvexError(
        "Il n'y a pas assez de joueurs pour composer des matchs dans cette ronde.",
      );
    }

    // Les matchs de la ronde sont tirés au sort de façon reproductible.
    const draw = seededShuffle(
      pairs,
      hashSeed(`${args.tournamentId}:ronde:${roundIndex}:${pairs.length}`),
    );
    let order = allMatches.reduce((max, match) => Math.max(max, match.order), 0);
    let created = 0;

    for (let index = 0; index < draw.length; index += 2) {
      const teamA = draw[index];
      const teamB = draw[index + 1];
      order += 1;
      if (!teamB) {
        // Nombre impair de paires : la dernière est exempte de cette ronde.
        await ctx.db.insert("matches", {
          tournamentId: args.tournamentId,
          order,
          phase: "timed",
          round: roundIndex,
          label: `Ronde ${roundIndex} · exempt`,
          entryA: teamA.entryId,
          scoreA: 0,
          scoreB: 0,
          status: "finished",
          winner: teamA.entryId,
          updatedAt: Date.now(),
        });
        continue;
      }
      await ctx.db.insert("matches", {
        tournamentId: args.tournamentId,
        order,
        phase: "timed",
        round: roundIndex,
        label: `Ronde ${roundIndex}`,
        entryA: teamA.entryId,
        entryB: teamB.entryId,
        status: "scheduled",
      });
      created += 1;
    }

    await ctx.db.patch(tournament._id, {
      structureGenerated: true,
      status: "running",
    });
    const jokers = pairs.filter((pair) => pair.name.includes("(joker)")).length;
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.ROUND_GENERATE,
      summary: `a composé la ronde ${roundIndex} du tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: tournament._id,
      targetLabel: tournament.name,
      details: [
        { label: "Paires", value: String(pairs.length) },
        { label: "Matchs", value: String(created) },
        ...(jokers > 0
          ? [{ label: "Jokers", value: String(jokers) }]
          : []),
        ...(waiting.length > 0
          ? [{ label: "En attente", value: String(waiting.length) }]
          : []),
      ],
    });
    return {
      round: roundIndex,
      pairs: pairs.length,
      matches: created,
      waiting,
      jokers,
    };
  },
});

/**
 * Lance les matchs suivants sur les terrains libres.
 *
 * Priorité absolue : les matchs du round le plus ancien d'abord, pour qu'aucun
 * match en retard ne soit doublé par la ronde suivante. Les terrains sont
 * attribués dans l'ordre 1, 2, 3… et les matchs qui n'ont pas trouvé de terrain
 * restent en file d'attente.
 */
export const launchNext = mutation({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament) throw new ConvexError("Tournoi introuvable.");
    const courtCount = Math.max(1, tournament.settings.courtCount ?? 1);

    const matches = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);

    const taken = new Set<number>();
    for (const match of matches) {
      if (match.status !== "running") continue;
      if (
        typeof match.court === "number" &&
        match.court >= 1 &&
        match.court <= courtCount
      ) {
        taken.add(match.court);
      }
    }

    const scheduled = matches.filter(
      (match) =>
        match.status === "scheduled" && match.entryA && match.entryB,
    );
    const freeCourts: number[] = [];
    for (let court = 1; court <= courtCount; court += 1) {
      if (!taken.has(court)) freeCourts.push(court);
    }

    let launched = 0;
    for (const match of launchOrder(scheduled)) {
      const court = freeCourts.shift();
      if (court === undefined) break;
      await ctx.db.patch(match._id, {
        court,
        status: "running",
        startedAt: Date.now(),
      });
      launched += 1;
    }

    return { launched, waiting: Math.max(0, scheduled.length - launched) };
  },
});

/** Libère un terrain : le match retourne dans la file d'attente. */
export const requeueMatch = mutation({
  args: { matchId: v.id("matches") },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    const match = await ctx.db.get(args.matchId);
    if (!match) return;
    await ctx.db.patch(match._id, {
      status: "scheduled",
      court: undefined,
      startedAt: undefined,
    });
  },
});

/* -------------------------------------------------------------------------- */
/*                             Saisie des résultats                           */
/* -------------------------------------------------------------------------- */

/**
 * Enregistre un résultat définitif : avancement du vainqueur dans l'arbre,
 * remplissage du tableau depuis les poules, effacement d'une éventuelle
 * demande de validation restée en attente. Utilisé aussi bien par un officiel
 * que par la confirmation d'un score proposé par les joueurs.
 */
async function applyResult(
  ctx: MutationCtx,
  match: Doc<"matches">,
  scoreA: number,
  scoreB: number,
  enteredBy: Id<"users">,
): Promise<{ winner: Id<"entries"> | null }> {
  const winner =
    scoreA > scoreB ? match.entryA : scoreB > scoreA ? match.entryB : undefined;

  if (match.nextMatchId && match.winner !== winner) {
    const next = await ctx.db.get(match.nextMatchId);
    if (next && next.status === "finished") {
      throw new ConvexError(
        "Le tour suivant a déjà un résultat : corrigez-le avant de modifier celui-ci.",
      );
    }
  }

  await ctx.db.patch(match._id, {
    scoreA,
    scoreB,
    status: "finished",
    winner: winner ?? undefined,
    resultEnteredBy: enteredBy,
    pendingScoreA: undefined,
    pendingScoreB: undefined,
    pendingSide: undefined,
    pendingBy: undefined,
    pendingAt: undefined,
    updatedAt: Date.now(),
  });

  // Championnat : une fois le match validé, les deux équipes éphémères sont
  // dissoutes. Les joueurs en formeront d'autres pour le match suivant.
  if (match.phase === "league") {
    for (const entryId of [match.entryA, match.entryB]) {
      if (!entryId) continue;
      const entry = await ctx.db.get(entryId);
      if (entry && entry.leagueStatus !== undefined) {
        await ctx.db.patch(entry._id, { leagueStatus: "closed" });
      }
    }
  }

  if (match.nextMatchId && winner) {
    const next = await ctx.db.get(match.nextMatchId);
    if (next) {
      await ctx.db.patch(
        next._id,
        match.nextSlot === "B" ? { entryB: winner } : { entryA: winner },
      );
    }
  }

  const tournament = await ctx.db.get(match.tournamentId);
  if (tournament) {
    if (match.phase === "pool") {
      await fillBracketFromPools(ctx, tournament);
    }
    const all = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) =>
        q.eq("tournamentId", match.tournamentId),
      )
      .take(500);
    const final = all.find(
      (item) => item.phase === "bracket" && !item.nextMatchId,
    );
    // A timed tournament stays open: players keep arriving during the day.
    if (
      tournament.settings.format === "classic" &&
      final &&
      final.status === "finished"
    ) {
      await ctx.db.patch(tournament._id, { status: "finished" });
    }
  }
  return { winner: winner ?? null };
}

/**
 * Saisie d'un score, par un officiel ou par un joueur du match.
 *
 * Un arbitre ou un administrateur enregistre directement le résultat. Si le
 * tournoi ouvre la saisie aux joueurs, un joueur propose son score : il reste
 * en attente tant que l'équipe adverse ne l'a pas confirmé. Quand les deux
 * côtés annoncent le même score, l'accord est immédiat et le résultat validé.
 */
export const submitResult = mutation({
  args: {
    matchId: v.id("matches"),
    scoreA: v.number(),
    scoreB: v.number(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const match = await ctx.db.get(args.matchId);
    if (!match) throw new ConvexError("Match introuvable.");
    if (args.scoreA < 0 || args.scoreB < 0) {
      throw new ConvexError("Les scores ne peuvent pas être négatifs.");
    }
    if (match.nextMatchId && args.scoreA === args.scoreB) {
      throw new ConvexError(
        "Un match à élimination directe doit avoir un vainqueur.",
      );
    }

    /* ---------------------- Officiels : saisie directe ---------------------- */
    if (isStaff(viewer)) {
      await assertStaffScope(ctx, viewer, match);
      const role = roleOfUser(viewer);
      if (
        role === ROLES.REFEREE &&
        match.refereeId &&
        match.refereeId !== viewer._id
      ) {
        throw new ConvexError(
          "Ce match est arbitré par quelqu'un d'autre. Demandez à l'organisateur de vous l'assigner.",
        );
      }
      const result = await applyResult(
        ctx,
        match,
        args.scoreA,
        args.scoreB,
        viewer._id,
      );
      return { status: "confirmed" as const, winner: result.winner };
    }

    /* ------------------- Joueurs : proposition à confirmer ------------------ */
    const tournament = await ctx.db.get(match.tournamentId);
    if (!tournament) throw new ConvexError("Tournoi introuvable.");
    // Un championnat se joue toujours à la saisie par les joueurs : le score
    // d'un match de championnat reste validé par l'équipe adverse, même si le
    // tournoi a par ailleurs été réglé « saisie par les officiels ».
    if (
      match.phase !== "league" &&
      scoreEntryOf(tournament.settings) !== "players"
    ) {
      throw new ConvexError(
        "La saisie des scores est réservée aux arbitres et aux administrateurs de ce tournoi.",
      );
    }
    const side = await sideOfViewer(ctx, match, viewer._id);
    if (!side) {
      throw new ConvexError(
        "Seuls les joueurs de ce match peuvent en saisir le score.",
      );
    }
    if (match.status === "finished") {
      throw new ConvexError(
        "Ce score a déjà été validé : demandez à l'organisateur de le corriger.",
      );
    }

    const sameScoreAsPending =
      match.pendingScoreA === args.scoreA &&
      match.pendingScoreB === args.scoreB;
    if (
      sameScoreAsPending &&
      match.pendingSide &&
      match.pendingSide !== side
    ) {
      // Les deux côtés annoncent le même score : accord parfait, on valide.
      const result = await applyResult(
        ctx,
        match,
        args.scoreA,
        args.scoreB,
        viewer._id,
      );
      return { status: "confirmed" as const, winner: result.winner };
    }

    // Un score déjà proposé par le même camp n'est pas re-notifié : l'adversaire
    // a forcément vu passer la première alerte, et corriger une coquille ne doit
    // pas sonner une seconde fois sur son téléphone.
    const alreadyProposed =
      match.pendingScoreA === args.scoreA &&
      match.pendingScoreB === args.scoreB &&
      match.pendingSide === side;

    await ctx.db.patch(match._id, {
      pendingScoreA: args.scoreA,
      pendingScoreB: args.scoreB,
      pendingSide: side,
      pendingBy: viewer._id,
      pendingAt: Date.now(),
      updatedAt: Date.now(),
    });

    if (!alreadyProposed) {
      await ctx.scheduler.runAfter(0, internal.push.notifyOpposingSide, {
        matchId: match._id,
        actorId: viewer._id,
        title: "Un score attend votre validation",
        body: `${viewer.name?.trim() || "Votre adversaire"} a saisi ${args.scoreA} – ${args.scoreB} (${match.label}). Confirmez-le dans « Mes matchs » pour qu'il compte.`,
      });
    }
    return { status: "pending" as const, winner: null };
  },
});

/**
 * Confirmation d'un score proposé par un joueur. Elle vient de l'autre côté du
 * filet, ou d'un officiel qui tranche à sa place (l'organisateur reste maître
 * du tournoi, y compris quand un adversaire ne répond pas).
 */
export const confirmResult = mutation({
  args: { matchId: v.id("matches") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const match = await ctx.db.get(args.matchId);
    if (!match) throw new ConvexError("Match introuvable.");
    if (
      match.pendingScoreA === undefined ||
      match.pendingScoreB === undefined
    ) {
      throw new ConvexError("Aucun score n'attend de validation sur ce match.");
    }
    if (isStaff(viewer)) {
      await assertStaffScope(ctx, viewer, match);
    } else {
      const side = await sideOfViewer(ctx, match, viewer._id);
      if (!side) {
        throw new ConvexError(
          "Seuls les joueurs de ce match peuvent valider son score.",
        );
      }
      if (side === match.pendingSide) {
        throw new ConvexError(
          "Le score doit être confirmé par l'équipe adverse.",
        );
      }
    }
    return await applyResult(
      ctx,
      match,
      match.pendingScoreA,
      match.pendingScoreB,
      viewer._id,
    );
  },
});

/** Refus d'un score proposé : la proposition est retirée, le match reste à jouer. */
export const rejectResult = mutation({
  args: { matchId: v.id("matches") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const match = await ctx.db.get(args.matchId);
    if (!match) return;
    if (isStaff(viewer)) {
      await assertStaffScope(ctx, viewer, match);
    } else {
      const side = await sideOfViewer(ctx, match, viewer._id);
      if (!side) {
        throw new ConvexError(
          "Seuls les joueurs de ce match peuvent refuser ce score.",
        );
      }
      if (side === match.pendingSide) {
        throw new ConvexError(
          "Le score doit être confirmé ou refusé par l'équipe adverse.",
        );
      }
    }
    await ctx.db.patch(match._id, {
      pendingScoreA: undefined,
      pendingScoreB: undefined,
      pendingSide: undefined,
      pendingBy: undefined,
      pendingAt: undefined,
      updatedAt: Date.now(),
    });
    return { rejected: true as const };
  },
});

export const clearResult = mutation({
  args: { matchId: v.id("matches") },
  handler: async (ctx, args) => {
    const match = await ctx.db.get(args.matchId);
    if (!match) return;
    const { viewer } = await requireTournamentManager(ctx, match.tournamentId);
    if (match.nextMatchId) {
      const next = await ctx.db.get(match.nextMatchId);
      if (next && next.status === "finished") {
        throw new ConvexError(
          "Le tour suivant a déjà un résultat : corrigez-le d'abord.",
        );
      }
      if (next) {
        await ctx.db.patch(
          next._id,
          match.nextSlot === "B" ? { entryB: undefined } : { entryA: undefined },
        );
      }
    }
    await ctx.db.patch(match._id, {
      scoreA: undefined,
      scoreB: undefined,
      winner: undefined,
      status: "scheduled",
      court: undefined,
      startedAt: undefined,
      pendingScoreA: undefined,
      pendingScoreB: undefined,
      pendingSide: undefined,
      pendingBy: undefined,
      pendingAt: undefined,
      updatedAt: Date.now(),
    });
    const tournament = await ctx.db.get(match.tournamentId);
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.MATCH_RESULT,
      summary: `a effacé le résultat du match ${match.label}`,
      targetType: "match",
      targetId: match._id,
      targetLabel: `${tournament?.name ?? "Tournoi"} · ${match.label}`,
      details: [
        {
          label: "Score effacé",
          value: `${match.scoreA ?? "?"} – ${match.scoreB ?? "?"}`,
        },
      ],
    });
  },
});

export const assignReferee = mutation({
  args: { matchId: v.id("matches"), refereeId: v.union(v.id("users"), v.null()) },
  handler: async (ctx, args) => {
    const match = await ctx.db.get(args.matchId);
    if (!match) throw new ConvexError("Match introuvable.");
    const { viewer } = await requireTournamentManager(ctx, match.tournamentId);
    const referee = args.refereeId ? await ctx.db.get(args.refereeId) : null;
    await ctx.db.patch(args.matchId, {
      refereeId: args.refereeId ?? undefined,
    });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.MATCH_REFEREE,
      summary: referee
        ? `a confié le match ${match?.label ?? ""} à ${referee.name?.trim() || "un arbitre"}`
        : `a retiré l'arbitre du match ${match?.label ?? ""}`,
      targetType: "match",
      targetId: args.matchId,
      targetLabel: match?.label ?? undefined,
    });
  },
});

/** Ad-hoc match for a timed tournament: teams are taken from the arrivals. */
export const createTimedMatch = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    entryA: v.id("entries"),
    entryB: v.id("entries"),
  },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament) throw new ConvexError("Tournoi introuvable.");
    if (tournament.settings.format !== "timed") {
      throw new ConvexError(
        "Ce tournoi n'est pas un tournoi au temps : générez son tableau.",
      );
    }
    if (args.entryA === args.entryB) {
      throw new ConvexError("Choisissez deux équipes différentes.");
    }
    const existing = await ctx.db
      .query("matches")
      .withIndex("by_tournament_and_order", (q) =>
        q.eq("tournamentId", args.tournamentId),
      )
      .take(500);
    const order = existing.reduce((max, match) => Math.max(max, match.order), 0) + 1;
    const round = existing.filter((match) => match.phase === "timed").length + 1;

    return await ctx.db.insert("matches", {
      tournamentId: args.tournamentId,
      order,
      phase: "timed",
      round,
      label: `Match ${round}`,
      entryA: args.entryA,
      entryB: args.entryB,
      status: "scheduled",
      refereeId: staff._id,
    });
  },
});

export const deleteMatch = mutation({
  args: { matchId: v.id("matches") },
  handler: async (ctx, args) => {
    const match = await ctx.db.get(args.matchId);
    if (!match) return;
    const { viewer } = await requireTournamentManager(ctx, match.tournamentId);
    if (match.phase === "pool" || match.phase === "bracket") {
      throw new ConvexError(
        "Réinitialisez le tableau pour supprimer les matchs de poule ou du tableau final.",
      );
    }
    await ctx.db.delete(args.matchId);
    const tournament = await ctx.db.get(match.tournamentId);
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.MATCH_DELETE,
      summary: `a supprimé le match ${match.label}`,
      targetType: "match",
      targetId: args.matchId,
      targetLabel: `${tournament?.name ?? "Tournoi"} · ${match.label}`,
    });
  },
});

export const resetStructure = mutation({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    const matches = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    for (const match of matches) await ctx.db.delete(match._id);

    const entries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    for (const entry of entries) {
      await ctx.db.patch(entry._id, { poolIndex: undefined });
    }
    await ctx.db.patch(args.tournamentId, { structureGenerated: false });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.TOURNAMENT_RESET,
      summary: `a réinitialisé le tableau du tournoi ${tournament?.name ?? ""}`,
      targetType: "tournament",
      targetId: args.tournamentId,
      targetLabel: tournament?.name ?? undefined,
      details: [{ label: "Matchs supprimés", value: String(matches.length) }],
    });
  },
});
