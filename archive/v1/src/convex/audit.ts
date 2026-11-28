import { v } from "convex/values";
import type { AuditAction } from "../lib/audit";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { query } from "./_generated/server";
import { requireAdmin } from "./permissions";

/**
 * Nom lisible de l'auteur d'une action. On n'écrit jamais d'e-mail dans le
 * journal : un nom, ou un libellé neutre.
 */
export function actorLabel(user: Doc<"users"> | null): string {
  const name = user?.name?.trim();
  if (name) return name;
  return user ? "Administrateur du club" : "Système";
}

export type AuditDetail = { label: string; value: string };

export type AuditEntry = {
  /** Auteur de l'action, ou `null` quand le système agit (ex. auto-effacement). */
  actor: Doc<"users"> | null;
  action: AuditAction;
  summary: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  details?: AuditDetail[];
};

/**
 * Écrit une ligne au journal. Appelé depuis les mutations d'administration,
 * jamais depuis le client : le journal ne peut pas être falsifié ni effacé
 * depuis l'interface, et aucune mutation ne le lit à l'écriture.
 */
export async function recordAudit(
  ctx: MutationCtx,
  entry: AuditEntry,
): Promise<void> {
  await ctx.db.insert("auditLogs", {
    actorId: entry.actor?._id,
    actorName: actorLabel(entry.actor),
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    targetLabel: entry.targetLabel,
    summary: entry.summary,
    details:
      entry.details && entry.details.length > 0 ? entry.details : undefined,
    createdAt: Date.now(),
  });
}

/**
 * Le journal, du plus récent au plus ancien. Réservé aux administrateurs : il
 * contient l'historique complet des décisions du club.
 */
export const list = query({
  args: {
    limit: v.optional(v.number()),
    action: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const limit = Math.min(Math.max(args.limit ?? 120, 1), 300);

    const rows = args.action
      ? await ctx.db
          .query("auditLogs")
          .withIndex("by_action", (q) => q.eq("action", args.action!))
          .order("desc")
          .take(limit)
      : await ctx.db.query("auditLogs").order("desc").take(limit);

    // Le nom stocké est une copie : on préfère le nom actuel du compte quand il
    // existe encore, pour que le journal reste lisible après un renommage.
    const cache = new Map<string, string>();
    const result = [];
    for (const row of rows) {
      let actorName = row.actorName;
      if (row.actorId) {
        const cached = cache.get(row.actorId);
        if (cached !== undefined) {
          actorName = cached;
        } else {
          const actor = await ctx.db.get(row.actorId);
          const resolved = actor?.name?.trim() || row.actorName;
          cache.set(row.actorId, resolved);
          actorName = resolved;
        }
      }
      result.push({
        _id: row._id,
        action: row.action,
        actorName,
        actorDeleted: row.actorId === undefined,
        targetType: row.targetType ?? null,
        targetId: row.targetId ?? null,
        targetLabel: row.targetLabel ?? null,
        summary: row.summary,
        details: row.details ?? [],
        createdAt: row.createdAt,
      });
    }
    return result;
  },
});
