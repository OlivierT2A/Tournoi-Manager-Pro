import { ConvexError, v } from "convex/values";

import { AUDIT_ACTIONS } from "../lib/audit";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { recordAudit } from "./audit";
import { canManageTournament, requireTournamentManager, requireViewer } from "./permissions";

/**
 * Annonces de tournoi.
 *
 * Un organisateur rédige un message depuis l'onglet de gestion du tournoi : il
 * apparaît immédiatement dans l'application pour les joueurs engagés, part par
 * e-mail à ceux dont l'adresse est connue, et devient une notification sur le
 * téléphone de ceux qui ont installé l'application mobile. L'envoi est confié à
 * une action de fond : l'organisateur n'attend pas que les messages partent, et
 * le résultat de l'envoi remonte dans l'interface quand il est connu.
 *
 * Chaque message laisse une ligne dans le journal des notifications du joueur
 * (`notifications`), y compris après lecture : l'historique du téléphone garde
 * ce qui a été annoncé, quand, et par qui.
 */

/** Ce qu'une action d'envoi a besoin de savoir : le message et ses destinataires. */
type EmailPayload = {
  tournamentName: string;
  title: string;
  body: string;
  authorName: string;
  emails: string[];
} | null;

/** Inscriptions visées par une annonce : les joueurs engagés, pas les curieux. */
async function engagedRegistrations(
  ctx: QueryCtx,
  tournamentId: Id<"tournaments">,
) {
  const rows = await ctx.db
    .query("registrations")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .take(500);
  return rows.filter(
    (row) => row.status === "confirmed" || row.status === "waitlist",
  );
}

/** Le lecteur est-il engagé dans ce tournoi (ou en attente de validation) ? */
async function isEngaged(
  ctx: QueryCtx,
  tournamentId: Id<"tournaments">,
  userId: Id<"users">,
): Promise<boolean> {
  const rows = await ctx.db
    .query("registrations")
    .withIndex("by_tournament_and_user", (q) =>
      q.eq("tournamentId", tournamentId).eq("userId", userId),
    )
    .take(5);
  return rows.some((row) => row.status !== "cancelled");
}

/** Les annonces d'un tournoi, telles que le lecteur a le droit de les voir. */
export const list = query({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament) return null;

    const manages = canManageTournament(viewer, tournament);
    if (!manages && !(await isEngaged(ctx, args.tournamentId, viewer._id))) {
      return [];
    }

    const rows = await ctx.db
      .query("announcements")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .order("desc")
      .take(100);

    return rows.map((row) => ({
      _id: row._id,
      title: row.title,
      body: row.body,
      authorName: row.createdByName,
      createdAt: row.createdAt,
      recipientCount: row.recipientCount,
      emailStatus: row.emailStatus,
      emailDetail: row.emailDetail ?? null,
      emailSentAt: row.emailSentAt ?? null,
      readByMe: row.readBy.includes(viewer._id),
      canManage: manages,
    }));
  },
});

/**
 * Les annonces non lues des tournois où le joueur est engagé : c'est la
 * notification « dans l'application ».
 */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_user", (q) => q.eq("userId", viewer._id))
      .take(200);
    const tournamentIds = new Set(
      registrations
        .filter((row) => row.status !== "cancelled")
        .map((row) => row.tournamentId),
    );
    if (tournamentIds.size === 0) return [];

    const result = [];
    for (const tournamentId of tournamentIds) {
      const announcements = await ctx.db
        .query("announcements")
        .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
        .order("desc")
        .take(20);
      for (const announcement of announcements) {
        result.push({
          _id: announcement._id,
          tournamentId,
          tournamentName: announcement.tournamentName,
          title: announcement.title,
          body: announcement.body,
          authorName: announcement.createdByName,
          createdAt: announcement.createdAt,
          readByMe: announcement.readBy.includes(viewer._id),
        });
      }
    }
    return result.sort((a, b) => b.createdAt - a.createdAt).slice(0, 40);
  },
});

function displayName(user: Doc<"users">): string {
  return user.name?.trim() || "Organisation";
}

/**
 * Publie une annonce pour un tournoi : les organisateurs du club du tournoi et
 * les administrateurs seulement. Les e-mails partent en arrière-plan.
 */
export const publish = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    title: v.string(),
    body: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    announcementId: Id<"announcements">;
    recipientCount: number;
  }> => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    const title = args.title.trim();
    const body = args.body.trim();
    if (title.length < 3) throw new ConvexError("Donnez un titre à l'annonce.");
    if (body.length < 3) throw new ConvexError("Écrivez le message à envoyer.");

    const registrations = await engagedRegistrations(ctx, args.tournamentId);
    const userIds = [
      ...new Set(
        registrations
          .map((registration) => registration.userId)
          .filter((id): id is Id<"users"> => Boolean(id)),
      ),
    ];

    const announcementId = await ctx.db.insert("announcements", {
      tournamentId: args.tournamentId,
      tournamentName: tournament.name,
      title,
      body,
      createdBy: viewer._id,
      createdByName: displayName(viewer),
      createdAt: Date.now(),
      recipientCount: userIds.length,
      emailStatus: "pending",
      readBy: [],
    });

    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.ANNOUNCEMENT_CREATE,
      summary: `a envoyé une annonce aux joueurs du tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: tournament._id,
      targetLabel: tournament.name,
      details: [
        { label: "Titre", value: title },
        { label: "Destinataires", value: String(userIds.length) },
      ],
    });

    // L'envoi des e-mails ne bloque pas l'organisateur : il se fait dans une
    // action de fond (elle tourne sous Node pour parler au service d'expédition
    // de la plateforme), et l'état remonte dans l'annonce.
    await ctx.scheduler.runAfter(0, internal.email.sendEmails, {
      announcementId,
    });

    // Le journal des notifications de chaque joueur, et l'alerte sur son
    // téléphone quand il a installé l'application mobile.
    await ctx.scheduler.runAfter(0, internal.push.dispatch, {
      userIds,
      kind: "announcement",
      title,
      body,
      tournamentId: tournament._id,
      tournamentName: tournament.name,
      announcementId,
      authorName: displayName(viewer),
    });

    return { announcementId, recipientCount: userIds.length };
  },
});

/** Marque une annonce comme lue par le joueur connecté. */
export const markRead = mutation({
  args: { announcementId: v.id("announcements") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const announcement = await ctx.db.get(args.announcementId);
    if (!announcement) return null;
    if (!announcement.readBy.includes(viewer._id)) {
      await ctx.db.patch(args.announcementId, {
        readBy: [...announcement.readBy, viewer._id],
      });
    }
    // La ligne correspondante du journal du joueur suit : une annonce lue sur
    // la page du tournoi ne doit pas rester « non lue » dans son téléphone.
    await markJournalRows(
      ctx,
      viewer._id,
      await ctx.db
        .query("notifications")
        .withIndex("by_announcement", (q) =>
          q.eq("announcementId", args.announcementId),
        )
        .take(500),
    );
    return args.announcementId;
  },
});

/* -------------------------------------------------------------------------- */
/*                    Journal et historique des notifications                 */
/* -------------------------------------------------------------------------- */

/** Date de lecture sur les lignes du journal du joueur qui ne l'ont pas encore. */
async function markJournalRows(
  ctx: MutationCtx,
  userId: Id<"users">,
  rows: Doc<"notifications">[],
) {
  const now = Date.now();
  for (const row of rows) {
    if (row.userId !== userId || row.readAt !== undefined) continue;
    await ctx.db.patch(row._id, { readAt: now });
  }
}

/**
 * L'historique des notifications du joueur connecté : tout ce qui lui a été
 * signalé — annonces de l'organisation, décision sur son inscription, score
 * qui l'attend — lu ou non. C'est ce que l'application mobile affiche, et ce
 * qui permet de retrouver une note parcourue trop vite.
 */
export const history = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const limit = Math.min(Math.max(Math.round(args.limit ?? 60), 1), 200);
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user_and_created", (q) => q.eq("userId", viewer._id))
      .order("desc")
      .take(200);

    const unreadCount = rows.filter((row) => row.readAt === undefined).length;

    return {
      unreadCount,
      total: rows.length,
      items: rows.slice(0, limit).map((row) => ({
        _id: row._id,
        kind: row.kind,
        title: row.title,
        body: row.body,
        tournamentId: row.tournamentId ?? null,
        tournamentName: row.tournamentName ?? null,
        authorName: row.authorName ?? null,
        createdAt: row.createdAt,
        readAt: row.readAt ?? null,
        delivery: row.pushStatus,
        deliveryDetail: row.pushDetail ?? null,
      })),
    };
  },
});

/** Marque une notification de l'historique comme lue. */
export const markNotificationRead = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const notification = await ctx.db.get(args.notificationId);
    if (!notification || notification.userId !== viewer._id) {
      throw new ConvexError("Notification introuvable.");
    }
    if (notification.readAt === undefined) {
      await ctx.db.patch(notification._id, { readAt: Date.now() });
    }
    if (notification.announcementId) {
      const announcement = await ctx.db.get(notification.announcementId);
      if (announcement && !announcement.readBy.includes(viewer._id)) {
        await ctx.db.patch(announcement._id, {
          readBy: [...announcement.readBy, viewer._id],
        });
      }
    }
    return notification._id;
  },
});

/** Tout marquer comme lu depuis le téléphone : le compteur revient à zéro. */
export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user_and_created", (q) => q.eq("userId", viewer._id))
      .order("desc")
      .take(200);
    const unread = rows.filter((row) => row.readAt === undefined);
    await markJournalRows(ctx, viewer._id, unread);

    const announcementIds = [
      ...new Set(
        unread
          .map((row) => row.announcementId)
          .filter((id): id is Id<"announcements"> => Boolean(id)),
      ),
    ];
    for (const announcementId of announcementIds) {
      const announcement = await ctx.db.get(announcementId);
      if (!announcement || announcement.readBy.includes(viewer._id)) continue;
      await ctx.db.patch(announcementId, {
        readBy: [...announcement.readBy, viewer._id],
      });
    }
    return unread.length;
  },
});

/* -------------------------------------------------------------------------- */
/*                            Notification par e-mail                         */
/* -------------------------------------------------------------------------- */

/**
 * Destinataires et contenu à envoyer. Réservé au serveur : l'action de fond
 * passe par ici pour récupérer les adresses au moment de l'envoi.
 */
export const emailPayload = internalQuery({
  args: { announcementId: v.id("announcements") },
  handler: async (ctx, args): Promise<EmailPayload> => {
    const announcement = await ctx.db.get(args.announcementId);
    if (!announcement) return null;
    // Deux passages sur la même annonce (relance, doublon) n'envoient rien.
    if (announcement.emailStatus !== "pending") return null;

    const registrations = await engagedRegistrations(
      ctx,
      announcement.tournamentId,
    );
    const emails: string[] = [];
    for (const registration of registrations) {
      if (!registration.userId) continue;
      const user = await ctx.db.get(registration.userId);
      const email = user?.email?.trim();
      if (email && email.includes("@") && !email.endsWith("@cbab.local")) {
        emails.push(email);
      }
    }
    return {
      tournamentName: announcement.tournamentName,
      title: announcement.title,
      body: announcement.body,
      authorName: announcement.createdByName,
      emails: [...new Set(emails)],
    };
  },
});

export const setEmailStatus = internalMutation({
  args: {
    announcementId: v.id("announcements"),
    status: v.union(
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.announcementId, {
      emailStatus: args.status,
      emailDetail: args.detail,
      emailSentAt: Date.now(),
    });
  },
});


