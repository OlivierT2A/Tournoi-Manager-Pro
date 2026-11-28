import { ConvexError, v } from "convex/values";
import { AUDIT_ACTIONS } from "../lib/audit";
import { recordAudit } from "./audit";
import { deleteUser } from "./erasure";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireAdmin, requireTournamentManager, roleOfUser } from "./permissions";
import { ROLES } from "./schema";

/**
 * Purge des données : la suppression définitive, à l'unité ou en masse.
 *
 * Trois ensembles sont purgeables, chacun avec sa cascade :
 *
 *  - **Tournoi** : matchs, équipes, inscriptions, annonces et notifications du
 *    tournoi partent avec lui. Le journal d'audit, lui, reste : c'est lui qui
 *    se souvient de ce qui a été fait.
 *  - **Gymnase** : le gymnase disparaît, et les tournois qui le référencent
 *    perdent seulement le lien — leur fiche n'est jamais modifiée ailleurs.
 *  - **Membre** : le compte, ses identifiants de connexion, ses appareils, son
 *    journal de notifications et **toutes ses inscriptions** sont supprimés ;
 *    les équipes qui ne tiennent plus sont dissoutes. Contrairement à
 *    l'anonymisation (qui garde l'historique), la purge troue les tableaux :
 *    elle est donc le geste à faire quand les tournois concernés partent aussi.
 *
 * Deux garde-fous, côté serveur : seuls les administrateurs purgent, et
 * **aucun compte administrateur — ni le vôtre — n'est jamais purgé**.
 *
 * La purge en masse traite un lot à la fois et renvoie `remaining` : l'interface
 * rappelle la mutation jusqu'à zéro, ce qui garde chaque appel bien dans les
 * limites d'une transaction Convex.
 */

/** Fenêtre de lecture/écriture : largement sous les limites d'une transaction. */
const PAGE = 200;
/** Nombre d'objets traités par appel pour les purges en masse. */
const TOURNAMENT_BATCH = 3;
const VENUE_BATCH = 10;
const MEMBER_BATCH = 5;

type Ctx = QueryCtx | MutationCtx;

/* -------------------------------------------------------------------------- */
/*                              Parcours paginés                              */
/* -------------------------------------------------------------------------- */

/*
 * Les compteurs parcourent une table du plus ancien au plus récent en se
 * repoussant le curseur d'horodatage : à la différence d'un `take` répété, on
 * avance vraiment, même sans index.
 */
async function countTournaments(ctx: Ctx): Promise<number> {
  let total = 0;
  let cursor = -1;
  for (;;) {
    const page = await ctx.db
      .query("tournaments")
      .filter((q) => q.gt(q.field("_creationTime"), cursor))
      .take(PAGE);
    if (page.length === 0) break;
    cursor = page[page.length - 1]._creationTime;
    total += page.length;
    if (page.length < PAGE) break;
  }
  return total;
}

async function countVenues(ctx: Ctx): Promise<number> {
  let total = 0;
  let cursor = -1;
  for (;;) {
    const page = await ctx.db
      .query("venues")
      .filter((q) => q.gt(q.field("_creationTime"), cursor))
      .take(PAGE);
    if (page.length === 0) break;
    cursor = page[page.length - 1]._creationTime;
    total += page.length;
    if (page.length < PAGE) break;
  }
  return total;
}

/** Un compte est épargné s'il est à vous ou s'il porte le rôle administrateur. */
function isProtected(user: Doc<"users">, actorId: Id<"users">): boolean {
  return user._id === actorId || roleOfUser(user) === ROLES.ADMIN;
}

async function countPurgeableMembers(
  ctx: Ctx,
  actorId: Id<"users">,
): Promise<number> {
  let total = 0;
  let cursor = -1;
  for (;;) {
    const page = await ctx.db
      .query("users")
      .filter((q) => q.gt(q.field("_creationTime"), cursor))
      .take(PAGE);
    if (page.length === 0) break;
    cursor = page[page.length - 1]._creationTime;
    for (const user of page) {
      if (!isProtected(user, actorId)) total += 1;
    }
    if (page.length < PAGE) break;
  }
  return total;
}

/** Les `limit` prochains comptes purgeables, du plus ancien au plus récent. */
async function nextPurgeableMembers(
  ctx: Ctx,
  actorId: Id<"users">,
  limit: number,
): Promise<Doc<"users">[]> {
  const targets: Doc<"users">[] = [];
  let cursor = -1;
  for (;;) {
    const page = await ctx.db
      .query("users")
      .filter((q) => q.gt(q.field("_creationTime"), cursor))
      .take(PAGE);
    if (page.length === 0) break;
    cursor = page[page.length - 1]._creationTime;
    for (const user of page) {
      if (isProtected(user, actorId)) continue;
      targets.push(user);
      if (targets.length >= limit) return targets;
    }
    if (page.length < PAGE) break;
  }
  return targets;
}

/* -------------------------------------------------------------------------- */
/*                                 Cascades                                    */
/* -------------------------------------------------------------------------- */

export type TournamentCascade = {
  matches: number;
  entries: number;
  registrations: number;
  announcements: number;
  notifications: number;
  challenges: number;
};

/**
 * Clôt les défis d'une équipe éphémère de championnat : les défis en attente
 * sont annulés et l'équipe d'en face repasse en attente d'un adversaire.
 */
async function clearLeagueChallenges(
  ctx: MutationCtx,
  entryId: Id<"entries">,
): Promise<number> {
  let removed = 0;
  for (const [index, field, otherField] of [
    ["by_challenger", "challengerEntry", "opponentEntry"],
    ["by_opponent", "opponentEntry", "challengerEntry"],
  ] as const) {
    for (;;) {
      const page = await ctx.db
        .query("leagueChallenges")
        .withIndex(index, (q) => q.eq(field, entryId))
        .take(PAGE);
      for (const row of page) {
        if (row.status === "pending") {
          const other = await ctx.db.get(row[otherField]);
          if (other && other.leagueStatus === "challenged") {
            await ctx.db.patch(other._id, { leagueStatus: "waiting" });
          }
        }
        await ctx.db.delete(row._id);
        removed += 1;
      }
      if (page.length < PAGE) break;
    }
  }
  return removed;
}

/**
 * Supprime un tournoi et tout ce qui en dépend. Chaque table est vidée fenêtre
 * par fenêtre : on supprime au fur et à mesure, la fenêtre avance toute seule.
 */
async function purgeTournamentCascade(
  ctx: MutationCtx,
  tournamentId: Id<"tournaments">,
): Promise<TournamentCascade> {
  const counts: TournamentCascade = {
    matches: 0,
    entries: 0,
    registrations: 0,
    announcements: 0,
    notifications: 0,
    challenges: 0,
  };

  // Les défis d'abord : ils pointent vers les équipes éphémères.
  for (;;) {
    const page = await ctx.db
      .query("leagueChallenges")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
      .take(PAGE);
    for (const row of page) {
      await ctx.db.delete(row._id);
      counts.challenges += 1;
    }
    if (page.length < PAGE) break;
  }

  for (;;) {
    const page = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
      .take(PAGE);
    for (const row of page) {
      await ctx.db.delete(row._id);
      counts.matches += 1;
    }
    if (page.length < PAGE) break;
  }

  for (;;) {
    const page = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
      .take(PAGE);
    for (const row of page) {
      await ctx.db.delete(row._id);
      counts.entries += 1;
    }
    if (page.length < PAGE) break;
  }

  for (;;) {
    const page = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
      .take(PAGE);
    for (const row of page) {
      await ctx.db.delete(row._id);
      counts.registrations += 1;
    }
    if (page.length < PAGE) break;
  }

  // Les annonces n'ont plus de destinataires : elles partent, notifications
  // système comprises (indexées par tournoi).
  for (;;) {
    const page = await ctx.db
      .query("announcements")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
      .take(PAGE);
    for (const row of page) {
      await ctx.db.delete(row._id);
      counts.announcements += 1;
    }
    if (page.length < PAGE) break;
  }

  for (;;) {
    const page = await ctx.db
      .query("notifications")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
      .take(PAGE);
    for (const row of page) {
      await ctx.db.delete(row._id);
      counts.notifications += 1;
    }
    if (page.length < PAGE) break;
  }

  await ctx.db.delete(tournamentId);
  return counts;
}

/** Supprime un gymnase et détache les tournois qui le référencent. */
async function purgeVenueCascade(
  ctx: MutationCtx,
  venueId: Id<"venues">,
): Promise<number> {
  let unlinked = 0;
  for (;;) {
    const page = await ctx.db
      .query("tournaments")
      .withIndex("by_venue", (q) => q.eq("venueId", venueId))
      .take(PAGE);
    for (const row of page) {
      await ctx.db.patch(row._id, { venueId: undefined });
      unlinked += 1;
    }
    if (page.length < PAGE) break;
  }
  await ctx.db.delete(venueId);
  return unlinked;
}

/** Libellé d'un compte pour le journal : jamais l'e-mail. */
function memberLabel(user: Doc<"users">): string {
  return user.name?.trim() || user.alias?.trim() || "Compte du registre";
}

/**
 * Supprime un compte et toutes ses inscriptions : les équipes qui ne tiennent
 * plus sont dissoutes (ou retouchées), puis le compte part — identifiants,
 * appareils, notifications de l'appareil et fiche, comme pour l'effacement.
 */
async function purgeMemberCascade(
  ctx: MutationCtx,
  target: Doc<"users">,
): Promise<{ registrations: number; entries: number }> {
  // 1. Les inscriptions du compte, groupées par tournoi.
  const byTournament = new Map<Id<"tournaments">, Set<Id<"registrations">>>();
  let registrations = 0;
  for (;;) {
    const page = await ctx.db
      .query("registrations")
      .withIndex("by_user", (q) => q.eq("userId", target._id))
      .take(PAGE);
    for (const row of page) {
      const set = byTournament.get(row.tournamentId) ?? new Set();
      set.add(row._id);
      byTournament.set(row.tournamentId, set);
      await ctx.db.delete(row._id);
      registrations += 1;
    }
    if (page.length < PAGE) break;
  }

  // 2. Les équipes qui perdaient un membre : on retire l'inscription de la
  //    composition, et on dissout l'équipe s'il ne reste personne.
  let entries = 0;
  for (const [tournamentId, doomed] of byTournament) {
    const rows = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
      .take(500);
    for (const entry of rows) {
      if (!entry.members.some((member) => doomed.has(member))) continue;
      // Une équipe éphémère de championnat ne survit pas au départ d'un joueur :
      // elle est dissoute, avec ses défis.
      if (entry.leagueDiscipline !== undefined) {
        await ctx.db.delete(entry._id);
        await clearLeagueChallenges(ctx, entry._id);
        entries += 1;
        continue;
      }
      const members = entry.members.filter((member) => !doomed.has(member));
      if (members.length === 0) {
        await ctx.db.delete(entry._id);
        entries += 1;
      } else {
        await ctx.db.patch(entry._id, { members });
      }
    }
  }

  // 3. Le compte : identifiants et sessions, appareils et notifications, puis
  //    la fiche elle-même. Rien ne reste de connectable.
  await deleteUser(ctx, target._id);
  return { registrations, entries };
}

/* -------------------------------------------------------------------------- */
/*                                  Compteurs                                  */
/* -------------------------------------------------------------------------- */

/** Combien d'objets chaque purge en masse supprimerait. Réservé aux admin. */
export const counts = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdmin(ctx);
    return {
      tournaments: await countTournaments(ctx),
      venues: await countVenues(ctx),
      members: await countPurgeableMembers(ctx, actor._id),
    };
  },
});

/* -------------------------------------------------------------------------- */
/*                              Purges unitaires                               */
/* -------------------------------------------------------------------------- */

/** Purge complète d'un tournoi. Le même geste que la suppression, en plus complet. */
export const purgeTournament = mutation({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    const counts = await purgeTournamentCascade(ctx, args.tournamentId);
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.TOURNAMENT_DELETE,
      summary: `a purgé le tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: args.tournamentId,
      targetLabel: tournament.name,
      details: [
        { label: "Matchs", value: String(counts.matches) },
        { label: "Inscriptions", value: String(counts.registrations) },
        { label: "Annonces", value: String(counts.announcements) },
        { label: "Notifications", value: String(counts.notifications) },
      ],
    });
    return counts;
  },
});

/** Purge d'un gymnase. Les tournois qui le référencent perdent seulement le lien. */
export const purgeVenue = mutation({
  args: { venueId: v.id("venues") },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const venue = await ctx.db.get(args.venueId);
    if (!venue) throw new ConvexError("Gymnase introuvable.");
    const unlinked = await purgeVenueCascade(ctx, args.venueId);
    await recordAudit(ctx, {
      actor,
      action: AUDIT_ACTIONS.VENUE_DELETE,
      summary: `a purgé le gymnase ${venue.name}`,
      targetType: "venue",
      targetId: args.venueId,
      targetLabel: venue.name,
      details: [{ label: "Tournois détachés", value: String(unlinked) }],
    });
    return { unlinked };
  },
});

/**
 * Purge d'un compte, inscriptions comprises. Refusée sur votre propre compte
 * et sur tout compte administrateur : les protections tiennent côté serveur,
 * l'interface ne fait que les épargner à l'affichage.
 */
export const purgeMember = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) return { registrations: 0, entries: 0 };
    if (target._id === actor._id) {
      throw new ConvexError("Vous ne pouvez pas purger votre propre compte.");
    }
    if (roleOfUser(target) === ROLES.ADMIN) {
      throw new ConvexError(
        "Les comptes administrateurs sont protégés : purge refusée.",
      );
    }

    const label = memberLabel(target);
    const result = await purgeMemberCascade(ctx, target);
    await recordAudit(ctx, {
      actor,
      action: AUDIT_ACTIONS.ACCOUNT_DELETE,
      summary: `a purgé le compte de ${label} (inscriptions comprises)`,
      targetType: "user",
      targetId: args.userId,
      targetLabel: label,
      details: [
        { label: "Inscriptions retirées", value: String(result.registrations) },
        { label: "Équipes dissoutes", value: String(result.entries) },
      ],
    });
    return result;
  },
});

/* -------------------------------------------------------------------------- */
/*                             Purges en masse                                 */
/* -------------------------------------------------------------------------- */

/**
 * Lot de tournois purgeables. Retourne `remaining` : l'interface recommence
 * tant qu'il n'est pas à zéro.
 */
export const purgeAllTournaments = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdmin(ctx);
    let purged = 0;
    const names: string[] = [];
    while (purged < TOURNAMENT_BATCH) {
      const next = await ctx.db.query("tournaments").order("asc").first();
      if (!next) break;
      const counts = await purgeTournamentCascade(ctx, next._id);
      names.push(next.name);
      purged += 1;
      await recordAudit(ctx, {
        actor,
        action: AUDIT_ACTIONS.TOURNAMENT_DELETE,
        summary: `a purgé le tournoi ${next.name} (purge en masse)`,
        targetType: "tournament",
        targetId: next._id,
        targetLabel: next.name,
        details: [
          { label: "Matchs", value: String(counts.matches) },
          { label: "Inscriptions", value: String(counts.registrations) },
        ],
      });
    }
    return { purged, remaining: await countTournaments(ctx), names };
  },
});

/** Lot de gymnases purgeables, tournois détachés au passage. */
export const purgeAllVenues = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdmin(ctx);
    let purged = 0;
    let unlinked = 0;
    const names: string[] = [];
    while (purged < VENUE_BATCH) {
      const next = await ctx.db.query("venues").order("asc").first();
      if (!next) break;
      unlinked += await purgeVenueCascade(ctx, next._id);
      names.push(next.name);
      purged += 1;
      await recordAudit(ctx, {
        actor,
        action: AUDIT_ACTIONS.VENUE_DELETE,
        summary: `a purgé le gymnase ${next.name} (purge en masse)`,
        targetType: "venue",
        targetId: next._id,
        targetLabel: next.name,
      });
    }
    return { purged, unlinked, remaining: await countVenues(ctx), names };
  },
});

/**
 * Lot de comptes purgeables, inscriptions comprises. Les comptes
 * administrateurs et le vôtre sont sautés à la lecture : ils ne partent jamais.
 */
export const purgeAllMembers = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdmin(ctx);
    const targets = await nextPurgeableMembers(ctx, actor._id, MEMBER_BATCH);
    let registrations = 0;
    let entries = 0;
    for (const target of targets) {
      const label = memberLabel(target);
      const result = await purgeMemberCascade(ctx, target);
      registrations += result.registrations;
      entries += result.entries;
      await recordAudit(ctx, {
        actor,
        action: AUDIT_ACTIONS.ACCOUNT_DELETE,
        summary: `a purgé le compte de ${label} (purge en masse)`,
        targetType: "user",
        targetId: target._id,
        targetLabel: label,
        details: [
          { label: "Inscriptions retirées", value: String(result.registrations) },
          { label: "Équipes dissoutes", value: String(result.entries) },
        ],
      });
    }
    return {
      purged: targets.length,
      registrations,
      entries,
      remaining: await countPurgeableMembers(ctx, actor._id),
    };
  },
});
