import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import { canAssignRole, isManager, isStaff, roleOf, sameClub } from "../lib/account";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { ROLES, ROLE_LABELS, type Role } from "./schema";

// Réexportés pour que les modules Convex n'aient qu'un seul point d'entrée pour
// savoir ce qu'un rôle autorise.
export { isManager, isStaff };

type Ctx = QueryCtx | MutationCtx;

export function roleOfUser(user: Doc<"users"> | null | undefined): Role {
  return roleOf(user);
}

export async function viewerOrNull(ctx: Ctx): Promise<Doc<"users"> | null> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  return await ctx.db.get(userId);
}

export async function requireViewer(ctx: Ctx): Promise<Doc<"users">> {
  const viewer = await viewerOrNull(ctx);
  if (!viewer) throw new ConvexError("Vous devez être connecté.");
  return viewer;
}

/** Seul un administrateur agit sur toute la plateforme et sur les rôles. */
export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const viewer = await requireViewer(ctx);
  if (roleOfUser(viewer) !== ROLES.ADMIN) {
    throw new ConvexError(
      "Cette action est réservée aux administrateurs de la plateforme.",
    );
  }
  return viewer;
}

/**
 * Administrateurs et organisateurs de tournois : les mêmes gestes (tournois,
 * gymnases, profils joueurs, annonces), mais l'organisateur reste dans son club.
 */
export async function requireManager(ctx: Ctx): Promise<Doc<"users">> {
  const viewer = await requireViewer(ctx);
  if (!isManager(viewer)) {
    throw new ConvexError(
      "Cette action est réservée aux administrateurs et aux organisateurs de tournois.",
    );
  }
  return viewer;
}

/**
 * Score entry is open to administrators, organizers and referees.
 */
export async function requireStaff(ctx: Ctx): Promise<Doc<"users">> {
  const viewer = await requireViewer(ctx);
  if (!isStaff(viewer)) {
    throw new ConvexError(
      "La saisie des scores est réservée aux arbitres et aux organisateurs.",
    );
  }
  return viewer;
}

/* -------------------------------------------------------------------------- */
/*                        Portée par club des tournois                        */
/* -------------------------------------------------------------------------- */

/**
 * Un administrateur gère tous les tournois. Un organisateur ne gère que ceux de
 * son club : c'est le club inscrit sur le tournoi qui fait foi, pas celui du
 * jour où il a été créé.
 */
export function canManageTournament(
  user: Doc<"users"> | null | undefined,
  tournament: Doc<"tournaments">,
): boolean {
  const role = roleOf(user);
  if (role === ROLES.ADMIN) return true;
  if (role !== ROLES.ORGANIZER) return false;
  return sameClub(user?.club, tournament.club);
}

/** Vérifie la portée quand le tournoi est déjà chargé. */
export function assertTournamentScope(
  user: Doc<"users">,
  tournament: Doc<"tournaments">,
): void {
  if (canManageTournament(user, tournament)) return;
  throw new ConvexError(
    tournament.club
      ? `Vous ne gérez que les tournois de votre club (celui-ci est organisé par ${tournament.club}).`
      : "Ce tournoi n'est rattaché à aucun club : seul un administrateur peut le gérer.",
  );
}

/**
 * Charge un tournoi en vérifiant que le lecteur a la main dessus. Renvoie les
 * deux documents pour que l'appelant puisse journaliser l'action.
 */
export async function requireTournamentManager(
  ctx: Ctx,
  tournamentId: Id<"tournaments">,
): Promise<{ viewer: Doc<"users">; tournament: Doc<"tournaments"> }> {
  const viewer = await requireManager(ctx);
  const tournament = await ctx.db.get(tournamentId);
  if (!tournament) throw new ConvexError("Tournoi introuvable.");
  assertTournamentScope(viewer, tournament);
  return { viewer, tournament };
}

/* -------------------------------------------------------------------------- */
/*                                  Comptes                                   */
/* -------------------------------------------------------------------------- */

/**
 * Droit de corriger le profil ou le rôle d'un compte. L'administrateur agit
 * partout ; l'organisateur crée et corrige les profils joueurs de n'importe quel
 * club, mais ne touche pas aux comptes de son niveau ou au-dessus.
 */
export function assertCanGrantRole(actor: Doc<"users">, nextRole: Role): void {
  const actorRole = roleOfUser(actor);
  if (actorRole === ROLES.ADMIN) return;
  if (actorRole !== ROLES.ORGANIZER) {
    throw new ConvexError(
      "Seuls les administrateurs et les organisateurs de tournois peuvent créer des comptes.",
    );
  }
  if (!canAssignRole(actorRole, ROLES.USER, nextRole)) {
    throw new ConvexError(
      "Un organisateur de tournois ne peut pas donner un rôle supérieur ou égal au sien.",
    );
  }
}

export function assertCanManageAccount(
  actor: Doc<"users">,
  target: Doc<"users">,
  nextRole: Role = roleOfUser(target),
): void {
  const actorRole = roleOfUser(actor);
  if (actorRole === ROLES.ADMIN) return;
  if (actorRole !== ROLES.ORGANIZER) {
    throw new ConvexError(
      "La gestion des comptes est réservée aux administrateurs et aux organisateurs de tournois.",
    );
  }
  if (!canAssignRole(actorRole, roleOfUser(target), nextRole)) {
    throw new ConvexError(
      `Un organisateur ne peut pas modifier un compte ${ROLE_LABELS[roleOfUser(target)].toLowerCase()}, ni donner un rôle supérieur au sien.`,
    );
  }
}
