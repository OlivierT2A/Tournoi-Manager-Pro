import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { requireViewer } from "./permissions";
import {
  notificationKindValidator,
  pushStatusValidator,
  type NotificationKind,
} from "./schema";

/**
 * Notifications du téléphone.
 *
 * Deux pièces : le registre des appareils (`pushTokens`) et le journal des
 * notifications (`notifications`). Le journal fait foi — l'application mobile
 * affiche tous les messages qu'il contient, lus ou non, pour qu'un joueur qui a
 * parcouru une note trop vite puisse la retrouver. L'envoi sur le téléphone est
 * un confort supplémentaire : il passe par le service d'Expo, à partir du jeton
 * de l'appareil, et son résultat est écrit sur la ligne du journal.
 *
 * Rien ici ne dépend de l'exécution : les modules métier (annonces,
 * inscriptions, scores) se contentent de programmer `push.dispatch`, qui crée
 * les lignes et déclenche l'envoi en arrière-plan. L'organisateur n'attend
 * jamais le réseau.
 */

const EXPO_PUSH_ENDPOINT = "https://exp.host/--/api/v2/push/send";

/** Un envoi doit rester sous la centaine de messages par requête (limite Expo). */
const EXPO_BATCH_SIZE = 100;

/* -------------------------------------------------------------------------- */
/*                          Appareils du joueur                               */
/* -------------------------------------------------------------------------- */

/**
 * Déclare (ou remet à jour) l'appareil depuis lequel le joueur vient d'ouvrir
 * l'application. Un même téléphone peut changer de compte : le jeton est la clé
 * d'unicité, il est donc rattaché au dernier utilisateur connecté dessus.
 */
export const registerDevice = mutation({
  args: {
    token: v.string(),
    platform: v.union(v.literal("ios"), v.literal("android")),
    /**
     * Choix du joueur pour cet appareil. Absent au lancement de l'application :
     * on conserve alors la préférence déjà enregistrée, pour ne pas rallumer
     * des alertes qu'il a coupées.
     */
    enabled: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const token = args.token.trim();
    if (token.length < 8) {
      throw new ConvexError("Jeton de notification invalide.");
    }

    const existing = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("token", token))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        userId: viewer._id,
        platform: args.platform,
        notificationsEnabled:
          args.enabled ?? existing.notificationsEnabled,
        updatedAt: Date.now(),
      });
      return existing._id;
    }

    return await ctx.db.insert("pushTokens", {
      userId: viewer._id,
      token,
      platform: args.platform,
      notificationsEnabled: args.enabled ?? true,
      updatedAt: Date.now(),
    });
  },
});

/** Retire un appareil du registre : le joueur s'est déconnecté ou a refusé. */
export const unregisterDevice = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const devices = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("token", args.token.trim()))
      .take(5);
    let removed = 0;
    for (const device of devices) {
      if (device.userId !== viewer._id) continue;
      await ctx.db.delete(device._id);
      removed += 1;
    }
    return removed;
  },
});

/**
 * État de l'appareil courant et nombre d'appareils joignables sur le compte.
 * Le téléphone présente son propre jeton : il n'est donc jamais renvoyé par le
 * serveur, et un appareil ne peut pas lire le réglage d'un autre.
 */
export const myDevice = query({
  args: { token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const devices = await ctx.db
      .query("pushTokens")
      .withIndex("by_user", (q) => q.eq("userId", viewer._id))
      .take(20);
    const token = args.token?.trim();
    const current = token
      ? devices.find((device) => device.token === token)
      : undefined;
    return {
      deviceCount: devices.length,
      enabledDeviceCount: devices.filter((device) => device.notificationsEnabled)
        .length,
      current: current
        ? {
            platform: current.platform,
            notificationsEnabled: current.notificationsEnabled,
            updatedAt: current.updatedAt,
          }
        : null,
    };
  },
});

/* -------------------------------------------------------------------------- */
/*                     Écriture du journal et envoi                           */
/* -------------------------------------------------------------------------- */

type NotificationContent = {
  kind: NotificationKind;
  title: string;
  body: string;
  tournamentId?: Id<"tournaments">;
  tournamentName?: string;
  announcementId?: Id<"announcements">;
  authorName?: string;
};

/**
 * Écrit une ligne de journal par destinataire puis programme l'envoi. Les
 * comptes effacés (anonymisés) sont ignorés : on ne réveille pas un téléphone
 * pour un joueur qui a demandé la suppression de ses données.
 */
async function insertNotifications(
  ctx: MutationCtx,
  recipients: Id<"users">[],
  content: NotificationContent,
): Promise<Id<"notifications">[]> {
  const now = Date.now();
  const ids: Id<"notifications">[] = [];
  for (const userId of [...new Set(recipients)]) {
    const user = await ctx.db.get(userId);
    if (!user || user.anonymizedAt) continue;
    const id = await ctx.db.insert("notifications", {
      userId,
      kind: content.kind,
      title: content.title,
      body: content.body,
      tournamentId: content.tournamentId,
      tournamentName: content.tournamentName,
      announcementId: content.announcementId,
      authorName: content.authorName,
      createdAt: now,
      pushStatus: "pending",
    });
    ids.push(id);
  }
  if (ids.length > 0) {
    await ctx.scheduler.runAfter(0, internal.push.send, {
      notificationIds: ids,
    });
  }
  return ids;
}

/**
 * Point d'entrée des autres modules : « prévenez ces joueurs ». Appelé depuis
 * une mutation de fond (`ctx.scheduler.runAfter`), jamais directement par un
 * client — le contenu est donc entièrement décidé côté serveur.
 */
export const dispatch = internalMutation({
  args: {
    userIds: v.array(v.id("users")),
    kind: notificationKindValidator,
    title: v.string(),
    body: v.string(),
    tournamentId: v.optional(v.id("tournaments")),
    tournamentName: v.optional(v.string()),
    announcementId: v.optional(v.id("announcements")),
    authorName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const ids = await insertNotifications(ctx, args.userIds, {
      kind: args.kind,
      title: args.title,
      body: args.body,
      tournamentId: args.tournamentId,
      tournamentName: args.tournamentName,
      announcementId: args.announcementId,
      authorName: args.authorName,
    });
    return ids.length;
  },
});

/** Comptes rattachés aux équipes d'une rencontre, côté par côté. */
async function matchSides(
  ctx: MutationCtx,
  match: Doc<"matches">,
): Promise<{ A: Id<"users">[]; B: Id<"users">[] }> {
  const sides: { A: Id<"users">[]; B: Id<"users">[] } = { A: [], B: [] };
  for (const side of ["A", "B"] as const) {
    const entryId = side === "A" ? match.entryA : match.entryB;
    if (!entryId) continue;
    const entry = await ctx.db.get(entryId);
    if (!entry) continue;
    for (const memberId of entry.members) {
      const registration = await ctx.db.get(memberId);
      if (!registration?.userId || registration.status !== "confirmed") continue;
      sides[side].push(registration.userId);
    }
  }
  return sides;
}

/**
 * Prévient le camp d'en face qu'un score attend sa validation. Le joueur qui
 * vient de saisir le score et son partenaire ne reçoivent rien : ce n'est pas
 * leur tour d'agir.
 */
export const notifyOpposingSide = internalMutation({
  args: {
    matchId: v.id("matches"),
    actorId: v.id("users"),
    title: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const match = await ctx.db.get(args.matchId);
    if (!match) return 0;
    const sides = await matchSides(ctx, match);
    const actorSide = sides.A.includes(args.actorId)
      ? "A"
      : sides.B.includes(args.actorId)
        ? "B"
        : null;
    if (!actorSide) return 0;
    const recipients = actorSide === "A" ? sides.B : sides.A;
    if (recipients.length === 0) return 0;

    const tournament = await ctx.db.get(match.tournamentId);
    const ids = await insertNotifications(ctx, recipients, {
      kind: "match",
      title: args.title,
      body: args.body,
      tournamentId: match.tournamentId,
      tournamentName: tournament?.name ?? match.label,
    });
    return ids.length;
  },
});

/* -------------------------------------------------------------------------- */
/*                              Envoi sur mobile                              */
/* -------------------------------------------------------------------------- */

type DeliveryRow = {
  _id: Id<"notifications">;
  title: string;
  body: string;
  kind: NotificationKind;
  tournamentId: Id<"tournaments"> | null;
  announcementId: Id<"announcements"> | null;
  tokens: Array<{
    deviceId: Id<"pushTokens">;
    token: string;
    platform: "ios" | "android";
  }>;
};

/** Destinataires et appareils joignables pour un lot de notifications. */
export const pendingDeliveries = internalQuery({
  args: { notificationIds: v.array(v.id("notifications")) },
  handler: async (ctx, args): Promise<DeliveryRow[]> => {
    const rows: DeliveryRow[] = [];
    for (const id of args.notificationIds) {
      const notification = await ctx.db.get(id);
      if (!notification || notification.pushStatus !== "pending") continue;
      const devices = await ctx.db
        .query("pushTokens")
        .withIndex("by_user", (q) => q.eq("userId", notification.userId))
        .take(20);
      rows.push({
        _id: notification._id,
        title: notification.title,
        body: notification.body,
        kind: notification.kind,
        tournamentId: notification.tournamentId ?? null,
        announcementId: notification.announcementId ?? null,
        tokens: devices
          .filter((device) => device.notificationsEnabled)
          .map((device) => ({
            deviceId: device._id,
            token: device.token,
            platform: device.platform,
          })),
      });
    }
    return rows;
  },
});

type ExpoTicket =
  | { status: "ok"; id?: string }
  | { status: "error"; message?: string; details?: { error?: string } };

type ExpoResponse = {
  data?: ExpoTicket[];
  errors?: Array<{ message?: string }>;
};

/** Un envoi réussi par appareil vaut un « envoyé » pour la notification. */
function mergeStatus(
  current: PushStatusValue | undefined,
  next: PushStatusValue,
): PushStatusValue {
  const rank: Record<PushStatusValue, number> = {
    sent: 3,
    failed: 2,
    skipped: 1,
    pending: 0,
  };
  if (!current) return next;
  return rank[next] > rank[current] ? next : current;
}

type PushStatusValue = "pending" | "sent" | "skipped" | "failed";

async function postToExpo(
  messages: unknown[],
): Promise<{ tickets: ExpoTicket[]; error?: string }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  // Facultatif : le jeton d'accès Expo n'est requis que pour renforcer la
  // sécurité des envois. Sans lui, le service accepte la requête.
  const accessToken = process.env.EXPO_ACCESS_TOKEN;
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  try {
    const response = await fetch(EXPO_PUSH_ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify(messages),
    });
    const payload = (await response.json()) as ExpoResponse;
    if (!response.ok) {
      return {
        tickets: [],
        error:
          payload?.errors?.[0]?.message ??
          `Service de notification indisponible (${response.status}).`,
      };
    }
    return { tickets: Array.isArray(payload.data) ? payload.data : [] };
  } catch (error) {
    return {
      tickets: [],
      error:
        error instanceof Error
          ? error.message
          : "Service de notification injoignable.",
    };
  }
}

/**
 * Envoi d'un lot de notifications sur les appareils de leurs destinataires.
 * Action de fond : elle appelle le service d'Expo et reporte le résultat sur
 * chaque ligne du journal. Un appareil qui n'existe plus est retiré du registre
 * plutôt que d'être relancé indéfiniment.
 */
export const send = internalAction({
  args: { notificationIds: v.array(v.id("notifications")) },
  handler: async (ctx, args) => {
    const deliveries = await ctx.runQuery(internal.push.pendingDeliveries, {
      notificationIds: args.notificationIds,
    });
    if (deliveries.length === 0) return;

    const results = new Map<
      Id<"notifications">,
      { status: PushStatusValue; detail?: string }
    >();
    const deadDeviceIds: Id<"pushTokens">[] = [];
    const messages: Array<{
      to: string;
      title: string;
      body: string;
      sound: "default";
      priority: "high";
      data: Record<string, string>;
      deviceId: Id<"pushTokens">;
      notificationId: Id<"notifications">;
    }> = [];

    for (const delivery of deliveries) {
      if (delivery.tokens.length === 0) {
        results.set(delivery._id, {
          status: "skipped",
          detail:
            "Aucun appareil joignable : activez les notifications depuis l'application mobile.",
        });
        continue;
      }
      for (const device of delivery.tokens) {
        messages.push({
          to: device.token,
          title: delivery.title,
          body: delivery.body,
          sound: "default",
          priority: "high",
          data: {
            notificationId: delivery._id,
            kind: delivery.kind,
            ...(delivery.tournamentId
              ? { tournamentId: delivery.tournamentId }
              : {}),
          },
          deviceId: device.deviceId,
          notificationId: delivery._id,
        });
      }
    }

    for (let index = 0; index < messages.length; index += EXPO_BATCH_SIZE) {
      const chunk = messages.slice(index, index + EXPO_BATCH_SIZE);
      const { tickets, error } = await postToExpo(
        chunk.map(({ to, title, body, sound, priority, data }) => ({
          to,
          title,
          body,
          sound,
          priority,
          data,
        })),
      );

      chunk.forEach((message, position) => {
        const ticket = tickets[position];
        const previous = results.get(message.notificationId);
        if (ticket?.status === "ok") {
          results.set(message.notificationId, {
            status: mergeStatus(previous?.status, "sent"),
            detail: undefined,
          });
          return;
        }
        const failure = ticket?.details?.error;
        if (failure === "DeviceNotRegistered") {
          deadDeviceIds.push(message.deviceId);
        }
        results.set(message.notificationId, {
          status: mergeStatus(previous?.status, "failed"),
          detail:
            error ??
            ticket?.message ??
            (failure === "DeviceNotRegistered"
              ? "Application désinstallée sur cet appareil."
              : "Envoi impossible."),
        });
      });
    }

    await ctx.runMutation(internal.push.recordPushResults, {
      results: [...results].map(([notificationId, result]) => ({
        notificationId,
        status: result.status,
        detail: result.detail,
      })),
      deadDeviceIds: [...new Set(deadDeviceIds)],
    });
  },
});

/** Report de l'envoi sur le journal et nettoyage des appareils disparus. */
export const recordPushResults = internalMutation({
  args: {
    results: v.array(
      v.object({
        notificationId: v.id("notifications"),
        status: pushStatusValidator,
        detail: v.optional(v.string()),
      }),
    ),
    deadDeviceIds: v.array(v.id("pushTokens")),
  },
  handler: async (ctx, args) => {
    for (const result of args.results) {
      await ctx.db.patch(result.notificationId, {
        pushStatus: result.status,
        pushDetail: result.detail,
      });
    }
    for (const deviceId of args.deadDeviceIds) {
      const device = await ctx.db.get(deviceId);
      if (device) await ctx.db.delete(deviceId);
    }
  },
});
