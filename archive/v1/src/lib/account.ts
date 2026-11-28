// Chemin relatif volontaire : ce module est partagé avec le back-end Convex,
// qui ne résout pas l'alias `@/`.
import type { Doc } from "../convex/_generated/dataModel";

export type AppUser = Doc<"users">;
export type Role = NonNullable<AppUser["role"]>;
export type AccountSource = NonNullable<AppUser["source"]>;
export type Gender = NonNullable<AppUser["gender"]>;

/** Rôles du plus large au plus restreint : c'est l'ordre de la hiérarchie. */
export const ROLES: Role[] = ["admin", "organizer", "referee", "user"];

/** Rang d'un rôle : sert à savoir qui peut distribuer quoi. */
export const ROLE_RANK: Record<Role, number> = {
  admin: 3,
  organizer: 2,
  referee: 1,
  user: 0,
};

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrateur",
  organizer: "Organisateur de tournois",
  referee: "Arbitre",
  user: "Joueur",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin:
    "Gestion complète de la plateforme : tous les clubs, tous les tournois, les gymnases et les rôles.",
  organizer:
    "Mêmes droits que l'administrateur sur les tournois de votre club : modalités, inscriptions, tableaux, scores et annonces. Vous créez des profils joueurs pour n'importe quel club, mais vous ne distribuez jamais de rôle supérieur au vôtre.",
  referee:
    "Saisie des scores des matchs qui vous sont confiés et accueil des joueurs au gymnase.",
  user: "Joueur : inscription aux tournois, consultation des tableaux et du classement.",
};

export const SOURCE_LABELS: Record<AccountSource, string> = {
  local: "Compte local",
  external: "Compte du référentiel central",
};

export const GENDER_LABELS: Record<Gender, string> = {
  female: "Femme",
  male: "Homme",
};

export function roleOf(user: AppUser | null | undefined): Role {
  const role = user?.role;
  return role === "admin" || role === "organizer" || role === "referee"
    ? role
    : "user";
}

export function isAdmin(user: AppUser | null | undefined): boolean {
  return roleOf(user) === "admin";
}

/**
 * Administrateurs et organisateurs de tournois : ils créent les tournois, les
 * gymnases et les profils joueurs.
 */
export function isManager(user: AppUser | null | undefined): boolean {
  const role = roleOf(user);
  return role === "admin" || role === "organizer";
}

/** Administrators, organizers and referees may enter scores. */
export function isStaff(user: AppUser | null | undefined): boolean {
  const role = roleOf(user);
  return role === "admin" || role === "organizer" || role === "referee";
}

/**
 * Deux libellés désignent le même club quand ils se ressemblent : la comparaison
 * ignore la casse, les accents et les espaces superflus, parce que les clubs
 * sont saisis à la main d'un écran à l'autre.
 */
export function normalizeClub(club: string | null | undefined): string {
  return (club ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function sameClub(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = normalizeClub(a);
  return left.length > 0 && left === normalizeClub(b);
}

/**
 * Un gestionnaire peut-il modifier ce compte, et lui donner ce rôle ?
 *
 * L'administrateur fait ce qu'il veut. L'organisateur ne touche ni un compte de
 * son niveau ou au-dessus, ni ne distribue un rôle supérieur ou égal au sien :
 * il gère les joueurs et les arbitres, jamais les organisateurs et les
 * administrateurs.
 */
export function canAssignRole(
  actorRole: Role,
  targetRole: Role,
  nextRole: Role,
): boolean {
  if (actorRole === "admin") return true;
  if (actorRole !== "organizer") return false;
  return (
    ROLE_RANK[targetRole] < ROLE_RANK.organizer &&
    ROLE_RANK[nextRole] < ROLE_RANK.organizer
  );
}

/** "Awa Diallo" -> "AD" */
export function initialsOf(
  user: { name?: string | null; email?: string | null } | null | undefined,
): string {
  const source = user?.name?.trim() || user?.email?.trim() || "?";
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function formatDate(value: number | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export function formatDateTime(value: number | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

const AUTH_ERROR_MESSAGES: Array<[RegExp, string]> = [
  [
    /already exists/i,
    "Un compte existe déjà avec cet e-mail. Connectez-vous plutôt avec votre mot de passe.",
  ],
  [/invalid credentials/i, "E-mail ou mot de passe incorrect."],
  [/invalid password/i, "Le mot de passe doit contenir au moins 8 caractères."],
  [
    /missing `password`/i,
    "Le mot de passe est obligatoire pour créer un compte.",
  ],
];

/** Turn the raw Convex Auth error into a message a French-speaking user understands. */
export function authErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const match = AUTH_ERROR_MESSAGES.find(([pattern]) => pattern.test(raw));
  if (match) return match[1];
  return "Une erreur est survenue. Réessayez dans quelques instants.";
}
