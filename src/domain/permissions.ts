import type { Role } from "./types";

/** Administrateur et organisateur : les gestes d'organisation. */
export function isManager(role: Role): boolean {
  return role === "admin" || role === "organizer";
}

/** Saisie des scores : arbitres compris. */
export function isStaff(role: Role): boolean {
  return role === "admin" || role === "organizer" || role === "referee";
}

/** Un organisateur ne gère que les tournois de son club. */
export function canManageTournament(
  viewer: { role: Role; clubId: string | null },
  tournamentClubId: string | null,
): boolean {
  if (viewer.role === "admin") return true;
  if (viewer.role !== "organizer") return false;
  if (!tournamentClubId) return false;
  return viewer.clubId === tournamentClubId;
}

/**
 * Saisie d'un score ou démarrage d'un match : réservé aux rôles de terrain,
 * et au club du tournoi pour un arbitre ou un organisateur non administrateur.
 */
export function canScoreTournament(
  viewer: { role: Role; clubId: string | null },
  tournamentClubId: string | null,
): boolean {
  if (viewer.role === "admin") return true;
  if (!tournamentClubId) return false;
  if (viewer.role !== "organizer" && viewer.role !== "referee") return false;
  return viewer.clubId === tournamentClubId;
}

/** Personne ne donne un rôle supérieur ou égal au sien, sauf l'administrateur. */
export function canAssignRole(actor: Role, target: Role): boolean {
  if (actor === "admin") return true;
  if (actor !== "organizer") return false;
  return target === "player" || target === "referee";
}

export const FORBIDDEN = "Vous n'avez pas les droits pour cette action.";
