import { ConvexError } from "convex/values";
import {
  DEFAULT_FEDERAL_GRID,
  buildPairs,
  effectiveWeight,
  type LevelGridRow,
} from "../lib/badminton";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internalMutation, mutation, query } from "./_generated/server";
import { loadLevelGrid } from "./grid";
import {
  bracketSeeds,
  bracketSizeFor,
  distributePools,
  fillBracketFromPools,
  orderEntries,
  poolLabel,
  roundLabel,
  roundRobinRounds,
} from "./matches";
import { requireAdmin, requireViewer } from "./permissions";
import { ROLES } from "./schema";

/**
 * Jeu de données de démonstration.
 *
 * Tout ce que crée ce module est marqué `demo: true` : trois gymnases, un
 * effectif de club complet, puis six tournois. Cinq couvrent chaque format de
 * l'application (poules + tableau, élimination directe, double mixte terminé,
 * ronde continue avec joker, rencontres interéquipes) avec des matchs déjà
 * joués, pour que les tableaux, l'arbre et les classements s'affichent tout de
 * suite ; le sixième est resté ouvert aux inscriptions, sans équipes ni tableau,
 * pour tester une inscription de bout en bout. Un clic suffit pour l'installer
 * ou le retirer.
 *
 * Les joueurs créés ici n'ont pas de compte de connexion : ils représentent des
 * licenciés du club, pas des utilisateurs de l'application.
 */

const DAY = 86_400_000;

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

/** Le jour J à 9 h, il y a `daysAgo` jours : des dates plausibles. */
function startOfDay(daysAgo: number, hour = 9): number {
  const date = new Date(Date.now() - daysAgo * DAY);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

/* -------------------------------------------------------------------------- */
/*                              Effectif du club                              */
/* -------------------------------------------------------------------------- */

type DemoPlayer = {
  name: string;
  /** Surnom du club, pour montrer la recherche par alias. */
  alias?: string;
  gender: "female" | "male";
  licence: "licensed" | "non_licensed" | "leisure";
  /** Classement fédéral, présent uniquement chez les licenciés. */
  level?: string;
  /** Points CPPH officiels, conservés à titre indicatif. */
  cpph?: number;
  /** Niveau estimé sur 10 : le poids des joueurs sans classement. */
  estimate?: number;
  /** Arbitre du club : il peut saisir les scores des matchs qui lui sont confiés. */
  referee?: boolean;
};

/** 24 licenciés, du niveau régional au pratiquant loisir. */
const PLAYERS: DemoPlayer[] = [
  { name: "Camille Fontaine", gender: "female", licence: "licensed", level: "R4", cpph: 1_240 },
  { name: "Antoine Mercier", gender: "male", licence: "licensed", level: "R5", cpph: 1_010 },
  { name: "Julie Lefèvre", gender: "female", licence: "licensed", level: "R6", cpph: 780 },
  { name: "Mehdi Bouzid", alias: "Méhdi", gender: "male", licence: "licensed", level: "R5", cpph: 985 },
  { name: "Sandra Lemoine", gender: "female", licence: "licensed", level: "D8", cpph: 520 },
  { name: "Thomas Girard", gender: "male", licence: "licensed", level: "D7", cpph: 610, referee: true },
  { name: "Naïma Cherif", gender: "female", licence: "licensed", level: "D9", cpph: 430 },
  { name: "Hugo Marchand", gender: "male", licence: "licensed", level: "R6", cpph: 800 },
  { name: "Élise Barbier", gender: "female", licence: "licensed", level: "D7", cpph: 640 },
  { name: "Karim Belhadj", gender: "male", licence: "licensed", level: "D8", cpph: 545 },
  { name: "Manon Rousseau", gender: "female", licence: "licensed", level: "P10", cpph: 320 },
  { name: "Julien Petit", gender: "male", licence: "licensed", level: "P10", cpph: 305 },
  { name: "Chloé Guérin", gender: "female", licence: "licensed", level: "P11", cpph: 210 },
  { name: "Pierre Lambert", gender: "male", licence: "licensed", level: "D9", cpph: 445 },
  { name: "Awa Diallo", gender: "female", licence: "non_licensed", estimate: 6 },
  { name: "Lucas Renard", gender: "male", licence: "non_licensed", estimate: 5 },
  { name: "Inès Moreau", gender: "female", licence: "leisure", estimate: 4 },
  { name: "Nicolas Perrin", gender: "male", licence: "leisure", estimate: 7 },
  { name: "Fatou Ndiaye", gender: "female", licence: "non_licensed", estimate: 3 },
  { name: "Émile Charpentier", gender: "male", licence: "non_licensed", estimate: 4 },
  { name: "Sarah Bonnet", gender: "female", licence: "licensed", level: "R5", cpph: 905, referee: true },
  { name: "Yann Roussel", gender: "male", licence: "licensed", level: "P12", cpph: 150 },
  { name: "Léa Dupont", gender: "female", licence: "leisure", estimate: 5 },
  { name: "Olivier Tessier", gender: "male", licence: "licensed", level: "D8", cpph: 560 },
];

const VENUES = [
  {
    name: "Gymnase Pierre de Coubertin",
    address: "12 rue des Sports",
    city: "Châtenay-Malabry",
    postalCode: "92290",
    phone: "01 46 12 34 56",
    email: "coubertin@cbab.fr",
    notes: "6 terrains, vestiaires au rez-de-chaussée, accès par le parking nord.",
  },
  {
    name: "Salle Jean Mermoz",
    address: "48 avenue du Stade",
    city: "Sceaux",
    postalCode: "92330",
    phone: "01 46 55 78 90",
    email: "mermoz@cbab.fr",
    notes: "4 terrains en parquet, tableau d'affichage à l'entrée.",
  },
  {
    name: "Complexe des Coteaux",
    address: "3 allée des Tilleuls",
    city: "Bourg-la-Reine",
    postalCode: "92340",
    phone: "01 45 02 11 08",
    email: "coteaux@cbab.fr",
    notes: "Terrain central avec gradins, 5 terrains au total.",
  },
];

/* -------------------------------------------------------------------------- */
/*                                  Outils                                    */
/* -------------------------------------------------------------------------- */

/** Le poids de jeu d'un joueur de démonstration, grille du club comprise. */
function weightOf(player: DemoPlayer, grid: LevelGridRow[]): number {
  return effectiveWeight(
    {
      licence: player.licence,
      level: player.level ?? null,
      weightEstimate: player.estimate ?? null,
    },
    grid,
  );
}

/** Paramétrage complet d'un tournoi : on ne surcharge que ce qui compte. */
function settings(
  overrides: Partial<Doc<"tournaments">["settings"]> &
    Pick<Doc<"tournaments">["settings"], "format" | "discipline">,
): Doc<"tournaments">["settings"] {
  const isTimed = overrides.format === "timed";
  // `format` et `discipline` sont toujours fournis par les surcharges.
  const base: Omit<
    Doc<"tournaments">["settings"],
    "format" | "discipline"
  > = {
    hasPools: false,
    poolCount: 2,
    qualifiersPerPool: 2,
    teamFormation: "auto",
    pairingMode: "balanced",
    pairsRotation: isTimed ? "rotating" : "fixed",
    roundCount: 6,
    teamSize: 2,
    seedingEnabled: true,
    seedCount: 2,
    scoringMode: "points",
    pointsWin: 2,
    pointsDraw: 1,
    pointsLoss: -1,
    federalGrid: DEFAULT_FEDERAL_GRID,
    setsToWin: 2,
    pointsPerSet: 21,
    allowJokers: isTimed,
    scoreEntry: "officials",
    leagueDisciplines: ["singles", "doubles"],
    registrationApproval: false,
    courtCount: isTimed ? 3 : 2,
    matchDurationMinutes: 20,
    interclubDisciplines: ["SH", "SD", "DH", "DD", "MX"],
    interclubWin: 3,
    interclubDraw: 2,
    interclubLoss: 1,
  };
  return { ...base, ...overrides, scoreEntry: overrides.scoreEntry ?? base.scoreEntry };
}

/**
 * Scores de démonstration : quelques profils de match, repris dans l'ordre.
 * `favouriteWins` place le favori devant, quel que soit le profil tiré.
 */
const SCORE_PATTERNS: Array<[number, number]> = [
  [21, 14],
  [21, 18],
  [21, 9],
  [19, 21],
  [21, 16],
  [13, 21],
  [21, 12],
];

function demoScore(seed: number, favouriteWins = true): [number, number] {
  const [a, b] = SCORE_PATTERNS[seed % SCORE_PATTERNS.length];
  return (a > b) === favouriteWins ? [a, b] : [b, a];
}

type Registered = {
  /** Position du joueur dans l'effectif de démonstration. */
  index: number;
  id: Id<"registrations">;
  seedRank: number | null;
};

type WeightedEntries = Map<Id<"entries">, number>;

/** Un joueur inscrit au tournoi, avec sa tête de série éventuelle. */
async function addRegistrations(
  ctx: MutationCtx,
  tournamentId: Id<"tournaments">,
  playerIds: Id<"users">[],
  indexes: number[],
  grid: LevelGridRow[],
  {
    seedCount = 0,
    waitlist = [],
    pending = [],
  }: { seedCount?: number; waitlist?: number[]; pending?: number[] } = {},
): Promise<Registered[]> {
  const seeded = [...indexes]
    .filter((index) => !waitlist.includes(index) && !pending.includes(index))
    .sort((a, b) => weightOf(PLAYERS[b], grid) - weightOf(PLAYERS[a], grid))
    .slice(0, seedCount);

  const registered: Registered[] = [];
  for (const index of indexes) {
    const seedRank = seeded.indexOf(index);
    const id = await ctx.db.insert("registrations", {
      tournamentId,
      userId: playerIds[index],
      playerName: PLAYERS[index].name,
      status: waitlist.includes(index)
        ? "waitlist"
        : pending.includes(index)
          ? "pending"
          : "confirmed",
      isSeed: seedRank >= 0,
      seedRank: seedRank >= 0 ? seedRank + 1 : undefined,
      federalRanking: PLAYERS[index].level,
    });
    registered.push({
      index,
      id,
      seedRank: seedRank >= 0 ? seedRank + 1 : null,
    });
  }
  return registered;
}

/** Compose les paires ou les équipes à partir des joueurs inscrits. */
function buildGroups(
  indexes: number[],
  grid: LevelGridRow[],
  options: { mode?: "balanced" | "homogeneous"; genderAware?: boolean } = {},
) {
  return buildPairs(
    indexes.map((index) => ({
      item: index,
      weight: weightOf(PLAYERS[index], grid),
      gender: PLAYERS[index].gender,
    })),
    { mode: options.mode ?? "balanced", teamSize: 2, genderAware: options.genderAware },
  );
}

/** Nom d'une équipe : « Julie Lefèvre / Mehdi Bouzid ». */
function teamName(indexes: number[]): string {
  return indexes.map((index) => PLAYERS[index].name).join(" / ");
}

/** Enregistre une équipe engagée et retient son poids de jeu. */
async function insertEntry(
  ctx: MutationCtx,
  tournamentId: Id<"tournaments">,
  weights: WeightedEntries,
  memberIndexes: number[],
  registered: Map<number, Registered>,
  grid: LevelGridRow[],
  extra: {
    name?: string;
    seedRank?: number | null;
    poolIndex?: number;
    isJoker?: boolean;
    roundIndex?: number;
  } = {},
): Promise<Id<"entries">> {
  const members = memberIndexes
    .map((index) => registered.get(index)?.id)
    .filter((id): id is Id<"registrations"> => Boolean(id));
  const seedRank =
    extra.seedRank ??
    memberIndexes.reduce<number | null>((best, index) => {
      const rank = registered.get(index)?.seedRank ?? null;
      if (rank === null) return best;
      return best === null ? rank : Math.min(best, rank);
    }, null);
  const entryId = await ctx.db.insert("entries", {
    tournamentId,
    name: extra.name ?? teamName(memberIndexes),
    members,
    seedRank: seedRank ?? undefined,
    poolIndex: extra.poolIndex,
    isJoker: extra.isJoker ?? false,
    roundIndex: extra.roundIndex,
  });
  weights.set(
    entryId,
    memberIndexes.reduce((total, index) => total + weightOf(PLAYERS[index], grid), 0),
  );
  return entryId;
}

/**
 * Saisit un score comme le ferait un arbitre : le vainqueur monte au tour
 * suivant quand le match appartient à un tableau à élimination directe.
 */
async function recordScore(
  ctx: MutationCtx,
  matchId: Id<"matches">,
  scoreA: number,
  scoreB: number,
  extra: { refereeId?: Id<"users">; court?: number; startedAt?: number } = {},
): Promise<void> {
  const match = await ctx.db.get(matchId);
  if (!match) return;
  const winner =
    scoreA > scoreB ? match.entryA : scoreB > scoreA ? match.entryB : undefined;
  await ctx.db.patch(matchId, {
    scoreA,
    scoreB,
    status: "finished",
    winner,
    refereeId: extra.refereeId,
    court: extra.court,
    startedAt: extra.startedAt,
    updatedAt: Date.now(),
  });
  if (match.nextMatchId && winner) {
    const next = await ctx.db.get(match.nextMatchId);
    if (next) {
      await ctx.db.patch(
        next._id,
        match.nextSlot === "B" ? { entryB: winner } : { entryA: winner },
      );
    }
  }
}

/** Joue un match : le favori s'impose, sauf quand on demande une surprise. */
async function playMatch(
  ctx: MutationCtx,
  matchId: Id<"matches">,
  weights: WeightedEntries,
  seed: number,
  options: { refereeId?: Id<"users">; court?: number; startedAt?: number } = {},
): Promise<void> {
  const match = await ctx.db.get(matchId);
  if (!match?.entryA || !match.entryB) return;
  const favouriteWins =
    (weights.get(match.entryA) ?? 0) >= (weights.get(match.entryB) ?? 0);
  const [scoreA, scoreB] = demoScore(seed, favouriteWins);
  await recordScore(ctx, matchId, scoreA, scoreB, options);
}

/**
 * Construit le tableau d'un tournoi classique avec exactement les mêmes briques
 * que le moteur (`matches.generate`) : poules en aller simple, puis tableau
 * final et liens vers le tour suivant. Les données de démonstration restent donc
 * alignées sur ce que produira l'application.
 */
async function buildClassic(
  ctx: MutationCtx,
  tournamentId: Id<"tournaments">,
  entries: Doc<"entries">[],
  tournamentSettings: Doc<"tournaments">["settings"],
): Promise<{ poolMatches: Id<"matches">[]; bracketRounds: Id<"matches">[][] }> {
  let order = 1;
  const poolMatches: Id<"matches">[] = [];

  if (tournamentSettings.hasPools) {
    const pools = distributePools(entries, tournamentSettings.poolCount);
    for (const [poolIndex, pool] of pools.entries()) {
      for (const entry of pool) {
        await ctx.db.patch(entry._id, { poolIndex });
      }
      const rounds = roundRobinRounds(pool.length);
      for (const [roundIndex, pairs] of rounds.entries()) {
        for (const [a, b] of pairs) {
          const matchId = await ctx.db.insert("matches", {
            tournamentId,
            order: order++,
            phase: "pool",
            poolIndex,
            round: roundIndex + 1,
            label: `Poule ${poolLabel(poolIndex)} · J${roundIndex + 1}`,
            entryA: pool[a]._id,
            entryB: pool[b]._id,
            status: "scheduled",
          });
          poolMatches.push(matchId);
        }
      }
    }
  }

  const entrants = tournamentSettings.hasPools
    ? tournamentSettings.poolCount * tournamentSettings.qualifiersPerPool
    : entries.length;
  const size = bracketSizeFor(entrants);
  const totalRounds = Math.log2(size);
  const bracketRounds: Id<"matches">[][] = [];

  for (let round = 1; round <= totalRounds; round += 1) {
    const roundMatches: Id<"matches">[] = [];
    for (let index = 0; index < size / 2 ** round; index += 1) {
      roundMatches.push(
        await ctx.db.insert("matches", {
          tournamentId,
          order: order++,
          phase: "bracket",
          round,
          label: roundLabel(round, totalRounds),
          status: "scheduled",
        }),
      );
    }
    bracketRounds.push(roundMatches);
  }

  for (let index = 0; index < bracketRounds.length - 1; index += 1) {
    for (const [position, matchId] of bracketRounds[index].entries()) {
      await ctx.db.patch(matchId, {
        nextMatchId: bracketRounds[index + 1][Math.floor(position / 2)],
        nextSlot: position % 2 === 0 ? "A" : "B",
      });
    }
  }

  if (!tournamentSettings.hasPools) {
    const ordered = orderEntries(entries);
    const seeds = bracketSeeds(size);
    for (const [position, matchId] of bracketRounds[0].entries()) {
      await ctx.db.patch(matchId, {
        entryA: ordered[seeds[position * 2] - 1]?._id,
        entryB: ordered[seeds[position * 2 + 1] - 1]?._id,
      });
    }
  }

  await ctx.db.patch(tournamentId, {
    structureGenerated: true,
    status: "running",
  });
  return { poolMatches, bracketRounds };
}

/** Club des tournois de démonstration : le club du lecteur, en pratique. */
const DEMO_CLUB = "CBAB";

async function insertTournament(
  ctx: MutationCtx,
  data: {
    name: string;
    description: string;
    venueId: Id<"venues">;
    startDate: number;
    endDate: number;
    maxParticipants: number;
    settings: Doc<"tournaments">["settings"];
  },
): Promise<Id<"tournaments">> {
  return await ctx.db.insert("tournaments", {
    name: data.name,
    description: data.description,
    club: DEMO_CLUB,
    venueId: data.venueId,
    startDate: data.startDate,
    endDate: data.endDate,
    maxParticipants: data.maxParticipants,
    status: "open",
    settings: data.settings,
    structureGenerated: false,
    demo: true,
  });
}

async function entriesOf(
  ctx: MutationCtx,
  ids: Id<"entries">[],
): Promise<Doc<"entries">[]> {
  const entries: Doc<"entries">[] = [];
  for (const id of ids) {
    const entry = await ctx.db.get(id);
    if (entry) entries.push(entry);
  }
  return entries;
}

/* -------------------------------------------------------------------------- */
/*                          Les cinq tournois de démo                         */
/* -------------------------------------------------------------------------- */

/** Poules puis tableau final : le format classique du club. */
async function seedClubDoubles(
  ctx: MutationCtx,
  venueId: Id<"venues">,
  playerIds: Id<"users">[],
  grid: LevelGridRow[],
): Promise<Id<"tournaments">> {
  const indexes = range(0, 15);
  const tournamentSettings = settings({
    format: "classic",
    discipline: "doubles",
    hasPools: true,
    poolCount: 2,
    qualifiersPerPool: 2,
    seedCount: 2,
    courtCount: 3,
  });
  const tournamentId = await insertTournament(ctx, {
    name: "Trophée du club — Double open",
    description:
      "Le tournoi d'ouverture de la saison : deux poules de quatre paires, puis un tableau final à quatre. Les paires sont composées par l'organisation, têtes de série réparties.",
    venueId,
    startDate: startOfDay(7, 9),
    endDate: startOfDay(7, 18),
    maxParticipants: 16,
    settings: tournamentSettings,
  });

  const registered = await addRegistrations(
    ctx,
    tournamentId,
    playerIds,
    indexes,
    grid,
    { seedCount: 2 },
  );
  const byIndex = new Map(registered.map((row) => [row.index, row]));
  const weights: WeightedEntries = new Map();
  const { groups } = buildGroups(indexes, grid);
  const entryIds: Id<"entries">[] = [];
  for (const group of groups) {
    entryIds.push(
      await insertEntry(ctx, tournamentId, weights, group, byIndex, grid),
    );
  }

  const { poolMatches, bracketRounds } = await buildClassic(
    ctx,
    tournamentId,
    await entriesOf(ctx, entryIds),
    tournamentSettings,
  );

  // Toutes les poules sont jouées : c'est ce qui remplit le tableau final.
  const refereeId = playerIds[5];
  for (const [index, matchId] of poolMatches.entries()) {
    await playMatch(ctx, matchId, weights, index, {
      refereeId: index % 4 === 0 ? refereeId : undefined,
    });
  }
  const tournament = await ctx.db.get(tournamentId);
  if (tournament) await fillBracketFromPools(ctx, tournament);

  // Une demi-finale est jouée, l'autre se joue : l'arbre reste en cours.
  await playMatch(ctx, bracketRounds[0][0], weights, poolMatches.length + 1);
  await ctx.db.patch(bracketRounds[0][1], {
    refereeId: playerIds[20],
  });
  return tournamentId;
}

/** Élimination directe, sans poule, avec le barème fédéral. */
async function seedSingleKnockout(
  ctx: MutationCtx,
  venueId: Id<"venues">,
  playerIds: Id<"users">[],
  grid: LevelGridRow[],
): Promise<Id<"tournaments">> {
  const indexes = range(6, 15);
  const confirmed = indexes.slice(0, 8);
  const tournamentSettings = settings({
    format: "classic",
    discipline: "singles",
    hasPools: false,
    scoringMode: "federal",
    seedCount: 2,
    courtCount: 2,
  });
  const tournamentId = await insertTournament(ctx, {
    name: "Tournoi interne — Simple toutes catégories",
    description:
      "Élimination directe sur un tableau de huit, classements fédéraux convertis en points par la grille du club. Deux joueurs sont en liste d'attente pour montrer le remplissage automatique.",
    venueId,
    startDate: startOfDay(3, 13),
    endDate: startOfDay(3, 19),
    maxParticipants: 8,
    settings: tournamentSettings,
  });

  const registered = await addRegistrations(
    ctx,
    tournamentId,
    playerIds,
    indexes,
    grid,
    { seedCount: 2, waitlist: indexes.slice(8) },
  );
  const byIndex = new Map(registered.map((row) => [row.index, row]));
  const weights: WeightedEntries = new Map();
  const entryIds: Id<"entries">[] = [];
  for (const index of confirmed) {
    entryIds.push(
      await insertEntry(ctx, tournamentId, weights, [index], byIndex, grid),
    );
  }

  const { bracketRounds } = await buildClassic(
    ctx,
    tournamentId,
    await entriesOf(ctx, entryIds),
    tournamentSettings,
  );

  // Quarts de finale joués, première demi-finale jouée, seconde à venir.
  const quarters = bracketRounds[0];
  for (const [index, matchId] of quarters.entries()) {
    await playMatch(ctx, matchId, weights, index + 2, {
      refereeId: index === 0 ? playerIds[5] : undefined,
    });
  }
  await playMatch(ctx, bracketRounds[1][0], weights, quarters.length + 3);
  return tournamentId;
}

/** Double mixte : un tournoi terminé, de la poule à la finale. */
async function seedMixedDoubles(
  ctx: MutationCtx,
  venueId: Id<"venues">,
  playerIds: Id<"users">[],
  grid: LevelGridRow[],
): Promise<Id<"tournaments">> {
  const women = range(0, 10).filter((index) => index % 2 === 0);
  const men = range(1, 11).filter((index) => index % 2 === 1);
  const indexes = [...women, ...men];
  const tournamentSettings = settings({
    format: "classic",
    discipline: "mixed_doubles",
    hasPools: true,
    poolCount: 2,
    qualifiersPerPool: 2,
    teamFormation: "auto",
    pairingMode: "balanced",
    seedCount: 2,
    courtCount: 2,
  });
  const tournamentId = await insertTournament(ctx, {
    name: "Trophée mixte — Double mixte",
    description:
      "Une paire, une femme et un homme, composée par l'organisation. Le tournoi est terminé : poules, demi-finales et finale sont à consulter dans l'arbre des matchs.",
    venueId,
    startDate: startOfDay(21, 14),
    endDate: startOfDay(21, 19),
    maxParticipants: 12,
    settings: tournamentSettings,
  });

  const registered = await addRegistrations(
    ctx,
    tournamentId,
    playerIds,
    indexes,
    grid,
    { seedCount: 2 },
  );
  const byIndex = new Map(registered.map((row) => [row.index, row]));
  const weights: WeightedEntries = new Map();
  const { groups } = buildGroups(indexes, grid, { genderAware: true });
  const entryIds: Id<"entries">[] = [];
  for (const group of groups) {
    entryIds.push(
      await insertEntry(ctx, tournamentId, weights, group, byIndex, grid),
    );
  }

  const { poolMatches, bracketRounds } = await buildClassic(
    ctx,
    tournamentId,
    await entriesOf(ctx, entryIds),
    tournamentSettings,
  );

  for (const [index, matchId] of poolMatches.entries()) {
    await playMatch(ctx, matchId, weights, index, {
      refereeId: index === 0 ? playerIds[20] : undefined,
    });
  }
  const tournament = await ctx.db.get(tournamentId);
  if (tournament) await fillBracketFromPools(ctx, tournament);

  // Demi-finales puis finale : le tournoi se termine sur un vainqueur.
  let seed = 11;
  for (const round of bracketRounds) {
    for (const matchId of round) {
      await playMatch(ctx, matchId, weights, seed);
      seed += 1;
    }
  }
  await ctx.db.patch(tournamentId, { status: "finished" });
  return tournamentId;
}

/** Ronde continue : des rondes, des terrains, un joker. */
async function seedTimedRound(
  ctx: MutationCtx,
  venueId: Id<"venues">,
  playerIds: Id<"users">[],
  grid: LevelGridRow[],
): Promise<Id<"tournaments">> {
  const indexes = range(0, 12);
  const tournamentSettings = settings({
    format: "timed",
    discipline: "doubles",
    pairsRotation: "rotating",
    pairingMode: "balanced",
    courtCount: 3,
    matchDurationMinutes: 20,
    roundCount: 6,
    allowJokers: true,
    // Les joueurs saisissent eux-mêmes le score : l'adversaire doit le
    // confirmer pour qu'il compte.
    scoreEntry: "players",
  });
  const tournamentId = await insertTournament(ctx, {
    name: "Ronde continue du vendredi",
    description:
      "Trois terrains, vingt minutes par match, les paires sont brassées à chaque ronde. Un joueur arrivé en retard complète la paire la plus légère comme joker : ses points ne comptent pas.",
    venueId,
    startDate: startOfDay(1, 19),
    endDate: startOfDay(1, 22),
    maxParticipants: 16,
    settings: tournamentSettings,
  });

  const registered = await addRegistrations(
    ctx,
    tournamentId,
    playerIds,
    indexes,
    grid,
  );
  const byIndex = new Map(registered.map((row) => [row.index, row]));
  const weights: WeightedEntries = new Map();
  const refereeId = playerIds[5];

  /** Compose une ronde : paires équilibrées, le joueur en trop devient joker. */
  async function composeRound(roundIndex: number): Promise<Id<"entries">[]> {
    const { groups, leftovers } = buildGroups(indexes, grid);
    const pairs = groups.map((group) => ({
      group,
      weight: group.reduce(
        (total, index) => total + weightOf(PLAYERS[index], grid),
        0,
      ),
    }));

    // Nombre impair : le joueur en trop complète la paire la plus légère et
    // devient joker. Son partenaire marque ses points, lui non.
    const jokers: number[] = [];
    for (const leftover of leftovers) {
      const target = [...pairs].sort((a, b) => a.weight - b.weight)[0];
      if (!target) break;
      target.group.push(leftover);
      target.weight += weightOf(PLAYERS[leftover], grid);
      jokers.push(leftover);
      const registration = byIndex.get(leftover);
      if (registration) await ctx.db.patch(registration.id, { isJoker: true });
    }

    const ids: Id<"entries">[] = [];
    for (const pair of pairs) {
      const pairJokers = pair.group.filter((index) => jokers.includes(index));
      const players = pair.group.filter((index) => !jokers.includes(index));
      ids.push(
        await insertEntry(ctx, tournamentId, weights, pair.group, byIndex, grid, {
          name:
            pairJokers.length > 0
              ? `${teamName(players)} + ${teamName(pairJokers)} (joker)`
              : teamName(pair.group),
          isJoker: pairJokers.length > 0,
          roundIndex,
        }),
      );
    }
    return ids;
  }

  /** Enregistre les matchs d'une ronde, deux paires par match. */
  async function insertRound(
    roundIndex: number,
    entries: Id<"entries">[],
    startOrder: number,
  ): Promise<Id<"matches">[]> {
    const matchIds: Id<"matches">[] = [];
    for (let index = 0; index + 1 < entries.length; index += 2) {
      matchIds.push(
        await ctx.db.insert("matches", {
          tournamentId,
          order: startOrder + matchIds.length,
          phase: "timed",
          round: roundIndex,
          label: `Ronde ${roundIndex}`,
          entryA: entries[index],
          entryB: entries[index + 1],
          status: "scheduled",
        }),
      );
    }
    return matchIds;
  }

  // Ronde 1 : six paires, trois matchs joués sur les trois terrains.
  const firstRound = await insertRound(1, await composeRound(1), 1);
  const startedAt = startOfDay(1, 19);
  for (const [index, matchId] of firstRound.entries()) {
    await playMatch(ctx, matchId, weights, index + 4, {
      refereeId: index === 0 ? refereeId : undefined,
      court: index + 1,
      startedAt: startedAt + index * 20 * 60 * 1000,
    });
  }

  // Ronde 2 : paires recomposées, deux matchs en cours et un en attente.
  const secondRound = await insertRound(2, await composeRound(2), firstRound.length + 1);
  for (const [index, matchId] of secondRound.entries()) {
    await ctx.db.patch(matchId, {
      status: index < 2 ? "running" : "scheduled",
      court: index < 2 ? index + 1 : undefined,
      startedAt: index < 2 ? Date.now() - (9 - index * 3) * 60 * 1000 : undefined,
      refereeId: index === 0 ? playerIds[20] : undefined,
    });
  }

  // Un score proposé par une paire attend encore la confirmation de
  // l'adversaire : c'est ce que voit l'onglet « À valider ».
  const awaiting = secondRound[2];
  if (awaiting) {
    const match = await ctx.db.get(awaiting);
    const entryA = match?.entryA ? await ctx.db.get(match.entryA) : null;
    const firstMember = entryA?.members[0]
      ? await ctx.db.get(entryA.members[0])
      : null;
    if (match && firstMember?.userId) {
      await ctx.db.patch(match._id, {
        pendingScoreA: 21,
        pendingScoreB: 17,
        pendingSide: "A",
        pendingBy: firstMember.userId,
        pendingAt: Date.now() - 4 * 60 * 1000,
      });
    }
  }

  await ctx.db.patch(tournamentId, {
    structureGenerated: true,
    status: "running",
  });
  return tournamentId;
}

/**
 * Un tournoi resté ouvert aux inscriptions : dix paires inscrites, aucune
 * équipe composée et aucun tableau généré. C'est celui sur lequel on peut
 * vraiment jouer — s'inscrire, composer les paires, générer le tableau.
 */
async function seedOpenRegistrations(
  ctx: MutationCtx,
  venueId: Id<"venues">,
  playerIds: Id<"users">[],
  grid: LevelGridRow[],
): Promise<Id<"tournaments">> {
  const indexes = range(12, 22);
  const tournamentSettings = settings({
    format: "classic",
    discipline: "doubles",
    hasPools: true,
    poolCount: 2,
    qualifiersPerPool: 2,
    teamFormation: "player_choice",
    seedCount: 2,
    courtCount: 2,
    // Les inscriptions passent par une validation : deux demandes attendent
    // une décision de l'organisation dans l'onglet Inscriptions.
    registrationApproval: true,
  });
  const tournamentId = await insertTournament(ctx, {
    name: "Tournoi de printemps — Double open",
    description:
      "Inscriptions ouvertes avec validation par l'organisation : huit joueurs confirmés, deux demandes en attente de décision. Les équipes seront composées au choix des joueurs puis réparties en deux poules. C'est le tournoi à utiliser pour tester une inscription de bout en bout.",
    venueId,
    startDate: startOfDay(-28, 9),
    endDate: startOfDay(-28, 18),
    maxParticipants: 16,
    settings: tournamentSettings,
  });

  await addRegistrations(ctx, tournamentId, playerIds, indexes, grid, {
    seedCount: 2,
    pending: [20, 21],
  });
  return tournamentId;
}

/** Rencontres interéquipes : trois équipes, des matchs par discipline. */
async function seedInterclub(
  ctx: MutationCtx,
  venueId: Id<"venues">,
  playerIds: Id<"users">[],
  grid: LevelGridRow[],
): Promise<Id<"tournaments">> {
  const indexes = range(0, 11);
  const tournamentSettings = settings({
    format: "interclub",
    discipline: "team",
    teamSize: 4,
    courtCount: 2,
    interclubDisciplines: ["SH", "SD", "DH", "DD", "MX"],
  });
  const tournamentId = await insertTournament(ctx, {
    name: "Rencontres interéquipes — CBAB 1, CBAB 2 et Châtenay",
    description:
      "Chaque rencontre se joue en cinq matchs : simple homme, simple dame, double homme, double dame et double mixte. Un point par match gagné, puis les points de rencontre.",
    venueId,
    startDate: startOfDay(14, 10),
    endDate: startOfDay(14, 18),
    maxParticipants: 16,
    settings: tournamentSettings,
  });

  const registered = await addRegistrations(
    ctx,
    tournamentId,
    playerIds,
    indexes,
    grid,
  );
  const byIndex = new Map(registered.map((row) => [row.index, row]));
  const weights: WeightedEntries = new Map();
  const teams = [
    { name: "CBAB 1", members: [0, 1, 4, 5] },
    { name: "CBAB 2", members: [6, 7, 8, 9] },
    { name: "Châtenay-Malabry", members: [10, 11, 2, 3] },
  ];
  const teamIds: Id<"entries">[] = [];
  for (const team of teams) {
    teamIds.push(
      await insertEntry(ctx, tournamentId, weights, team.members, byIndex, grid, {
        name: team.name,
      }),
    );
  }

  const disciplines = tournamentSettings.interclubDisciplines;
  let order = 0;
  let seed = 21;

  /** Crée une rencontre : un match par discipline, entre deux équipes. */
  async function createEncounter(
    encounterIndex: number,
    entryA: Id<"entries">,
    entryB: Id<"entries">,
    played: number,
  ): Promise<void> {
    for (const [index, code] of disciplines.entries()) {
      order += 1;
      const matchId = await ctx.db.insert("matches", {
        tournamentId,
        order,
        phase: "interclub",
        round: encounterIndex + 1,
        encounterIndex,
        discipline: code,
        label: `Rencontre ${encounterIndex + 1} · ${code}`,
        entryA,
        entryB,
        status: "scheduled",
      });
      if (index >= played) continue;
      await playMatch(ctx, matchId, weights, seed, {
        refereeId: index === 0 ? playerIds[5] : undefined,
      });
      seed += 1;
    }
  }

  // Rencontre 1 terminée (les points de rencontre sont attribués),
  // rencontre 2 encore en cours.
  await createEncounter(0, teamIds[1], teamIds[2], disciplines.length);
  await createEncounter(1, teamIds[0], teamIds[1], 3);

  await ctx.db.patch(tournamentId, {
    structureGenerated: true,
    status: "running",
  });
  return tournamentId;
}

/* -------------------------------------------------------------------------- */
/*                              Points d'entrée                               */
/* -------------------------------------------------------------------------- */

function demoEmail(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]+/g, ".")
    .replace(/^\.|\.$/g, "");
  return `${slug}@demo.cbab.fr`;
}

/** Une annonce laissée par l'organisation, pour montrer la notification. */
async function seedAnnouncement(
  ctx: MutationCtx,
  tournamentId: Id<"tournaments">,
): Promise<void> {
  const tournament = await ctx.db.get(tournamentId);
  if (!tournament) return;
  const registrations = await ctx.db
    .query("registrations")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .take(500);
  await ctx.db.insert("announcements", {
    tournamentId,
    tournamentName: tournament.name,
    title: "Trois terrains à 20 h 30, pensez à vos volants",
    body: "Bonsoir à tous,\n\nLe créneau de vendredi est confirmé avec trois terrains. Merci d'arriver dix minutes avant le premier match : la première ronde démarre à 20 h 30 précises.\n\nPensez à vos volants et à votre licence. Les joueurs qui arrivent en cours de soirée peuvent encore rejoindre le tournoi auprès de l'organisation.",
    createdByName: "Organisation du club",
    createdAt: Date.now() - 3_600_000,
    recipientCount: registrations.length,
    emailStatus: "skipped",
    emailDetail:
      "Données de démonstration : aucun e-mail n'a été envoyé.",
    emailSentAt: Date.now() - 3_600_000,
    readBy: [],
  });
}

/**
 * Installe le jeu de données de démonstration : gymnases, effectif du club et
 * cinq tournois avec leurs matchs. Réservé aux administrateurs, et refusé si
 * des données de démonstration sont déjà présentes.
 */
async function installDemoData(ctx: MutationCtx) {
  const existing = await ctx.db.query("tournaments").take(200);
  if (existing.some((tournament) => tournament.demo)) {
    throw new ConvexError(
      "Les données de démonstration sont déjà installées : supprimez-les d'abord depuis les réglages.",
    );
  }

  const grid = await loadLevelGrid(ctx);
  const playerIds = await insertDemoPlayers(ctx);
  const venueIds = await insertDemoVenues(ctx);
  const [coubertin, mermoz, coteaux] = venueIds;

  await seedClubDoubles(ctx, coubertin, playerIds, grid);
  await seedSingleKnockout(ctx, mermoz, playerIds, grid);
  await seedMixedDoubles(ctx, coteaux, playerIds, grid);
  const timedId = await seedTimedRound(ctx, coubertin, playerIds, grid);
  await seedInterclub(ctx, mermoz, playerIds, grid);
  await seedOpenRegistrations(ctx, coubertin, playerIds, grid);
  await seedAnnouncement(ctx, timedId);

  return {
    players: playerIds.length,
    venues: venueIds.length,
    tournaments: 6,
  };
}

export const demo = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await installDemoData(ctx);
  },
});

/**
 * Même installation, déclenchable depuis la CLI (`convex run seed:install`)
 * pour préparer un environnement de test. Une fonction interne n'est jamais
 * joignable depuis le navigateur.
 */
export const installDemo = internalMutation({
  args: {},
  handler: installDemoData,
});

/** Crée les comptes de démonstration, sans mot de passe ni connexion possible. */
async function insertDemoPlayers(ctx: MutationCtx): Promise<Id<"users">[]> {
  const ids: Id<"users">[] = [];
  for (const [index, player] of PLAYERS.entries()) {
    ids.push(
      await ctx.db.insert("users", {
        name: player.name,
        ...(player.alias ? { alias: player.alias } : {}),
        email: demoEmail(player.name),
        phone: `06 11 22 33 ${String(10 + index)}`,
        club: "CBAB",
        gender: player.gender,
        licence: player.licence,
        level: player.level,
        cpph: player.cpph,
        weightEstimate: player.estimate,
        role: player.referee ? ROLES.REFEREE : ROLES.USER,
        source: "local",
        isAnonymous: false,
        demo: true,
        lastSeenAt: Date.now(),
      }),
    );
  }
  return ids;
}

async function insertDemoVenues(ctx: MutationCtx): Promise<Id<"venues">[]> {
  const ids: Id<"venues">[] = [];
  for (const venue of VENUES) {
    ids.push(
      await ctx.db.insert("venues", {
        ...venue,
        isActive: true,
        demo: true,
      }),
    );
  }
  return ids;
}

/** Nombre de lignes de démonstration en place, pour la page Réglages. */
export const demoStatus = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    if (viewer.role !== ROLES.ADMIN) return null;

    const tournaments = (await ctx.db.query("tournaments").take(200)).filter(
      (tournament) => tournament.demo,
    );
    const venues = (await ctx.db.query("venues").take(200)).filter(
      (venue) => venue.demo,
    );
    const players = (await ctx.db.query("users").take(500)).filter(
      (user) => user.demo,
    );
    let matches = 0;
    for (const tournament of tournaments) {
      matches += (
        await ctx.db
          .query("matches")
          .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
          .take(500)
      ).length;
    }
    return {
      installed: tournaments.length > 0 || venues.length > 0 || players.length > 0,
      tournaments: tournaments.length,
      venues: venues.length,
      players: players.length,
      matches,
    };
  },
});

/**
 * Retire tout le jeu de données de démonstration : tournois (avec leurs matchs,
 * équipes et inscriptions), gymnases et joueurs fictifs. Les comptes réels, les
 * tournois réels et la grille des classements ne sont jamais touchés.
 */
async function clearDemoData(ctx: MutationCtx) {
  let tournaments = 0;
  for (const tournament of await ctx.db.query("tournaments").take(200)) {
    if (!tournament.demo) continue;
    const matches = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
      .take(500);
    for (const match of matches) await ctx.db.delete(match._id);

    const entries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
      .take(500);
    for (const entry of entries) await ctx.db.delete(entry._id);

    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
      .take(500);
    for (const registration of registrations) {
      await ctx.db.delete(registration._id);
    }

    const announcements = await ctx.db
      .query("announcements")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
      .take(200);
    for (const announcement of announcements) {
      await ctx.db.delete(announcement._id);
    }

    await ctx.db.delete(tournament._id);
    tournaments += 1;
  }

  let venues = 0;
  for (const venue of await ctx.db.query("venues").take(200)) {
    if (!venue.demo) continue;
    await ctx.db.delete(venue._id);
    venues += 1;
  }

  let players = 0;
  for (const user of await ctx.db.query("users").take(500)) {
    if (!user.demo) continue;
    await ctx.db.delete(user._id);
    players += 1;
  }

  return { tournaments, venues, players };
}

export const clearDemo = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await clearDemoData(ctx);
  },
});

/** Même retrait, déclenchable depuis la CLI pour repartir d'une base propre. */
export const uninstallDemo = internalMutation({
  args: {},
  handler: clearDemoData,
});
