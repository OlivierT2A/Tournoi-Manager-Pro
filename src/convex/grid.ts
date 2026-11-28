import { DEFAULT_LEVEL_GRID, type LevelGridRow } from "../lib/badminton";
import type { QueryCtx, MutationCtx } from "./_generated/server";

type Ctx = QueryCtx | MutationCtx;

/** Clé du document de réglages qui porte la grille des classements. */
export const LEVEL_GRID_KEY = "levelGrid";

/**
 * La grille des classements du club, ou celle livrée par défaut tant qu'aucun
 * administrateur ne l'a modifiée. Tout le calcul des poids passe par ici.
 */
export async function loadLevelGrid(ctx: Ctx): Promise<LevelGridRow[]> {
  const doc = await ctx.db
    .query("appSettings")
    .withIndex("by_key", (q) => q.eq("key", LEVEL_GRID_KEY))
    .first();
  return doc?.levelGrid ?? DEFAULT_LEVEL_GRID;
}
