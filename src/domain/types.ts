import { z } from "zod";
import { DEFAULT_DEFI_LADDERS, DEFI_LADDERS } from "./defi";

/* -------------------------------------------------------------------------- */
/*                                   Rôles                                    */
/* -------------------------------------------------------------------------- */

export const ROLES = ["admin", "organizer", "referee", "player"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrateur",
  organizer: "Organisateur",
  referee: "Arbitre",
  player: "Joueur",
};

export function isRole(value: string | null | undefined): value is Role {
  return value === "admin" || value === "organizer" || value === "referee" || value === "player";
}

/* -------------------------------------------------------------------------- */
/*                                 Tournois                                   */
/* -------------------------------------------------------------------------- */

export const FORMATS = ["classic", "timed", "interclub", "championship"] as const;
export type TournamentFormat = (typeof FORMATS)[number];

export const FORMAT_LABELS: Record<TournamentFormat, string> = {
  classic: "Poules et tableau",
  timed: "Ronde continue",
  interclub: "Rencontre par équipes",
  championship: "Défi",
};

export const FORMAT_HINTS: Record<TournamentFormat, string> = {
  classic: "Des poules, puis un tableau final pour les qualifiés.",
  timed: "Les joueurs entrent et sortent au fil du créneau, paires reformées à chaque ronde.",
  interclub: "Deux équipes s'affrontent sur plusieurs matchs (simple, double, mixte).",
  championship:
    "On forme une équipe, on défie une autre équipe, le classement se met à jour. Un ou plusieurs tableaux (simple/double, open, hommes, dames).",
};

export const TOURNAMENT_STATUSES = ["draft", "open", "running", "finished"] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];

export const STATUS_LABELS: Record<TournamentStatus, string> = {
  draft: "Brouillon",
  open: "Inscriptions ouvertes",
  running: "En cours",
  finished: "Terminé",
};

export const DISCIPLINES = ["singles", "doubles", "mixed_doubles", "team"] as const;
export type Discipline = (typeof DISCIPLINES)[number];

export const DISCIPLINE_LABELS: Record<Discipline, string> = {
  singles: "Simple",
  doubles: "Double",
  mixed_doubles: "Double mixte",
  team: "Par équipes",
};

export const SCORE_ENTRY_LABELS: Record<"officials" | "players", string> = {
  officials: "Arbitres et organisateurs",
  players: "Les joueurs, avec confirmation de l'adversaire",
};

export const settingsSchema = z.object({
  format: z.enum(["classic", "timed", "interclub", "championship"]).default("classic"),
  discipline: z.enum(["singles", "doubles", "mixed_doubles", "team"]).default("doubles"),
  hasPools: z.boolean().default(true),
  poolCount: z.number().int().min(1).max(16).default(2),
  qualifiersPerPool: z.number().int().min(1).max(8).default(2),
  teamFormation: z.enum(["auto", "player_choice"]).default("auto"),
  pairingMode: z.enum(["balanced", "homogeneous"]).default("balanced"),
  pairsRotation: z.enum(["fixed", "rotating"]).default("rotating"),
  roundCount: z.number().int().min(1).max(12).default(6),
  seedingEnabled: z.boolean().default(true),
  seedCount: z.number().int().min(0).max(32).default(4),
  scoringMode: z.enum(["points", "federal"]).default("points"),
  pointsWin: z.number().default(3),
  pointsDraw: z.number().default(2),
  pointsLoss: z.number().default(1),
  setsToWin: z.number().int().min(1).max(3).default(1),
  pointsPerSet: z.number().int().min(1).max(30).default(21),
  allowJokers: z.boolean().default(true),
  scoreEntry: z.enum(["officials", "players"]).default("officials"),
  registrationApproval: z.boolean().default(false),
  courtCount: z.number().int().min(1).max(24).default(4),
  matchDurationMinutes: z.number().int().min(5).max(180).default(12),
  interclubDisciplines: z.array(z.string()).default(["SH", "SD", "DH", "DD", "MX"]),
  interclubWin: z.number().default(3),
  interclubDraw: z.number().default(2),
  interclubLoss: z.number().default(1),
  /** Tableaux ouverts dans un tournoi au format Défi (six combinaisons possibles). */
  defiLadders: z.array(z.enum(DEFI_LADDERS)).default([...DEFAULT_DEFI_LADDERS]),
});

export type TournamentSettings = z.output<typeof settingsSchema>;
export const DEFAULT_SETTINGS: TournamentSettings = settingsSchema.parse({});

/** Lit les réglages stockés en JSON, en retombant sur les valeurs par défaut. */
export function parseSettings(raw: string | null | undefined): TournamentSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = settingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/* -------------------------------------------------------------------------- */
/*                              Profil sportif                                */
/* -------------------------------------------------------------------------- */

export const LICENCES = ["licensed", "non_licensed", "leisure"] as const;
export type Licence = (typeof LICENCES)[number];

export const LICENCE_LABELS: Record<Licence, string> = {
  licensed: "Licencié FFBad",
  non_licensed: "Non licencié",
  leisure: "Loisir",
};

export function isLicence(value: string | null | undefined): value is Licence {
  return value === "licensed" || value === "non_licensed" || value === "leisure";
}

export const SETTINGS_LEVEL_GRID_KEY = "level_grid";
export const SETTINGS_CLUB_NAME_KEY = "club_name";
