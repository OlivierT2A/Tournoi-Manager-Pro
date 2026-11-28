import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  DEFAULT_FEDERAL_GRID,
  DEFAULT_LEVEL_GRID,
  INTERCLUB_DISCIPLINES,
  PAIRING_MODE_HINTS,
  PAIRING_MODE_LABELS,
  type LevelGridRow,
} from "@/lib/badminton";

export type Tournament = Doc<"tournaments">;
export type TournamentSettings = Tournament["settings"];
export type TournamentStatus = Tournament["status"];
export type Discipline = TournamentSettings["discipline"];
export type TournamentFormat = TournamentSettings["format"];
export type EntryDoc = Doc<"entries">;

/** Championnat : les tableaux qu'un tournoi peut ouvrir. */
export const CHAMPIONSHIP_DISCIPLINES = ["singles", "doubles"] as const;
export type LeagueDiscipline = (typeof CHAMPIONSHIP_DISCIPLINES)[number];

export const LEAGUE_DISCIPLINE_LABELS: Record<LeagueDiscipline, string> = {
  singles: "Tableau simple",
  doubles: "Tableau double",
};

/** Championnat : le cycle de vie d'une équipe éphémère. */
export const LEAGUE_STATUS_LABELS = {
  waiting: "En attente d'un adversaire",
  challenged: "Défi en cours",
  playing: "Match en cours",
  closed: "Équipe dissoute",
} as const;

export function isLeagueDiscipline(value: string): value is LeagueDiscipline {
  return (CHAMPIONSHIP_DISCIPLINES as readonly string[]).includes(value);
}

/** Shapes returned by the Convex queries, shared by the panels and the bracket. */
export type MatchPhase = "pool" | "bracket" | "timed" | "interclub" | "league";

export type MatchRow = {
  _id: Id<"matches">;
  phase: MatchPhase;
  poolIndex: number | null;
  round: number;
  order: number;
  label: string;
  entryA: Id<"entries"> | null;
  entryB: Id<"entries"> | null;
  entryAName: string | null;
  entryBName: string | null;
  scoreA: number | null;
  scoreB: number | null;
  status: "scheduled" | "running" | "finished";
  winner: Id<"entries"> | null;
  nextMatchId: Id<"matches"> | null;
  nextSlot: "A" | "B" | null;
  refereeId: Id<"users"> | null;
  scheduledAt: number | null;
  updatedAt: number | null;
  court: number | null;
  startedAt: number | null;
  discipline: string | null;
  encounterIndex: number | null;
  /** Score proposé par un joueur, en attente de la confirmation adverse. */
  pendingScoreA: number | null;
  pendingScoreB: number | null;
  pendingSide: "A" | "B" | null;
  pendingByName: string | null;
  /** Côté du filet du spectateur connecté, `null` s'il ne joue pas ce match. */
  mySide: "A" | "B" | null;
};

/** Un match du joueur connecté, tel qu'il le voit depuis « Mes matchs ». */
export type MyMatchRow = {
  _id: Id<"matches">;
  tournamentId: Id<"tournaments">;
  tournamentName: string;
  label: string;
  order: number;
  phase: MatchPhase;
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
  /** Le score a été proposé par l'adversaire : c'est à moi de trancher. */
  awaitingMyValidation: boolean;
  scoreEntry: TournamentSettings["scoreEntry"];
};

export type RegistrationRow = {
  _id: Id<"registrations">;
  playerName: string;
  userId: Id<"users"> | null;
  email: string | null;
  phone: string | null;
  club: string | null;
  /**
   * Coordonnées masquées pour ce lecteur : le serveur les remet à `null` pour
   * tout inscrit qui n'est ni arbitre ni administrateur.
   */
  contactsHidden: boolean;
  isGuest: boolean;
  status: Doc<"registrations">["status"];
  /** Horodatage de la décision de validation, s'il y en a eu une. */
  reviewedAt: number | null;
  isSeed: boolean;
  seedRank: number | null;
  federalRanking: string | null;
  licence: "licensed" | "non_licensed" | "leisure" | null;
  /** Poids de jeu calculé par le serveur avec la grille des classements. */
  weight: number;
  weightEstimate: number | null;
  partnerId: Id<"users"> | null;
  isJoker: boolean;
  entryId: Id<"entries"> | null;
  createdAt: number;
};

export type EntryMemberRow = {
  _id: Id<"registrations">;
  playerName: string;
  userId: Id<"users"> | null;
  licence: "licensed" | "non_licensed" | "leisure" | null;
  level: string | null;
  weight: number;
  isJoker: boolean;
};

export type EntryRow = {
  _id: Id<"entries">;
  name: string;
  poolIndex: number | null;
  seedRank: number | null;
  isJoker: boolean;
  /** Ronde pour laquelle la paire a été composée (ronde continue). */
  roundIndex: number | null;
  members: EntryMemberRow[];
  teamWeight: number;
};

export type StandingRow = {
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

export type PoolTable = {
  poolIndex: number;
  label: string;
  rows: StandingRow[];
};

/** Ronde continue : le classement individuel, jokers neutralisés. */
export type IndividualRow = {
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

/** Interéquipes : le classement par équipes sur les points de rencontre. */
export type InterclubRow = {
  rank: number;
  entryId: Id<"entries">;
  name: string;
  encountersPlayed: number;
  encountersWon: number;
  encountersDrawn: number;
  encountersLost: number;
  matchWins: number;
  matchLosses: number;
  points: number;
};

export type StandingsResult = {
  pools: PoolTable[];
  overall: StandingRow[];
  individual: IndividualRow[];
  teams: InterclubRow[];
  /** Championnat : un classement par tableau, joueur par joueur. */
  singles: IndividualRow[];
  doubles: IndividualRow[];
  grid: LevelGridRow[];
};

export const STATUS_LABELS: Record<TournamentStatus, string> = {
  draft: "Brouillon",
  open: "Inscriptions ouvertes",
  running: "En cours",
  finished: "Terminé",
};

export const FORMAT_LABELS: Record<TournamentFormat, string> = {
  classic: "Tournoi classique",
  timed: "Ronde continue",
  interclub: "Rencontre interéquipes",
  championship: "Championnat",
};

export const FORMAT_HINTS: Record<TournamentFormat, string> = {
  classic:
    "Poules puis tableau final, ou élimination directe : les matchs s'enchaînent jusqu'à la finale.",
  timed:
    "Un créneau, des terrains, des rondes : les joueurs arrivent et repartent librement, les paires peuvent être brassées à chaque ronde.",
  interclub:
    "Deux équipes s'affrontent sur une rencontre de plusieurs matchs et marquent des points de rencontre.",
  championship:
    "Un tableau simple et un tableau double ouverts toute l'année : on forme une équipe, on défie qui on veut, le classement se met à jour à chaque match.",
};

export const DISCIPLINE_LABELS: Record<Discipline, string> = {
  singles: "Simple",
  doubles: "Double",
  mixed_doubles: "Double mixte",
  team: "Par équipes",
};

export const DISCIPLINE_HINTS: Record<Discipline, string> = {
  singles: "Chacun joue pour soi : aucun partenaire, aucune distinction de sexe.",
  doubles:
    "Double open : les paires se composent librement, sans distinction de sexe.",
  mixed_doubles: "Une paire, obligatoirement une femme et un homme.",
  team: "Plusieurs joueurs par équipe, la composition se fait à l'inscription.",
};

export const TEAM_FORMATION_LABELS: Record<
  TournamentSettings["teamFormation"],
  string
> = {
  auto: "Composition par l'organisation",
  player_choice: "Équipes au choix des joueurs",
};

export const PAIRING_LABELS = PAIRING_MODE_LABELS;
export const PAIRING_HINTS = PAIRING_MODE_HINTS;

/** Ronde continue : paires conservées ou recomposées à chaque ronde. */
export const PAIRS_ROTATION_LABELS: Record<
  TournamentSettings["pairsRotation"],
  string
> = {
  fixed: "Paires fixes",
  rotating: "Paires brassées à chaque ronde",
};

export const SCORING_MODE_LABELS: Record<
  TournamentSettings["scoringMode"],
  string
> = {
  points: "Barème par points",
  federal: "Grille des classements",
};

/** Qui saisit les scores, et ce que cela implique pour leur validation. */
export const SCORE_ENTRY_LABELS: Record<
  TournamentSettings["scoreEntry"],
  string
> = {
  officials: "Arbitres et organisateurs",
  players: "Les joueurs, avec validation adverse",
};

export const SCORE_ENTRY_HINTS: Record<
  TournamentSettings["scoreEntry"],
  string
> = {
  officials:
    "Seuls les arbitres désignés et les administrateurs saisissent les scores.",
  players:
    "Chaque joueur saisit le score depuis son téléphone ; il n'est pris en compte qu'une fois confirmé par l'équipe adverse, ou tranché par un arbitre.",
};

export const REGISTRATION_APPROVAL_LABELS = {
  auto: "Inscription immédiate",
  approval: "Validation par l'organisation",
} as const;

export const REGISTRATION_APPROVAL_HINTS = {
  auto:
    "Le joueur est inscrit dès qu'il confirme : sa place est réservée, ou il rejoint la liste d'attente si le tournoi est complet.",
  approval:
    "Chaque demande arrive « en attente » dans l'onglet Inscriptions : un organisateur du club du tournoi, ou un administrateur, la confirme ou la refuse.",
} as const;

export const REGISTRATION_STATUS_LABELS: Record<
  Doc<"registrations">["status"],
  string
> = {
  pending: "En attente de validation",
  confirmed: "Confirmée",
  waitlist: "Liste d'attente",
  cancelled: "Annulée",
};

export const MATCH_STATUS_LABELS: Record<Doc<"matches">["status"], string> = {
  scheduled: "À jouer",
  running: "En cours",
  finished: "Terminé",
};

/**
 * Barème fédéral : il vit dans `lib/badminton` avec la grille des classements,
 * pour que le back-end et l'interface partagent exactement les mêmes valeurs.
 */
export { DEFAULT_FEDERAL_GRID };

export function defaultSettings(
  format: TournamentFormat = "classic",
): TournamentSettings {
  return {
    format,
    hasPools: format === "classic",
    poolCount: 2,
    qualifiersPerPool: 2,
    discipline: "singles",
    teamFormation: "auto",
    pairingMode: "balanced",
    pairsRotation: format === "timed" ? "rotating" : "fixed",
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
    pointsPerSet: 11,
    allowJokers: format === "timed",
    // Championnat : les joueurs saisissent leur score, l'équipe adverse valide.
    scoreEntry: format === "championship" ? "players" : "officials",
    leagueDisciplines: [...CHAMPIONSHIP_DISCIPLINES],
    registrationApproval: false,
    courtCount: format === "timed" ? 4 : 2,
    matchDurationMinutes: 20,
    interclubDisciplines: [...INTERCLUB_DISCIPLINES],
    interclubWin: 3,
    interclubDraw: 2,
    interclubLoss: 1,
  };
}

/**
 * Complète un paramétrage enregistré avant l'ajout des nouveaux formats : les
 * tournois créés plus tôt restent lisibles sans migration.
 */
export function normalizeSettings(
  settings: TournamentSettings,
): TournamentSettings {
  return {
    ...defaultSettings(settings.format ?? "classic"),
    ...settings,
    pairingMode: settings.pairingMode ?? "balanced",
    pairsRotation: settings.pairsRotation ?? "rotating",
    scoreEntry: settings.scoreEntry ?? "officials",
    leagueDisciplines:
      settings.leagueDisciplines && settings.leagueDisciplines.length > 0
        ? settings.leagueDisciplines
        : [...CHAMPIONSHIP_DISCIPLINES],
    registrationApproval: settings.registrationApproval ?? false,
    roundCount: settings.roundCount ?? 6,
    interclubDisciplines:
      settings.interclubDisciplines && settings.interclubDisciplines.length > 0
        ? settings.interclubDisciplines
        : [...INTERCLUB_DISCIPLINES],
    interclubWin: settings.interclubWin ?? 3,
    interclubDraw: settings.interclubDraw ?? 2,
    interclubLoss: settings.interclubLoss ?? 1,
  };
}

export function describeMatchFormat(settings: TournamentSettings): string {
  const sets = `${settings.setsToWin} manche${settings.setsToWin > 1 ? "s" : ""} gagnante${settings.setsToWin > 1 ? "s" : ""}`;
  return `${sets} · ${settings.pointsPerSet} points`;
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count > 1 ? "s" : ""}`;

/** Short chips summarising the modalities of a tournament. */
export function settingChips(settings: TournamentSettings): string[] {
  const chips: string[] = [DISCIPLINE_LABELS[settings.discipline]];

  if (settings.format === "championship") {
    const ladders = (settings.leagueDisciplines ?? [])
      .filter((item): item is LeagueDiscipline => isLeagueDiscipline(item))
      .map((item) => LEAGUE_DISCIPLINE_LABELS[item]);
    chips.push(ladders.length > 0 ? ladders.join(" · ") : "Aucun tableau");
    chips.push("Matchs au fil de l'eau · classement à jour à chaque match");
    return chips;
  }
  if (settings.format === "timed") {
    chips.push(`${settings.matchDurationMinutes} min par match`);
    chips.push(PAIRS_ROTATION_LABELS[settings.pairsRotation]);
  } else if (settings.format === "interclub") {
    chips.push(
      `${plural(settings.interclubDisciplines.length, "match")} par rencontre`,
    );
  } else if (settings.hasPools) {
    chips.push(
      `${plural(settings.poolCount, "poule")} · ${settings.qualifiersPerPool} qualifié${settings.qualifiersPerPool > 1 ? "s" : ""} par poule`,
    );
  } else {
    chips.push("Élimination directe");
  }

  if (settings.discipline !== "singles") {
    chips.push(TEAM_FORMATION_LABELS[settings.teamFormation]);
  }
  if (settings.format === "classic" && settings.seedingEnabled) {
    chips.push(`${plural(settings.seedCount, "tête")} de série`);
  }
  if (settings.scoreEntry === "players") {
    chips.push("Scores saisis par les joueurs · validation adverse");
  }
  if (settings.registrationApproval) {
    chips.push("Inscriptions validées par l'organisation");
  }
  if (settings.format !== "interclub" && settings.scoringMode === "points") {
    chips.push(
      `Barème ${settings.pointsWin}/${settings.pointsDraw}/${settings.pointsLoss}`,
    );
  }
  chips.push(`${plural(settings.courtCount, "terrain")}`);
  if (settings.format === "classic") {
    chips.push(describeMatchFormat(settings));
  }
  return chips;
}

export function poolText(index: number): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return letters[index] ?? String(index + 1);
}

/** "Awa Koffi / Thomas B." -> "Awa K. / Thomas B." keeps the bracket readable. */
export function shortName(name: string): string {
  return name
    .split("/")
    .map((part) => {
      const words = part.trim().split(/\s+/).filter(Boolean);
      if (words.length <= 1) return words[0] ?? part.trim();
      return `${words[0]} ${words[1][0]}.`;
    })
    .join(" / ");
}

/** Résumé lisible du format complet d'un tournoi. */
export function formatSummary(settings: TournamentSettings): string {
  if (settings.format === "championship") {
    const ladders = (settings.leagueDisciplines ?? [])
      .filter((item): item is LeagueDiscipline => isLeagueDiscipline(item))
      .map((item) => LEAGUE_DISCIPLINE_LABELS[item])
      .join(" · ");
    return `${FORMAT_LABELS.championship}${ladders ? ` · ${ladders}` : ""}`;
  }
  if (settings.format === "timed") {
    return `${FORMAT_LABELS.timed} · ${settings.roundCount} rondes prévues`;
  }
  if (settings.format === "interclub") {
    return `${FORMAT_LABELS.interclub} · ${settings.interclubDisciplines.join(", ")}`;
  }
  return FORMAT_LABELS.classic;
}

export const FALLBACK_LEVEL_GRID = DEFAULT_LEVEL_GRID;
