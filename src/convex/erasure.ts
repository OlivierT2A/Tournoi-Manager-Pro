import { ANONYMISED_NAME, ANONYMISED_TEAM } from "../lib/privacy";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

/**
 * Effacement des données personnelles d'un compte.
 *
 * Deux niveaux, selon ce que le compte a laissé dans l'application :
 *
 *  - **Anonymisation** : l'identité disparaît (nom, e-mail, téléphone, club,
 *    genre) et les moyens de connexion sont supprimés, mais l'historique
 *    sportif reste lisible — un tableau de tournoi ne doit pas se trouer parce
 *    qu'un joueur est parti. Le classement et les résultats continuent donc de
 *    désigner « Joueur supprimé ».
 *  - **Suppression** : quand le compte n'a aucun historique, sa fiche disparaît
 *    complètement de la base.
 *
 * Dans les deux cas, on retire aussi les identifiants d'authentification, qui
 * contiennent l'e-mail (le nom de connexion) et l'empreinte du mot de passe.
 */



/**
 * Supprime les moyens de connexion d'un compte : comptes d'authentification
 * (e-mail + empreinte du mot de passe), sessions, jetons de rafraîchissement,
 * codes de vérification en attente, et la trace de l'e-mail dans le limiteur
 * anti-force brute.
 */
export async function purgeCredentials(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<number> {
  let removed = 0;
  const accounts = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", userId))
    .take(50);

  for (const account of accounts) {
    const codes = await ctx.db
      .query("authVerificationCodes")
      .withIndex("accountId", (q) => q.eq("accountId", account._id))
      .take(50);
    for (const code of codes) await ctx.db.delete(code._id);

    // `providerAccountId` est l'identifiant de connexion (l'e-mail). Le
    // limiteur de tentatives le conserve : il part avec le compte.
    const identifiers = new Set([
      account.providerAccountId,
      account.providerAccountId.toLowerCase(),
    ]);
    for (const identifier of identifiers) {
      const limits = await ctx.db
        .query("authRateLimits")
        .withIndex("identifier", (q) => q.eq("identifier", identifier))
        .take(5);
      for (const limit of limits) await ctx.db.delete(limit._id);
    }

    await ctx.db.delete(account._id);
    removed += 1;
  }

  const sessions = await ctx.db
    .query("authSessions")
    .withIndex("userId", (q) => q.eq("userId", userId))
    .take(100);
  for (const session of sessions) {
    const tokens = await ctx.db
      .query("authRefreshTokens")
      .withIndex("sessionId", (q) => q.eq("sessionId", session._id))
      .take(200);
    for (const token of tokens) await ctx.db.delete(token._id);
    await ctx.db.delete(session._id);
  }

  return removed;
}

/** Toutes les écritures qui contiennent le nom : prénom, nom, nom complet. */
function nameParts(name: string): string[] {
  const full = name.trim();
  if (full.length < 2) return [];
  const parts = [full];
  for (const token of full.split(/[\s,]+/)) {
    if (token.length >= 3) parts.push(token);
  }
  return [...new Set(parts)];
}

/**
 * Remplace le nom dans un texte libre. Si un morceau du nom subsiste après le
 * remplacement (initiale, abréviation…), tout le texte est remplacé : on
 * préfère un libellé neutre à une fuite partielle.
 */
function scrub(text: string, names: string[], fallback: string): string {
  let result = text;
  for (const name of names) {
    result = result.split(name).join(ANONYMISED_NAME);
  }
  const lowered = result.toLowerCase();
  const leftover = names.some((name) =>
    name
      .split(/[\s,]+/)
      .filter((token) => token.length >= 3)
      .some((token) => lowered.includes(token.toLowerCase())),
  );
  return leftover ? fallback : result;
}

export type ErasureResult = {
  registrations: number;
  entries: number;
  credentials: number;
};

/**
 * Efface l'identité d'un compte et met à jour tout ce qui la portait : les
 * inscriptions (nom affiché) et les noms d'équipes générés automatiquement.
 */
export async function anonymiseUser(
  ctx: MutationCtx,
  user: Doc<"users">,
  actorId: Id<"users"> | null,
): Promise<ErasureResult> {
  const credentials = await purgeCredentials(ctx, user._id);
  // Les téléphones du compte quittent le registre : ils ne recevront plus rien
  // pour un joueur dont les données sont effacées, et l'appareil pourra être
  // rattaché à un autre compte sans alerte résiduelle.
  await purgeDevices(ctx, user._id);

  const registrations = await ctx.db
    .query("registrations")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .take(500);

  const names = new Set<string>();
  for (const name of nameParts(user.name ?? "")) names.add(name);
  for (const registration of registrations) {
    for (const part of nameParts(registration.playerName)) names.add(part);
  }
  const nameList = [...names].filter((name) => name !== ANONYMISED_NAME);

  for (const registration of registrations) {
    await ctx.db.patch(registration._id, {
      playerName: scrub(registration.playerName, nameList, ANONYMISED_NAME),
    });
  }

  // Noms d'équipes : « Awa Koffi / Léa Brossard » devient « Équipe anonymisée ».
  let entries = 0;
  if (registrations.length > 0) {
    const registrationIds = new Set(registrations.map((row) => row._id));
    const tournamentIds = [
      ...new Set(registrations.map((row) => row.tournamentId)),
    ];
    for (const tournamentId of tournamentIds) {
      const rows = await ctx.db
        .query("entries")
        .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
        .take(500);
      for (const entry of rows) {
        if (!entry.members.some((member) => registrationIds.has(member))) {
          continue;
        }
        const scrubbed = scrub(entry.name, nameList, ANONYMISED_TEAM);
        if (scrubbed === entry.name) continue;
        await ctx.db.patch(entry._id, { name: scrubbed });
        entries += 1;
      }
    }
  }

  // Le journal garde la trace de l'action, mais plus l'identité : ni celle de
  // l'auteur, ni celle du compte visé (il a pu y figurer comme cible).
  await scrubAuditLogs(ctx, user._id);

  await ctx.db.patch(user._id, {
    name: ANONYMISED_NAME,
    email: undefined,
    alias: undefined,
    phone: undefined,
    club: undefined,
    gender: undefined,
    image: undefined,
    externalId: undefined,
    anonymizedAt: Date.now(),
    anonymizedBy: actorId ?? undefined,
    deletedAt: Date.now(),
    lastSeenAt: undefined,
  });

  return {
    registrations: registrations.length,
    entries,
    credentials,
  };
}

/** Combien d'inscriptions le compte laisse-t-il derrière lui ? */
export async function countHistory(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<number> {
  const registrations = await ctx.db
    .query("registrations")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(200);
  return registrations.length;
}

/**
 * Suppression définitive d'un compte sans historique : fiche, identifiants et
 * sessions partent ensemble.
 */
export async function deleteUser(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<void> {
  await purgeCredentials(ctx, userId);
  await purgeDevices(ctx, userId);
  await scrubAuditLogs(ctx, userId);
  await ctx.db.delete(userId);
}

/**
 * Retire les appareils du joueur du registre des notifications et efface le
 * journal de ses alertes : un compte effacé ne laisse ni jeton, ni historique.
 */
async function purgeDevices(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<void> {
  const devices = await ctx.db
    .query("pushTokens")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(50);
  for (const device of devices) await ctx.db.delete(device._id);

  const notifications = await ctx.db
    .query("notifications")
    .withIndex("by_user_and_created", (q) => q.eq("userId", userId))
    .order("desc")
    .take(500);
  for (const notification of notifications) {
    await ctx.db.delete(notification._id);
  }
}

/** Retire le nom d'un compte du journal, comme auteur et comme cible. */
async function scrubAuditLogs(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<void> {
  const asActor = await ctx.db
    .query("auditLogs")
    .withIndex("by_actor", (q) => q.eq("actorId", userId))
    .take(200);
  for (const log of asActor) {
    if (log.actorName !== ANONYMISED_NAME) {
      await ctx.db.patch(log._id, { actorName: ANONYMISED_NAME });
    }
  }
  const asTarget = await ctx.db
    .query("auditLogs")
    .withIndex("by_target", (q) => q.eq("targetId", userId))
    .take(200);
  for (const log of asTarget) {
    if (log.targetLabel && log.targetLabel !== ANONYMISED_NAME) {
      await ctx.db.patch(log._id, { targetLabel: ANONYMISED_NAME });
    }
  }
}
