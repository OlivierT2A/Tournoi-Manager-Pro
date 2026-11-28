import { v } from "convex/values";
import { AUDIT_ACTIONS } from "../lib/audit";
import { DEFAULT_LEVEL_GRID } from "../lib/badminton";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { recordAudit } from "./audit";
import { requireAdmin, requireViewer } from "./permissions";
import { levelGridValidator } from "./schema";

/** Clé du document de réglages qui porte la grille des classements. */
const LEVEL_GRID_KEY = "levelGrid";

/**
 * La grille des classements du club. Tant qu'aucun administrateur ne l'a
 * modifiée, la grille par défaut est renvoyée : l'application est utilisable
 * immédiatement après l'installation.
 */
export const levelGrid = query({
  args: {},
  handler: async (ctx) => {
    await requireViewer(ctx);
    const doc = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", LEVEL_GRID_KEY))
      .first();
    return {
      grid: doc?.levelGrid ?? DEFAULT_LEVEL_GRID,
      isDefault: !doc,
      updatedAt: doc?.updatedAt ?? null,
    };
  },
});

/** Remplace la grille : un classement par ligne, avec son poids de jeu. */
export const updateLevelGrid = mutation({
  args: { grid: levelGridValidator },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);

    const grid = args.grid
      .map((row) => ({ label: row.label.trim(), weight: row.weight }))
      .filter((row) => row.label.length > 0);
    if (grid.length === 0) {
      throw new Error("La grille doit contenir au moins un classement.");
    }
    if (grid.some((row) => row.weight < 0)) {
      throw new Error("Un poids de jeu ne peut pas être négatif.");
    }
    if (new Set(grid.map((row) => row.label.toLowerCase())).size !== grid.length) {
      throw new Error("Deux lignes portent le même classement.");
    }

    const doc = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", LEVEL_GRID_KEY))
      .first();

    let settingsId: Id<"appSettings"> | undefined = doc?._id;
    if (doc) {
      await ctx.db.patch(doc._id, {
        levelGrid: grid,
        updatedBy: admin._id,
        updatedAt: Date.now(),
      });
    } else {
      settingsId = await ctx.db.insert("appSettings", {
        key: LEVEL_GRID_KEY,
        levelGrid: grid,
        updatedBy: admin._id,
        updatedAt: Date.now(),
      });
    }

    await recordAudit(ctx, {
      actor: admin,
      action: AUDIT_ACTIONS.GRID_UPDATE,
      summary: `a enregistré la grille des classements (${grid.length} lignes)`,
      targetType: "settings",
      targetId: LEVEL_GRID_KEY,
      targetLabel: "Grille des classements",
      details: [
        {
          label: "Échelle",
          value: `${grid[0]?.label ?? "—"} → ${grid[grid.length - 1]?.label ?? "—"}`,
        },
      ],
    });
    return settingsId;
  },
});

/** Remet la grille livrée avec l'application. */
export const resetLevelGrid = mutation({
  args: {},
  handler: async (ctx) => {
    const admin = await requireAdmin(ctx);
    const doc = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", LEVEL_GRID_KEY))
      .first();
    let settingsId: Id<"appSettings"> | undefined = doc?._id;
    if (doc) {
      await ctx.db.patch(doc._id, {
        levelGrid: DEFAULT_LEVEL_GRID,
        updatedBy: admin._id,
        updatedAt: Date.now(),
      });
    } else {
      settingsId = await ctx.db.insert("appSettings", {
        key: LEVEL_GRID_KEY,
        levelGrid: DEFAULT_LEVEL_GRID,
        updatedBy: admin._id,
        updatedAt: Date.now(),
      });
    }

    await recordAudit(ctx, {
      actor: admin,
      action: AUDIT_ACTIONS.GRID_RESET,
      summary: "a rétabli la grille des classements livrée avec l'application",
      targetType: "settings",
      targetId: LEVEL_GRID_KEY,
      targetLabel: "Grille des classements",
    });
    return settingsId;
  },
});
