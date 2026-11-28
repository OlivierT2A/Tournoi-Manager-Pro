import { ConvexError, v } from "convex/values";
import { AUDIT_ACTIONS } from "../lib/audit";
import { recordAudit } from "./audit";
import { requireManager, requireViewer } from "./permissions";
import { mutation, query } from "./_generated/server";

const venueFields = {
  name: v.string(),
  address: v.optional(v.string()),
  city: v.optional(v.string()),
  postalCode: v.optional(v.string()),
  phone: v.optional(v.string()),
  email: v.optional(v.string()),
  notes: v.optional(v.string()),
};

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Gymnases are readable by every signed-in member (they are picked in forms). */
export const list = query({
  args: { includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await requireViewer(ctx);
    const venues = await ctx.db.query("venues").order("asc").take(200);
    const visible = args.includeArchived
      ? venues
      : venues.filter((venue) => venue.isActive !== false);
    return visible.map((venue) => ({
      _id: venue._id,
      name: venue.name,
      address: venue.address ?? null,
      city: venue.city ?? null,
      postalCode: venue.postalCode ?? null,
      phone: venue.phone ?? null,
      email: venue.email ?? null,
      notes: venue.notes ?? null,
      isActive: venue.isActive !== false,
    }));
  },
});

export const create = mutation({
  args: venueFields,
  handler: async (ctx, args) => {
    const viewer = await requireManager(ctx);
    const name = args.name.trim();
    if (name.length < 2) throw new ConvexError("Indiquez le nom du gymnase.");
    const venueId = await ctx.db.insert("venues", {
      name,
      address: optional(args.address),
      city: optional(args.city),
      postalCode: optional(args.postalCode),
      phone: optional(args.phone),
      email: optional(args.email),
      notes: optional(args.notes),
      isActive: true,
      createdBy: viewer._id,
    });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.VENUE_CREATE,
      summary: `a ajouté le gymnase ${name}`,
      targetType: "venue",
      targetId: venueId,
      targetLabel: name,
      details: [
        { label: "Ville", value: optional(args.city) ?? "—" },
        { label: "Terrain", value: optional(args.address) ?? "—" },
      ],
    });
    return venueId;
  },
});

export const update = mutation({
  args: { venueId: v.id("venues"), ...venueFields },
  handler: async (ctx, args) => {
    const viewer = await requireManager(ctx);
    const name = args.name.trim();
    if (name.length < 2) throw new ConvexError("Indiquez le nom du gymnase.");
    await ctx.db.patch(args.venueId, {
      name,
      address: optional(args.address),
      city: optional(args.city),
      postalCode: optional(args.postalCode),
      phone: optional(args.phone),
      email: optional(args.email),
      notes: optional(args.notes),
    });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.VENUE_UPDATE,
      summary: `a modifié le gymnase ${name}`,
      targetType: "venue",
      targetId: args.venueId,
      targetLabel: name,
    });
    return args.venueId;
  },
});

/** Venues are archived rather than deleted so past tournaments keep their data. */
export const setActive = mutation({
  args: { venueId: v.id("venues"), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireManager(ctx);
    const venue = await ctx.db.get(args.venueId);
    await ctx.db.patch(args.venueId, { isActive: args.isActive });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.VENUE_ACTIVE,
      summary: `${args.isActive ? "a réactivé" : "a archivé"} le gymnase ${venue?.name ?? ""}`,
      targetType: "venue",
      targetId: args.venueId,
      targetLabel: venue?.name ?? undefined,
    });
    return args.venueId;
  },
});
