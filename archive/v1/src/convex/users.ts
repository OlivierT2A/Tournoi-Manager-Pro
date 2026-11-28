import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { query } from "./_generated/server";
import { ROLES } from "./schema";
import { normalizeSearch } from "../lib/search";

/**
 * Get the current signed in user. Returns null if the user is not signed in.
 * Usage: const signedInUser = await ctx.runQuery(api.authHelpers.currentUser);
 * THIS FUNCTION IS READ-ONLY. DO NOT MODIFY.
 */
export const currentUser = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    return await ctx.db.get(userId);
  },
});

/**
 * Résultat d'une recherche de joueur : ce qu'une autocomplétion affiche.
 * Aucune coordonnée ici — nom, alias et club suffisent pour choisir.
 */
export type PlayerHit = {
  userId: string;
  name: string;
  alias: string | null;
  club: string | null;
  level: string | null;
};

/**
 * Recherche de joueurs pour les autocomplétions (partenaire de double,
 * ajout d'un inscrit, liaison d'un compte). La requête traverse le nom,
 * l'alias et l'e-mail : taper « mehdi », « bouz » ou un surnom donne le
 * même joueur. La comparaison ignore la casse et les accents ; les termes
 * saisis doivent apparaître dans l'ordre, sur n'importe quel champ.
 *
 * Réservé aux gestionnaires (organisateurs et administrateurs), qui sont les
 * seuls à inscrire quelqu'un d'autre ; le joueur lui-même n'en a pas besoin.
 */
export const searchPlayers = query({
  args: {
    query: v.optional(v.string()),
    /** Filtre facultatif par rôles (ex. arbitres pour l'arbitre d'un match). */
    roles: v.optional(
      v.array(
        v.union(
          v.literal("admin"),
          v.literal("organizer"),
          v.literal("referee"),
          v.literal("user"),
        ),
      ),
    ),
  },
  handler: async (ctx, args): Promise<PlayerHit[]> => {
    const viewerId = await getAuthUserId(ctx);
    if (!viewerId) return [];
    const viewer = await ctx.db.get(viewerId);
    const role = viewer?.role ?? ROLES.USER;
    if (role !== "admin" && role !== "organizer") return [];

    const roleFilter = args.roles;
    const term = normalizeSearch(args.query);
    if (!term) return [];

    const terms = term.split(" ").filter(Boolean);
    const hits: Array<{ hit: PlayerHit; score: number; name: string }> = [];
    for (const user of await ctx.db.query("users").collect()) {
      if (user.isAnonymous || user.anonymizedAt || user.deletedAt) continue;
      if (roleFilter && !roleFilter.includes((user.role ?? "user") as never))
        continue;
      const name = normalizeSearch(user.name);
      const alias = normalizeSearch(user.alias);
      const email = normalizeSearch(user.email);
      if (!name && !alias && !email) continue;

      // Chaque mot de la saisie doit apparaître dans au moins un champ.
      const haystack = `${name} ${alias} ${email}`;
      if (!terms.every((part) => haystack.includes(part))) continue;

      const startsWithName = name.startsWith(terms[0]);
      const startsWithAlias = alias.length > 0 && alias.startsWith(terms[0]);
      hits.push({
        hit: {
          userId: user._id,
          name: user.name?.trim() || "Compte sans nom",
          alias: user.alias?.trim() || null,
          club: user.club?.trim() || null,
          level: user.level?.trim() || null,
        },
        score:
          (startsWithName ? 2 : 0) +
          (startsWithAlias ? 1 : 0) -
          haystack.length / 500,
        name,
      });
    }

    return hits
      .sort(
        (a, b) =>
          b.score - a.score || a.name.localeCompare(b.name, "fr", { sensitivity: "base" }),
      )
      .slice(0, 8)
      .map((entry) => entry.hit);
  },
});
