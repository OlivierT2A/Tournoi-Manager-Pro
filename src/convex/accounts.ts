import {
  createAccount,
  getAuthUserId,
  modifyAccountCredentials,
  retrieveAccount,
} from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { AUDIT_ACTIONS } from "../lib/audit";
import { MAX_ESTIMATE, MIN_ESTIMATE } from "../lib/badminton";
import { recordAudit, type AuditDetail } from "./audit";
import { anonymiseUser, countHistory, deleteUser } from "./erasure";
import { sameSearchTerm } from "../lib/search";
import {
  assertCanGrantRole,
  assertCanManageAccount,
  isManager,
  requireManager,
  requireViewer,
} from "./permissions";
import {
  ACCOUNT_SOURCES,
  ROLE_LABELS,
  ROLES,
  licenceValidator,
  roleValidator,
  type Role,
} from "./schema";

/**
 * The very first real account of the registry becomes an administrator so that
 * the app is usable out of the box; every following account starts as a player.
 * Guest (anonymous) accounts never become administrators.
 */
async function resolveRole(
  ctx: MutationCtx,
  user: Doc<"users">,
): Promise<Role> {
  if (user.role) return user.role as Role;
  if (user.isAnonymous) return ROLES.USER;
  const admins = await ctx.db
    .query("users")
    .withIndex("by_role", (q) => q.eq("role", ROLES.ADMIN))
    .take(10);
  return admins.some((admin) => !admin.isAnonymous) ? ROLES.USER : ROLES.ADMIN;
}

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Profil sportif saisi par un joueur, ou corrigé par un administrateur. */
const sportsArgs = {
  licence: v.optional(licenceValidator),
  level: v.optional(v.string()),
  cpph: v.optional(v.number()),
  weightEstimate: v.optional(v.number()),
} as const;

type SportsArgs = {
  licence?: "licensed" | "non_licensed" | "leisure";
  level?: string;
  cpph?: number;
  weightEstimate?: number;
};

/**
 * Champs sportifs à écrire, en écartant les valeurs vides. Le poids estimé est
 * borné entre 1 et 10 : c'est l'échelle de la grille des classements.
 */
function sportsPatch(args: SportsArgs) {
  const patch: {
    licence?: "licensed" | "non_licensed" | "leisure";
    level?: string;
    cpph?: number;
    weightEstimate?: number;
  } = {};
  if (args.licence !== undefined) patch.licence = args.licence;
  if (args.level !== undefined) patch.level = optional(args.level);
  if (args.cpph !== undefined) {
    patch.cpph = args.cpph > 0 ? args.cpph : undefined;
  }
  if (args.weightEstimate !== undefined) {
    patch.weightEstimate =
      args.weightEstimate > 0
        ? Math.min(MAX_ESTIMATE, Math.max(MIN_ESTIMATE, args.weightEstimate))
        : undefined;
  }
  return patch;
}

async function assertAdmin(ctx: MutationCtx): Promise<Doc<"users">> {
  const actorId = await getAuthUserId(ctx);
  if (!actorId) throw new ConvexError("Vous devez être connecté.");
  const actor = await ctx.db.get(actorId);
  if (actor?.role !== ROLES.ADMIN) {
    throw new ConvexError("Cette action est réservée aux administrateurs.");
  }
  return actor;
}

/**
 * Le club doit toujours garder un administrateur : le dernier ne peut ni se
 * rétrograder, ni effacer son compte.
 */
async function assertNotLastAdmin(
  ctx: MutationCtx,
  user: Doc<"users">,
): Promise<void> {
  if (user.role !== ROLES.ADMIN) return;
  const admins = await ctx.db
    .query("users")
    .withIndex("by_role", (q) => q.eq("role", ROLES.ADMIN))
    .take(3);
  if (admins.length <= 1) {
    throw new ConvexError(
      "Impossible de retirer le dernier administrateur du registre.",
    );
  }
}

function displayName(user: Doc<"users">): string {
  return user.name?.trim() || "Compte sans nom";
}

/** Touch the account on load and give it a role if it does not have one yet. */
export const syncSession = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (!user) return null;

    const role = await resolveRole(ctx, user);
    const promoted = !user.role && role === ROLES.ADMIN;
    await ctx.db.patch(userId, { role, lastSeenAt: Date.now() });
    return { role, promoted };
  },
});

/**
 * Create or update the profile of the signed-in account. Used right after sign
 * up (with the data typed in the form) and by the account page.
 */
export const updateProfile = mutation({
  args: {
    name: v.string(),
    /** Surnom utilisé par les recherches et les autocomplétions. */
    alias: v.optional(v.string()),
    phone: v.optional(v.string()),
    club: v.optional(v.string()),
    /** Used to balance mixed doubles teams. */
    gender: v.optional(
      v.union(v.literal("female"), v.literal("male")),
    ),
    ...sportsArgs,
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Vous devez être connecté.");
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError("Compte introuvable.");

    const role = await resolveRole(ctx, user);
    // Provenance is never set from the client: an account created here is local.
    const source = user.source ?? ACCOUNT_SOURCES.LOCAL;

    const patch = sportsPatch(args);
    const hasSportsPatch = Object.keys(patch).length > 0;

    await ctx.db.patch(userId, {
      name: args.name.trim(),
      alias: optional(args.alias),
      phone: optional(args.phone),
      club: optional(args.club),
      ...(args.gender ? { gender: args.gender } : {}),
      ...patch,
      ...(hasSportsPatch
        ? { sportsUpdatedAt: Date.now(), sportsUpdatedBy: userId }
        : {}),
      role,
      source,
      lastSeenAt: Date.now(),
    });

    return { role, source };
  },
});

/**
 * Correction d'un profil par un administrateur : il a le dernier mot sur toutes
 * les données sportives d'un compte (classement, licence, CPPH, estimation).
 */
export const updateUserProfile = mutation({
  args: {
    userId: v.id("users"),
    name: v.optional(v.string()),
    /** Surnom utilisé par les recherches et les autocomplétions. */
    alias: v.optional(v.string()),
    phone: v.optional(v.string()),
    club: v.optional(v.string()),
    gender: v.optional(v.union(v.literal("female"), v.literal("male"))),
    ...sportsArgs,
  },
  handler: async (ctx, args) => {
    const actor = await requireManager(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) throw new ConvexError("Utilisateur introuvable.");
    // Un organisateur corrige les profils joueurs de n'importe quel club, mais
    // jamais un compte de son niveau ou au-dessus.
    assertCanManageAccount(actor, target);

    await ctx.db.patch(args.userId, {
      ...sportsPatch(args),
      ...(args.name !== undefined ? { name: args.name.trim() } : {}),
      ...(args.alias !== undefined ? { alias: optional(args.alias) } : {}),
      ...(args.phone !== undefined ? { phone: optional(args.phone) } : {}),
      ...(args.club !== undefined ? { club: optional(args.club) } : {}),
      ...(args.gender !== undefined ? { gender: args.gender } : {}),
      sportsUpdatedBy: actor._id,
      sportsUpdatedAt: Date.now(),
    });

    // Le journal retient les valeurs sportives corrigées, mais pas les
    // coordonnées : on note qu'elles ont changé, sans les recopier ailleurs.
    const details: AuditDetail[] = [];
    if (args.name !== undefined) {
      details.push({ label: "Nom", value: args.name.trim() });
    }
    if (args.alias !== undefined) {
      details.push({
        label: "Alias",
        value: optional(args.alias) ?? "effacé",
      });
    }
    if (args.phone !== undefined) {
      details.push({
        label: "Téléphone",
        value: optional(args.phone) ? "modifié" : "effacé",
      });
    }
    if (args.licence !== undefined) {
      details.push({ label: "Statut fédéral", value: args.licence ?? "effacé" });
    }
    if (args.level !== undefined) {
      details.push({ label: "Classement", value: optional(args.level) ?? "effacé" });
    }
    if (args.cpph !== undefined) {
      details.push({
        label: "Points CPPH",
        value: args.cpph > 0 ? String(args.cpph) : "effacés",
      });
    }
    if (args.weightEstimate !== undefined) {
      details.push({
        label: "Niveau estimé",
        value:
          args.weightEstimate > 0 ? String(args.weightEstimate) : "effacé",
      });
    }
    await recordAudit(ctx, {
      actor,
      action: AUDIT_ACTIONS.ACCOUNT_PROFILE,
      summary: `a corrigé le profil de ${displayName(target)}`,
      targetType: "user",
      targetId: args.userId,
      targetLabel: displayName(target),
      details,
    });
    return args.userId;
  },
});

/**
 * The user registry. Administrators get the full list; anyone else gets `null`
 * so the page can explain that the registry is admin-only.
 */
export const listUsers = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const viewerId = await getAuthUserId(ctx);
    if (!viewerId) return null;
    const viewer = await ctx.db.get(viewerId);
    // Administrateurs et organisateurs de tournois tiennent le registre : les
    // premiers voient tout, les seconds en ont besoin pour créer des joueurs.
    if (!isManager(viewer)) return null;

    const users = await ctx.db.query("users").order("desc").take(500);
    return users.map((user) => ({
      _id: user._id,
      _creationTime: user._creationTime,
      name: user.name ?? null,
      alias: user.alias ?? null,
      email: user.email ?? null,
      phone: user.phone ?? null,
      club: user.club ?? null,
      gender: user.gender ?? null,
      licence: user.licence ?? null,
      level: user.level ?? null,
      cpph: user.cpph ?? null,
      weightEstimate: user.weightEstimate ?? null,
      sportsUpdatedAt: user.sportsUpdatedAt ?? null,
      role: (user.role ?? ROLES.USER) as Role,
      source: user.source ?? ACCOUNT_SOURCES.LOCAL,
      isAnonymous: user.isAnonymous ?? false,
      importedAt: user.importedAt ?? null,
      lastSeenAt: user.lastSeenAt ?? null,
      /** Compte dont l'identité a été effacée : plus aucune action possible. */
      anonymizedAt: user.anonymizedAt ?? null,
      deletedAt: user.deletedAt ?? null,
    }));
  },
});

/**
 * Attribue un rôle. L'administrateur distribue tout ; l'organisateur de
 * tournois ne peut que confier un rôle inférieur au sien, et doit indiquer le
 * club auquel le nouvel organisateur sera rattaché.
 */
export const setRole = mutation({
  args: {
    userId: v.id("users"),
    role: roleValidator,
    /** Club de rattachement, exigé pour un organisateur de tournois. */
    club: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireManager(ctx);
    if (args.userId === actor._id) {
      throw new ConvexError("Vous ne pouvez pas modifier votre propre rôle.");
    }
    const target = await ctx.db.get(args.userId);
    if (!target) throw new ConvexError("Utilisateur introuvable.");
    assertCanManageAccount(actor, target, args.role);

    if (target.role === ROLES.ADMIN && args.role !== ROLES.ADMIN) {
      await assertNotLastAdmin(ctx, target);
    }

    const previous = (target.role ?? ROLES.USER) as Role;
    const club = optional(args.club);
    if (args.role === ROLES.ORGANIZER && !club) {
      throw new ConvexError(
        "Indiquez le club de rattachement : un organisateur ne gère que les tournois de son club.",
      );
    }
    await ctx.db.patch(args.userId, {
      role: args.role,
      ...(club !== undefined ? { club } : {}),
    });
    await recordAudit(ctx, {
      actor,
      action: AUDIT_ACTIONS.ACCOUNT_ROLE,
      summary: `a donné le rôle « ${ROLE_LABELS[args.role]} » à ${displayName(target)}`,
      targetType: "user",
      targetId: args.userId,
      targetLabel: displayName(target),
      details: [
        { label: "Rôle précédent", value: ROLE_LABELS[previous] },
        { label: "Nouveau rôle", value: ROLE_LABELS[args.role] },
        ...(club !== undefined ? [{ label: "Club", value: club }] : []),
      ],
    });
    return { userId: args.userId, role: args.role };
  },
});

/**
 * Effacement de ses propres données par le joueur (droit à l'effacement).
 *
 * Le compte disparaît entièrement s'il n'a laissé aucun historique. S'il a
 * joué, il est anonymisé : ses coordonnées et ses identifiants partent, son
 * nom dans les tableaux devient « Joueur supprimé », et les tournois déjà
 * joués restent lisibles pour les autres.
 */
export const deleteAccount = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    await assertNotLastAdmin(ctx, viewer);
    const label = displayName(viewer);
    const history = await countHistory(ctx, viewer._id);

    if (history === 0) {
      await recordAudit(ctx, {
        actor: viewer,
        action: AUDIT_ACTIONS.ACCOUNT_DELETE,
        summary: `${label} a supprimé son compte`,
        targetType: "user",
        targetId: viewer._id,
        targetLabel: label,
        details: [{ label: "Historique", value: "aucune inscription" }],
      });
      await deleteUser(ctx, viewer._id);
      return { mode: "deleted" as const, registrations: 0 };
    }

    const result = await anonymiseUser(ctx, viewer, null);
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.ACCOUNT_ANONYMISE,
      summary: `${label} a effacé ses données personnelles`,
      targetType: "user",
      targetId: viewer._id,
      targetLabel: label,
      details: [
        { label: "Inscriptions anonymisées", value: String(result.registrations) },
        { label: "Historique sportif", value: "conservé" },
      ],
    });
    return { mode: "anonymised" as const, registrations: result.registrations };
  },
});

/**
 * Anonymisation d'un compte par un administrateur : même effacement que
 * ci-dessus, mais à la demande du club (départ d'un licencié, compte en double,
 * joueur de démonstration…).
 */
export const anonymizeUser = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const actor = await assertAdmin(ctx);
    if (args.userId === actor._id) {
      throw new ConvexError(
        "Pour effacer votre propre compte, utilisez « Supprimer mon compte » depuis votre profil.",
      );
    }
    const target = await ctx.db.get(args.userId);
    if (!target) throw new ConvexError("Utilisateur introuvable.");
    if (target.deletedAt) {
      throw new ConvexError("Ce compte a déjà été effacé.");
    }
    await assertNotLastAdmin(ctx, target);

    const label = displayName(target);
    const result = await anonymiseUser(ctx, target, actor._id);
    await recordAudit(ctx, {
      actor,
      action: AUDIT_ACTIONS.ACCOUNT_ANONYMISE,
      summary: `a anonymisé le compte de ${label}`,
      targetType: "user",
      targetId: args.userId,
      targetLabel: label,
      details: [
        { label: "Inscriptions anonymisées", value: String(result.registrations) },
        {
          label: "Identifiants supprimés",
          value: result.credentials > 0 ? String(result.credentials) : "aucun",
        },
      ],
    });
    return { userId: args.userId, ...result };
  },
});

/**
 * Suppression définitive d'un compte par un administrateur. Refusée dès que le
 * compte a un historique : il faut l'anonymiser pour ne pas trouer les
 * tableaux. Inutile d'appeler deux fois si le compte est déjà effacé.
 */
export const removeUser = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const actor = await assertAdmin(ctx);
    if (args.userId === actor._id) {
      throw new ConvexError("Vous ne pouvez pas supprimer votre propre compte.");
    }
    const target = await ctx.db.get(args.userId);
    if (!target) return { mode: "deleted" as const };
    await assertNotLastAdmin(ctx, target);

    const label = displayName(target);
    const history = await countHistory(ctx, target._id);
    if (history > 0) {
      throw new ConvexError(
        `${label} a participé à ${history} tournoi${history > 1 ? "s" : ""} : anonymisez le compte pour conserver les tableaux.`,
      );
    }

    await recordAudit(ctx, {
      actor,
      action: AUDIT_ACTIONS.ACCOUNT_DELETE,
      summary: `a supprimé le compte de ${label}`,
      targetType: "user",
      targetId: args.userId,
      targetLabel: label,
    });
    await deleteUser(ctx, target._id);
    return { mode: "deleted" as const };
  },
});

/* -------------------------------------------------------------------------- */
/*            Comptes créés par l'organisation (joueurs sans accès)           */
/* -------------------------------------------------------------------------- */

/**
 * Identifiant de connexion de secours pour un joueur sans e-mail : une adresse
 * locale, jamais distribuée, qui permet au joueur de se connecter avec le mot
 * de passe que l'organisation lui a donné.
 */
function slugify(value: string): string {
  const slug = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 40);
  return slug || "joueur";
}

async function freeLogin(ctx: QueryCtx, name: string): Promise<string> {
  const base = slugify(name);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate =
      attempt === 0
        ? `${base}@cbab.local`
        : `${base}.${attempt}@cbab.local`;
    const existing = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", candidate))
      .first();
    if (!existing) return candidate;
  }
  return `${base}.${Date.now()}@cbab.local`;
}

/**
 * Prépare la création d'un compte : droits de l'auteur, identifiant de
 * connexion libre, et rappel du rôle demandé. Aucune écriture ici — la création
 * elle-même passe par Convex Auth, qui doit tourner dans une action.
 */
export const prepareAccountCreation = internalQuery({
  args: {
    name: v.string(),
    alias: v.optional(v.string()),
    login: v.optional(v.string()),
    role: v.optional(roleValidator),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    email: string;
    alias: string | undefined;
    generated: boolean;
    actorId: Id<"users">;
    actorName: string;
  }> => {
    const actor = await requireManager(ctx);
    const name = args.name.trim();
    if (name.length < 2) throw new ConvexError("Indiquez le nom du joueur.");
    const role = args.role ?? ROLES.USER;
    assertCanGrantRole(actor, role);

    const requested = args.login?.trim().toLowerCase();
    const email = requested || (await freeLogin(ctx, name));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new ConvexError("L'adresse e-mail n'est pas valide.");
    }
    const existing = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .first();
    if (existing) {
      throw new ConvexError(`Un compte utilise déjà l'adresse ${email}.`);
    }
    // L'alias doit rester discriminant : s'il désigne déjà quelqu'un d'autre,
    // les autocomplétions deviendraient ambiguës.
    const alias = optional(args.alias);
    if (alias) {
      if (sameSearchTerm(alias, name)) {
        throw new ConvexError(
          "L'alias est identique au nom : laissez-le vide ou choisissez un vrai surnom.",
        );
      }
      const taken = await ctx.db.query("users").collect();
      if (
        taken.some(
          (user) =>
            !user.deletedAt &&
            !user.anonymizedAt &&
            (sameSearchTerm(user.alias, alias) ||
              sameSearchTerm(user.name, alias)),
        )
      ) {
        throw new ConvexError(
          `L'alias « ${alias} » est déjà pris par un autre joueur.`,
        );
      }
    }
    return {
      email,
      alias,
      generated: !requested,
      actorId: actor._id,
      actorName: actor.name?.trim() || "Organisation",
    };
  },
});

/**
 * Enregistre le profil complet du compte fraîchement créé, et journalise
 * l'action. Le rôle ne peut jamais dépasser celui de son auteur.
 */
export const finishAccountCreation = internalMutation({
  args: {
    userId: v.id("users"),
    actorId: v.id("users"),
    name: v.string(),
    login: v.string(),
    generated: v.boolean(),
    alias: v.optional(v.string()),
    phone: v.optional(v.string()),
    club: v.optional(v.string()),
    gender: v.optional(v.union(v.literal("female"), v.literal("male"))),
    ...sportsArgs,
    role: v.optional(roleValidator),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const actor = await ctx.db.get(args.actorId);
    if (!actor) throw new ConvexError("Auteur introuvable.");
    const role = args.role ?? ROLES.USER;
    assertCanGrantRole(actor, role);

    const patch = sportsPatch(args);
    await ctx.db.patch(args.userId, {
      name: args.name.trim(),
      email: args.login,
      ...(args.alias !== undefined ? { alias: optional(args.alias) } : {}),
      ...(args.phone !== undefined ? { phone: optional(args.phone) } : {}),
      ...(args.club !== undefined ? { club: optional(args.club) } : {}),
      ...(args.gender ? { gender: args.gender } : {}),
      ...patch,
      role,
      source: ACCOUNT_SOURCES.LOCAL,
      ...(Object.keys(patch).length > 0
        ? { sportsUpdatedAt: Date.now(), sportsUpdatedBy: actor._id }
        : {}),
    });
    await recordAudit(ctx, {
      actor,
      action: AUDIT_ACTIONS.ACCOUNT_CREATE,
      summary: `a créé le compte de ${args.name.trim()}`,
      targetType: "user",
      targetId: args.userId,
      targetLabel: args.name.trim(),
      details: [
        { label: "Rôle", value: ROLE_LABELS[role] },
        { label: "Club", value: optional(args.club) ?? "—" },
        {
          label: "Identifiant de connexion",
          value: args.generated
            ? "généré par l'application (joueur sans e-mail)"
            : "e-mail du joueur",
        },
      ],
    });
    return args.userId;
  },
});

/**
 * Création d'un compte joueur par l'organisation : un joueur sans téléphone,
 * ou un joueur que l'application n'arrive pas à inscrire lui-même, reçoit un
 * compte complet — profil, rôle et mot de passe — saisi depuis le registre.
 * L'e-mail est facultatif : sans adresse, l'application génère un identifiant
 * local que l'organisation communique au joueur.
 */
export const createPlayerAccount = action({
  args: {
    name: v.string(),
    password: v.string(),
    alias: v.optional(v.string()),
    login: v.optional(v.string()),
    phone: v.optional(v.string()),
    club: v.optional(v.string()),
    gender: v.optional(v.union(v.literal("female"), v.literal("male"))),
    ...sportsArgs,
    role: v.optional(roleValidator),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ userId: Id<"users">; login: string; generated: boolean }> => {
    const password = args.password ?? "";
    if (password.length < 8) {
      throw new ConvexError(
        "Le mot de passe doit contenir au moins 8 caractères.",
      );
    }
    const prepared = await ctx.runQuery(
      internal.accounts.prepareAccountCreation,
      {
        name: args.name,
        alias: args.alias,
        login: args.login,
        role: args.role,
      },
    );

    let userId: Id<"users">;
    try {
      const created = await createAccount(ctx, {
        provider: "password",
        account: { id: prepared.email, secret: password },
        profile: { name: args.name.trim(), email: prepared.email },
      });
      userId = created.user._id;
    } catch (error) {
      throw new ConvexError(
        error instanceof Error && /exists/i.test(error.message)
          ? `Un compte utilise déjà l'adresse ${prepared.email}.`
          : "La création du compte a échoué. Réessayez dans quelques instants.",
      );
    }

    await ctx.runMutation(internal.accounts.finishAccountCreation, {
      userId,
      actorId: prepared.actorId,
      name: args.name,
      login: prepared.email,
      generated: prepared.generated,
      alias: args.alias,
      phone: args.phone,
      club: args.club,
      gender: args.gender,
      licence: args.licence,
      level: args.level,
      cpph: args.cpph,
      weightEstimate: args.weightEstimate,
      role: args.role,
    });

    return {
      userId,
      login: prepared.email,
      generated: prepared.generated,
    };
  },
});

/* -------------------------------------------------------------------------- */
/*                          Mots de passe des comptes                         */
/* -------------------------------------------------------------------------- */

/**
 * Compte dont on veut changer le mot de passe, et auteur de l'opération. Les
 * deux passent par la même vérification de droits que le reste du registre.
 */
export const passwordTarget = internalQuery({
  args: { userId: v.id("users") },
  handler: async (
    ctx,
    args,
  ): Promise<{
    login: string;
    name: string;
    actorId: Id<"users">;
    actorName: string;
  }> => {
    const actor = await requireManager(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) throw new ConvexError("Utilisateur introuvable.");
    assertCanManageAccount(actor, target);
    if (!target.email) {
      throw new ConvexError(
        "Ce compte n'a pas d'e-mail : le mot de passe ne peut pas être modifié ici.",
      );
    }
    return {
      login: target.email,
      name: displayName(target),
      actorId: actor._id,
      actorName: actor.name?.trim() || "Organisation",
    };
  },
});

/** Identifiant de connexion du demandeur, pour changer son propre mot de passe. */
export const ownLogin = internalQuery({
  args: {},
  handler: async (
    ctx,
  ): Promise<{
    login: string;
    name: string;
    actorId: Id<"users">;
    actorName: string;
  }> => {
    const viewer = await requireViewer(ctx);
    if (!viewer.email) {
      throw new ConvexError(
        "Votre compte n'a pas d'e-mail : le mot de passe ne peut pas être modifié ici.",
      );
    }
    return {
      login: viewer.email,
      name: displayName(viewer),
      actorId: viewer._id,
      actorName: viewer.name?.trim() || "Compte",
    };
  },
});

export const recordPasswordChange = internalMutation({
  args: {
    userId: v.id("users"),
    actorId: v.id("users"),
    actorName: v.string(),
    targetName: v.string(),
    own: v.boolean(),
  },
  handler: async (ctx, args): Promise<void> => {
    const actor = await ctx.db.get(args.actorId);
    await recordAudit(ctx, {
      actor: actor ?? null,
      action: AUDIT_ACTIONS.ACCOUNT_PASSWORD,
      summary: args.own
        ? `${args.targetName} a changé son mot de passe`
        : `a défini un nouveau mot de passe pour ${args.targetName}`,
      targetType: "user",
      targetId: args.userId,
      targetLabel: args.targetName,
      details: [
        { label: "Auteur", value: args.actorName },
        { label: "Mot de passe", value: "remplacé (jamais conservé en clair)" },
      ],
    });
  },
});

/**
 * Redéfinition du mot de passe d'un joueur par l'organisation. L'ancien mot de
 * passe n'est pas demandé : c'est le geste de secours quand un joueur a oublié
 * ses identifiants ou n'a jamais pu se connecter.
 */
export const setUserPassword = action({
  args: { userId: v.id("users"), password: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ userId: Id<"users">; login: string }> => {
    if (args.password.length < 8) {
      throw new ConvexError(
        "Le mot de passe doit contenir au moins 8 caractères.",
      );
    }
    const target = await ctx.runQuery(internal.accounts.passwordTarget, {
      userId: args.userId,
    });
    try {
      await retrieveAccount(ctx, {
        provider: "password",
        account: { id: target.login },
      });
    } catch {
      throw new ConvexError(
        "Ce compte ne se connecte pas par mot de passe : il utilise un code par e-mail.",
      );
    }
    await modifyAccountCredentials(ctx, {
      provider: "password",
      account: { id: target.login, secret: args.password },
    });
    await ctx.runMutation(internal.accounts.recordPasswordChange, {
      userId: args.userId,
      actorId: target.actorId,
      actorName: target.actorName,
      targetName: target.name,
      own: false,
    });
    return { userId: args.userId, login: target.login };
  },
});

/**
 * Changement de son propre mot de passe : l'ancien est vérifié avant que le
 * nouveau soit appliqué, et toutes les autres sessions restent ouvertes (le
 * joueur peut continuer à jouer sur son téléphone).
 */
export const changeOwnPassword = action({
  args: { currentPassword: v.string(), newPassword: v.string() },
  handler: async (ctx, args): Promise<{ login: string }> => {
    if (args.newPassword.length < 8) {
      throw new ConvexError(
        "Le nouveau mot de passe doit contenir au moins 8 caractères.",
      );
    }
    const me = await ctx.runQuery(internal.accounts.ownLogin, {});
    try {
      await retrieveAccount(ctx, {
        provider: "password",
        account: { id: me.login, secret: args.currentPassword },
      });
    } catch {
      throw new ConvexError("Le mot de passe actuel est incorrect.");
    }
    await modifyAccountCredentials(ctx, {
      provider: "password",
      account: { id: me.login, secret: args.newPassword },
    });
    await ctx.runMutation(internal.accounts.recordPasswordChange, {
      userId: me.actorId,
      actorId: me.actorId,
      actorName: me.actorName,
      targetName: me.name,
      own: true,
    });
    return { login: me.login };
  },
});
