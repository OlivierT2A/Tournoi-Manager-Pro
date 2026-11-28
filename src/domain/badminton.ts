/**
 * Règles badminton du club, partagées par le back-end Convex et l'interface.
 *
 * Ce module est volontairement pur : aucune dépendance, aucun accès au DOM ni à
 * React, afin de pouvoir être importé aussi bien par `src/convex/*` que par les
 * pages. Il contient trois choses :
 *   1. l'échelle des classements FFBad et la grille qui les convertit en poids ;
 *   2. le calcul du poids d'un joueur puis d'une paire ;
 *   3. les algorithmes d'équilibrage et l'ordre de lancement des matchs.
 */

/* -------------------------------------------------------------------------- */
/*                        Classements et grille de poids                      */
/* -------------------------------------------------------------------------- */

/** Échelle fédérale, du meilleur au plus modeste. */
export const LEVELS = [
  "N1",
  "N2",
  "N3",
  "R4",
  "R5",
  "R6",
  "D7",
  "D8",
  "D9",
  "P10",
  "P11",
  "P12",
  "NC",
] as const;

export type Level = (typeof LEVELS)[number];

/** Statut du joueur vis-à-vis de la fédération. */
export const LICENCE_STATUSES = ["licensed", "non_licensed", "leisure"] as const;
export type LicenceStatus = (typeof LICENCE_STATUSES)[number];

export const LICENCE_LABELS: Record<LicenceStatus, string> = {
  licensed: "Licencié FFBad",
  non_licensed: "Non licencié",
  leisure: "Loisir / découverte",
};

export const LICENCE_HINTS: Record<LicenceStatus, string> = {
  licensed: "Le classement fédéral fait foi pour l'équilibrage des équipes.",
  non_licensed:
    "Sans licence, c'est votre niveau estimé qui sert à équilibrer les équipes.",
  leisure: "Pratique loisir : le niveau estimé suffit.",
};

/** Une ligne de la grille : un classement et le poids de jeu associé. */
export type LevelGridRow = { label: string; weight: number };

/**
 * Grille par défaut : échelle 1 à 10, la même que le niveau estimé d'un joueur
 * non licencié, pour que les deux se comparent directement. Les administrateurs
 * peuvent la corriger depuis la page Réglages.
 */
export const DEFAULT_LEVEL_GRID: LevelGridRow[] = [
  { label: "N1", weight: 10 },
  { label: "N2", weight: 9.5 },
  { label: "N3", weight: 9 },
  { label: "R4", weight: 8.5 },
  { label: "R5", weight: 8 },
  { label: "R6", weight: 7.5 },
  { label: "D7", weight: 7 },
  { label: "D8", weight: 6.5 },
  { label: "D9", weight: 6 },
  { label: "P10", weight: 5 },
  { label: "P11", weight: 4 },
  { label: "P12", weight: 3 },
  { label: "NC", weight: 2 },
];

/**
 * Barème fédéral : les points qu'une victoire rapporte selon le classement de
 * l'adversaire, du plus fort au plus modeste. Les libellés sont exactement ceux
 * de l'échelle ci-dessus, pour qu'une victoire rapporte toujours quelque chose
 * (une grille par défaut qui ne correspond à aucun classement du club donnerait
 * zéro partout). Les tournois marquant en mode fédéral la reprennent, et les
 * administrateurs peuvent la corriger tournoi par tournoi.
 */
const FEDERAL_POINTS: Record<Level, number> = {
  N1: 60,
  N2: 55,
  N3: 50,
  R4: 45,
  R5: 40,
  R6: 35,
  D7: 30,
  D8: 25,
  D9: 20,
  P10: 15,
  P11: 12,
  P12: 10,
  NC: 8,
};

export const DEFAULT_FEDERAL_GRID: Array<{ label: string; points: number }> =
  LEVELS.map((label) => ({ label, points: FEDERAL_POINTS[label] }));

/** Poids utilisé quand le joueur n'a rien renseigné : le bas de l'échelle. */
export const UNRANKED_WEIGHT = 2;

/** Bornes du niveau estimé, sur la même échelle que la grille. */
export const MIN_ESTIMATE = 1;
export const MAX_ESTIMATE = 10;

export function weightForLevel(
  grid: LevelGridRow[],
  level: string | null | undefined,
): number | null {
  if (!level) return null;
  const row = grid.find((item) => item.label.toLowerCase() === level.toLowerCase());
  return row ? row.weight : null;
}

/** Le profil sportif minimal dont dépend le calcul du poids. */
export type RankedPlayer = {
  licence?: LicenceStatus | null;
  level?: string | null;
  weightEstimate?: number | null;
};

/**
 * Convertit un profil (classement officiel ou niveau estimé) en un poids de jeu
 * unique : c'est la seule valeur que les algorithmes d'équilibrage utilisent.
 * Un classement fédéral renseigné prime toujours sur l'estimation.
 */
export function effectiveWeight(
  player: RankedPlayer | null | undefined,
  grid: LevelGridRow[] = DEFAULT_LEVEL_GRID,
): number {
  if (!player) return UNRANKED_WEIGHT;
  const fromGrid = weightForLevel(grid, player.level);
  if (fromGrid !== null) return fromGrid;
  if (typeof player.weightEstimate === "number") {
    return Math.min(MAX_ESTIMATE, Math.max(MIN_ESTIMATE, player.weightEstimate));
  }
  return UNRANKED_WEIGHT;
}

/** Poids d'une paire ou d'une équipe : la somme des poids de ses joueurs. */
export function teamWeight(
  members: Array<RankedPlayer | null | undefined>,
  grid: LevelGridRow[] = DEFAULT_LEVEL_GRID,
): number {
  return members.reduce((total, member) => total + effectiveWeight(member, grid), 0);
}

export function formatWeight(weight: number): string {
  return Number.isInteger(weight) ? String(weight) : weight.toFixed(1);
}

/** Le classement affiché d'un joueur : « R5 » ou « estimé 6 ». */
export function rankLabel(player: RankedPlayer | null | undefined): string {
  if (!player) return "Non renseigné";
  if (player.level) return player.level;
  if (typeof player.weightEstimate === "number") {
    return `Estimé ${formatWeight(player.weightEstimate)}`;
  }
  return "Non renseigné";
}

/* -------------------------------------------------------------------------- */
/*                       Composition des paires / équipes                     */
/* -------------------------------------------------------------------------- */

/** `balanced` : le plus fort joue avec le plus faible. `homogeneous` : niveau. */
export const PAIRING_MODES = ["balanced", "homogeneous"] as const;
export type PairingMode = (typeof PAIRING_MODES)[number];

export const PAIRING_MODE_LABELS: Record<PairingMode, string> = {
  balanced: "Paires équilibrées",
  homogeneous: "Paires homogènes",
};

export const PAIRING_MODE_HINTS: Record<PairingMode, string> = {
  balanced:
    "Le joueur le plus fort est associé au plus faible : les paires se tiennent.",
  homogeneous: "Les joueurs de niveau proche jouent ensemble.",
};

export type PairingPlayer<T> = {
  item: T;
  weight: number;
  /** Renseigné pour le double mixte : une paire = une femme + un homme. */
  gender?: "female" | "male" | null;
};

/**
 * Compose les paires d'une ronde.
 *
 * - `balanced` : tri par poids décroissant puis association symétrique
 *   (1er avec le dernier, 2e avec l'avant-dernier…), ce qui minimise l'écart
 *   entre les paires.
 * - `homogeneous` : association des joueurs voisins après tri, pour regrouper
 *   les niveaux équivalents.
 * - `genderAware` (double mixte) : on commence par associer une femme et un
 *   homme en respectant le mode choisi, puis les joueurs restants sont laissés
 *   de côté pour être complétés plus tard (joker, arrivée).
 *
 * Le reliquat éventuel est renvoyé dans `leftovers` : c'est le candidat naturel
 * au rôle de joker quand le nombre de joueurs est impair.
 */
export function buildPairs<T>(
  players: PairingPlayer<T>[],
  {
    mode = "balanced",
    teamSize = 2,
    genderAware = false,
  }: { mode?: PairingMode; teamSize?: number; genderAware?: boolean } = {},
): { groups: T[][]; leftovers: T[] } {
  const byWeightDescending = [...players].sort((a, b) => b.weight - a.weight);
  const groups: T[][] = [];

  if (teamSize <= 1) {
    return {
      groups: byWeightDescending.map((player) => [player.item]),
      leftovers: [],
    };
  }

  if (genderAware) {
    const women = byWeightDescending.filter(
      (player) => player.gender === "female",
    );
    const men = byWeightDescending.filter((player) => player.gender === "male");
    const unknown = byWeightDescending.filter(
      (player) => player.gender !== "female" && player.gender !== "male",
    );
    while (women.length > 0 && men.length > 0) {
      const woman = women.shift()!;
      const man = men.shift()!;
      groups.push([woman.item, man.item]);
    }
    // Sans partenaire du sexe opposé, le joueur rejoint la liste des arrivées.
    return { groups, leftovers: [...women, ...men, ...unknown].map((p) => p.item) };
  }

  const queue = [...byWeightDescending];
  if (mode === "homogeneous") {
    while (queue.length >= teamSize) {
      groups.push(queue.splice(0, teamSize).map((player) => player.item));
    }
    return { groups, leftovers: queue.map((player) => player.item) };
  }

  // mode « équilibré » : le plus fort avec le plus faible, du centre vers le bord.
  while (queue.length >= 2) {
    const half = Math.min(teamSize, queue.length);
    const group: T[] = [];
    for (let index = 0; index < half; index += 1) {
      const takeStrong = index % 2 === 0;
      const player = takeStrong ? queue.shift() : queue.pop();
      if (player) group.push(player.item);
    }
    groups.push(group);
  }
  return { groups, leftovers: queue.map((player) => player.item) };
}

/* -------------------------------------------------------------------------- */
/*                          Enchaînement et terrains                          */
/* -------------------------------------------------------------------------- */

/** Un match vu par la file d'attente des terrains. */
export type QueueMatch = {
  round: number;
  order: number;
  status: "scheduled" | "running" | "finished";
  court?: number | null;
};

/**
 * Ordre dans lequel les matchs doivent être lancés.
 *
 * Règle du club : un match du round précédent non joué passe toujours avant les
 * matchs du round suivant, même s'il a été créé plus tard. À round égal, l'ordre
 * de création décide.
 */
export function launchOrder<T extends QueueMatch>(matches: T[]): T[] {
  return [...matches].sort((a, b) => a.round - b.round || a.order - b.order);
}

export type CourtPlan<T> = {
  /** Matchs déjà en cours sur un terrain. */
  running: Array<{ match: T; court: number }>;
  /** Matchs à lancer, avec le terrain proposé. */
  upcoming: Array<{ match: T; court: number }>;
  /** Matchs en attente faute de terrain libre. */
  waiting: T[];
  freeCourts: number[];
};

/**
 * Répartit les matchs sur les terrains disponibles.
 *
 * Les terrains sont numérotés de 1 à `courtCount`. Sont distribués d'abord les
 * matchs du plus petit round (priorité absolue), puis les suivants, tant qu'un
 * terrain est libre. Le reste compose la file d'attente.
 */
export function planCourts<T extends QueueMatch>(
  matches: T[],
  courtCount: number,
): CourtPlan<T> {
  const total = Math.max(1, Math.floor(courtCount));
  const taken = new Set<number>();
  const running: Array<{ match: T; court: number }> = [];

  for (const match of launchOrder(matches)) {
    if (match.status !== "running") continue;
    const court =
      typeof match.court === "number" && match.court >= 1 && match.court <= total
        ? match.court
        : firstFreeCourt(taken, total);
    if (court === null) {
      running.push({ match, court: 1 });
      continue;
    }
    taken.add(court);
    running.push({ match, court });
  }

  const upcoming: Array<{ match: T; court: number }> = [];
  const waiting: T[] = [];
  for (const match of launchOrder(matches)) {
    if (match.status !== "scheduled") continue;
    const court = firstFreeCourt(taken, total);
    if (court === null) {
      waiting.push(match);
      continue;
    }
    taken.add(court);
    upcoming.push({ match, court });
  }

  const freeCourts: number[] = [];
  for (let court = 1; court <= total; court += 1) {
    if (!taken.has(court)) freeCourts.push(court);
  }

  return { running, upcoming, waiting, freeCourts };
}

function firstFreeCourt(taken: Set<number>, total: number): number | null {
  for (let court = 1; court <= total; court += 1) {
    if (!taken.has(court)) return court;
  }
  return null;
}

/** Disciplines proposées pour une rencontre interéquipes. */
export const INTERCLUB_DISCIPLINES = ["SH", "SD", "DH", "DD", "MX"] as const;

export const INTERCLUB_DISCIPLINE_LABELS: Record<string, string> = {
  SH: "Simple homme",
  SD: "Simple dame",
  DH: "Double homme",
  DD: "Double dame",
  MX: "Double mixte",
};

export function disciplineLabel(code: string): string {
  return INTERCLUB_DISCIPLINE_LABELS[code] ?? code;
}

/** Barème d'une rencontre interéquipes : points de rencontre. */
export const INTERCLUB_POINTS = {
  win: 3,
  draw: 2,
  loss: 1,
} as const;
