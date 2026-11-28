import { ConvexError, v } from "convex/values";
import { AUDIT_ACTIONS } from "../lib/audit";
import { sameClub } from "../lib/account";
import { buildPairs, effectiveWeight } from "../lib/badminton";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { recordAudit } from "./audit";
import { loadLevelGrid } from "./grid";
import {
  canManageTournament,
  isManager,
  isStaff,
  requireManager,
  requireStaff,
  requireTournamentManager,
  requireViewer,
  roleOfUser,
} from "./permissions";
import {
  ROLES,
  registrationStatusValidator,
  tournamentSettingsValidator,
  tournamentStatusValidator,
} from "./schema";

/* -------------------------------------------------------------------------- */
/*                                  Helpers                                   */
/* -------------------------------------------------------------------------- */

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Libellés lisibles, utilisés dans le journal des actions. */
const FORMAT_LABELS: Record<string, string> = {
  classic: "Tournoi classique",
  timed: "Ronde continue",
  interclub: "Interéquipes",
  championship: "Championnat",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  open: "Inscriptions ouvertes",
  running: "En cours",
  finished: "Terminé",
};

function formatLabel(format: string): string {
  return FORMAT_LABELS[format] ?? format;
}

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

const REGISTRATION_FIELD_LABELS: Record<string, string> = {
  playerName: "Nom affiché",
  status: "Statut",
  reviewedBy: "Validée par",
  federalRanking: "Classement fédéral",
  isSeed: "Tête de série",
  seedRank: "Rang de tête de série",
};

function formatFieldValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "oui" : "non";
  if (value === undefined || value === null) return "—";
  return String(value);
}

/**
 * Club retenu pour un tournoi. Un organisateur crée et modifie toujours dans
 * son club, quoi que le client envoie ; un administrateur choisit librement.
 */
function resolveClub(actor: Doc<"users">, requested: string): string {
  if (roleOfUser(actor) === ROLES.ORGANIZER) {
    const own = actor.club?.trim();
    if (!own) {
      throw new ConvexError(
        "Votre compte d'organisateur n'est rattaché à aucun club : demandez à un administrateur de le renseigner.",
      );
    }
    return own;
  }
  const club = requested.trim();
  if (club.length < 2) {
    throw new ConvexError("Indiquez le club organisateur du tournoi.");
  }
  return club;
}

/**
 * Qui saisit les scores, et si les inscriptions passent par une validation :
 * les deux modalités qui décident des droits sur le tournoi.
 */
function accessDetails(settings: Doc<"tournaments">["settings"]) {
  return [
    {
      label: "Saisie des scores",
      value:
        settings.scoreEntry === "players"
          ? "par les joueurs, avec validation adverse"
          : "par les arbitres et organisateurs",
    },
    {
      label: "Inscriptions",
      value: settings.registrationApproval
        ? "validation par l'organisation"
        : "immédiates",
    },
  ];
}

function checkSettings(settings: Doc<"tournaments">["settings"]) {
  if (settings.format === "championship") {
    const ladders = (settings.leagueDisciplines ?? []).filter(
      (item) => item === "singles" || item === "doubles",
    );
    if (ladders.length === 0) {
      throw new ConvexError(
        "Ouvrez au moins un tableau de championnat (simple ou double).",
      );
    }
  }
  if (settings.format === "classic" && settings.hasPools) {
    if (settings.poolCount < 2) {
      throw new ConvexError("Un tournoi avec poules doit en avoir au moins 2.");
    }
    if (settings.qualifiersPerPool < 1) {
      throw new ConvexError(
        "Indiquez combien de joueurs se qualifient par poule.",
      );
    }
  }
  if (settings.discipline !== "singles" && settings.teamSize < 2) {
    throw new ConvexError("Une équipe doit comporter au moins 2 joueurs.");
  }
  if (settings.setsToWin < 1) {
    throw new ConvexError("Le nombre de manches à gagner doit être au moins 1.");
  }
  if (settings.scoringMode === "federal" && settings.federalGrid.length === 0) {
    throw new ConvexError(
      "Ajoutez au moins une ligne à la grille de conversion fédérale.",
    );
  }
}

/**
 * Nom affiché d'un inscrit. L'e-mail n'est jamais recopié ici : le nom du
 * joueur est public dans les tableaux, son adresse ne l'est pas.
 */
function registrationName(user: Doc<"users">): string {
  return user.name?.trim() || "Joueur du club";
}

/** Un libellé qui est en réalité une adresse e-mail n'est jamais renvoyé tel quel. */
function publicName(name: string): string {
  return name.includes("@") ? "Joueur du club" : name;
}

/** Deterministic shuffle so a retried mutation produces the same draw. */
function seededShuffle<T>(items: T[], seed: number): T[] {
  const random = mulberry32(seed);
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

async function confirmedRegistrations(
  ctx: MutationCtx,
  tournamentId: Id<"tournaments">,
) {
  const registrations = await ctx.db
    .query("registrations")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .take(500);
  return registrations
    .filter((registration) => registration.status === "confirmed")
    .sort((a, b) => {
      const seedA = a.isSeed ? (a.seedRank ?? 99) : 99;
      const seedB = b.isSeed ? (b.seedRank ?? 99) : 99;
      if (seedA !== seedB) return seedA - seedB;
      return a._creationTime - b._creationTime;
    });
}

async function assertNoStructure(ctx: MutationCtx, tournamentId: Id<"tournaments">) {
  const match = await ctx.db
    .query("matches")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .first();
  if (match) {
    throw new ConvexError(
      "Le tableau de ce tournoi est déjà généré. Réinitialisez-le avant de modifier les équipes.",
    );
  }
}

/* -------------------------------------------------------------------------- */
/*                                   Queries                                  */
/* -------------------------------------------------------------------------- */

export const list = query({
  args: { status: v.optional(tournamentStatusValidator) },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tournaments = args.status
      ? await ctx.db
          .query("tournaments")
          .withIndex("by_status", (q) => q.eq("status", args.status!))
          .order("desc")
          .take(100)
      : await ctx.db.query("tournaments").order("desc").take(100);

    const venues = await ctx.db.query("venues").take(200);
    const venueById = new Map(venues.map((venue) => [venue._id, venue]));

    const result = [];
    for (const tournament of tournaments) {
      const registrations = await ctx.db
        .query("registrations")
        .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
        .take(500);
      const entries = await ctx.db
        .query("entries")
        .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
        .take(500);
      const venue = tournament.venueId
        ? venueById.get(tournament.venueId)
        : undefined;

      result.push({
        _id: tournament._id,
        name: tournament.name,
        description: tournament.description ?? null,
        club: tournament.club ?? null,
        status: tournament.status,
        settings: tournament.settings,
        startDate: tournament.startDate ?? null,
        endDate: tournament.endDate ?? null,
        maxParticipants: tournament.maxParticipants ?? null,
        structureGenerated: tournament.structureGenerated ?? false,
        venueName: venue?.name ?? null,
        venueCity: venue?.city ?? null,
        confirmedCount: registrations.filter(
          (registration) => registration.status === "confirmed",
        ).length,
        waitlistCount: registrations.filter(
          (registration) => registration.status === "waitlist",
        ).length,
        pendingCount: registrations.filter(
          (registration) => registration.status === "pending",
        ).length,
        entryCount: entries.length,
        /** L'organisateur du club de ce tournoi peut-il le piloter ? */
        canManage: canManageTournament(viewer, tournament),
      });
    }
    return result;
  },
});

export const get = query({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament) return null;

    const venue = tournament.venueId
      ? await ctx.db.get(tournament.venueId)
      : null;
    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const mine = registrations.find(
      (registration) => registration.userId === viewer._id,
    );

    return {
      tournament: {
        _id: tournament._id,
        name: tournament.name,
        description: tournament.description ?? null,
        club: tournament.club ?? null,
        status: tournament.status,
        settings: tournament.settings,
        startDate: tournament.startDate ?? null,
        endDate: tournament.endDate ?? null,
        maxParticipants: tournament.maxParticipants ?? null,
        structureGenerated: tournament.structureGenerated ?? false,
        venueId: tournament.venueId ?? null,
      },
      venue: venue
        ? {
            _id: venue._id,
            name: venue.name,
            address: venue.address ?? null,
            city: venue.city ?? null,
            postalCode: venue.postalCode ?? null,
            phone: venue.phone ?? null,
            email: venue.email ?? null,
            notes: venue.notes ?? null,
          }
        : null,
      viewerRole: roleOfUser(viewer),
      canManage: canManageTournament(viewer, tournament),
      canScore: isStaff(viewer),
      myRegistrationId: mine?._id ?? null,
      myRegistrationStatus: mine?.status ?? null,
      counts: {
        pending: registrations.filter((r) => r.status === "pending").length,
        confirmed: registrations.filter((r) => r.status === "confirmed").length,
        waitlist: registrations.filter((r) => r.status === "waitlist").length,
      },
    };
  },
});

export const registrations = query({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    // Les coordonnées des inscrits ne sont renvoyées qu'aux officiels : les
    // administrateurs partout, les arbitres sur les matchs qui leur sont
    // confiés, et les organisateurs seulement sur les tournois de leur club.
    // Chaque joueur voit les noms, pas les téléphones ni les e-mails des autres.
    const role = roleOfUser(viewer);
    const showContacts =
      role === ROLES.ADMIN ||
      role === ROLES.REFEREE ||
      (role === ROLES.ORGANIZER && sameClub(viewer.club, tournament?.club));
    const grid = await loadLevelGrid(ctx);
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const entries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);

    const entryByRegistration = new Map<Id<"registrations">, Id<"entries">>();
    for (const entry of entries) {
      for (const member of entry.members) {
        entryByRegistration.set(member, entry._id);
      }
    }

    const users = new Map<Id<"users">, Doc<"users">>();
    for (const row of rows) {
      if (row.userId && !users.has(row.userId)) {
        const user = await ctx.db.get(row.userId);
        if (user) users.set(row.userId, user);
      }
    }

    return rows
      .sort((a, b) => a._creationTime - b._creationTime)
      .map((row) => {
        const user = row.userId ? users.get(row.userId) : undefined;
        return {
          _id: row._id,
          playerName: showContacts ? row.playerName : publicName(row.playerName),
          userId: row.userId ?? null,
          email: showContacts ? (user?.email ?? null) : null,
          phone: showContacts ? (user?.phone ?? null) : null,
          club: showContacts ? (user?.club ?? null) : null,
          /** Les coordonnées sont masquées pour ce lecteur. */
          contactsHidden: !showContacts,
          isGuest: !row.userId,
          status: row.status,
          isSeed: row.isSeed ?? false,
          seedRank: row.seedRank ?? null,
          // Le classement du profil prime sur celui saisi à l'inscription.
          federalRanking: user?.level ?? row.federalRanking ?? null,
          licence: user?.licence ?? null,
          // Poids de jeu calculé avec la grille du club.
          weight: effectiveWeight(user, grid),
          weightEstimate: user?.weightEstimate ?? null,
          partnerId: row.partnerId ?? null,
          isJoker: row.isJoker ?? false,
          entryId: entryByRegistration.get(row._id) ?? null,
          reviewedAt: row.reviewedAt ?? null,
          createdAt: row._creationTime,
        };
      });
  },
});

export const entries = query({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    await requireViewer(ctx);
    const grid = await loadLevelGrid(ctx);
    const rows = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const registrationById = new Map(registrations.map((r) => [r._id, r]));

    const profiles = new Map<Id<"users">, Doc<"users">>();
    for (const registration of registrations) {
      if (!registration.userId || profiles.has(registration.userId)) continue;
      const user = await ctx.db.get(registration.userId);
      if (user) profiles.set(registration.userId, user);
    }

    return rows
      // Les équipes éphémères du championnat se pilotent depuis le tableau de
      // bord du championnat, pas depuis la liste des équipes engagées.
      .filter((entry) => entry.leagueDiscipline === undefined)
      .map((entry) => {
      const members = entry.members
        .map((member) => registrationById.get(member))
        .filter((member): member is Doc<"registrations"> => Boolean(member))
        .map((member) => {
          const profile = member.userId ? profiles.get(member.userId) : undefined;
          return {
            _id: member._id,
            playerName: member.playerName,
            userId: member.userId ?? null,
            licence: profile?.licence ?? null,
            level: profile?.level ?? member.federalRanking ?? null,
            weight: effectiveWeight(profile, grid),
            isJoker: member.isJoker ?? false,
          };
        });
      return {
        _id: entry._id,
        name: entry.name,
        poolIndex: entry.poolIndex ?? null,
        seedRank: entry.seedRank ?? null,
        isJoker: entry.isJoker ?? false,
        roundIndex: entry.roundIndex ?? null,
        members,
        teamWeight: members.reduce((total, member) => total + member.weight, 0),
      };
    });
  },
});

/** Registrations of the signed-in player, used by the dashboard. */
export const myRegistrations = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_user", (q) => q.eq("userId", viewer._id))
      .take(200);

    const result = [];
    for (const row of rows) {
      if (row.status === "cancelled") continue;
      const tournament = await ctx.db.get(row.tournamentId);
      if (!tournament) continue;
      result.push({
        registrationId: row._id,
        status: row.status,
        isSeed: row.isSeed ?? false,
        federalRanking: row.federalRanking ?? null,
        tournament: {
          _id: tournament._id,
          name: tournament.name,
          status: tournament.status,
          format: tournament.settings.format,
          startDate: tournament.startDate ?? null,
        },
      });
    }
    return result.sort(
      (a, b) => (b.tournament.startDate ?? 0) - (a.tournament.startDate ?? 0),
    );
  },
});

/* -------------------------------------------------------------------------- */
/*                          Tournaments: administration                       */
/* -------------------------------------------------------------------------- */

export const create = mutation({
  args: {
    name: v.string(),
    description: v.optional(v.string()),
    /** Club organisateur : obligatoire, c'est lui qui borne les droits. */
    club: v.string(),
    venueId: v.optional(v.id("venues")),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    maxParticipants: v.optional(v.number()),
    status: v.optional(tournamentStatusValidator),
    settings: tournamentSettingsValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await requireManager(ctx);
    const name = args.name.trim();
    if (name.length < 3) {
      throw new ConvexError("Donnez un nom au tournoi.");
    }
    const club = resolveClub(viewer, args.club);
    checkSettings(args.settings);
    const tournamentId = await ctx.db.insert("tournaments", {
      name,
      description: optional(args.description),
      club,
      venueId: args.venueId,
      startDate: args.startDate,
      endDate: args.endDate,
      maxParticipants: args.maxParticipants,
      status: args.status ?? "draft",
      settings: args.settings,
      structureGenerated: false,
      createdBy: viewer._id,
    });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.TOURNAMENT_CREATE,
      summary: `a créé le tournoi ${name}`,
      targetType: "tournament",
      targetId: tournamentId,
      targetLabel: name,
      details: [
        { label: "Club", value: club },
        { label: "Format", value: formatLabel(args.settings.format) },
        { label: "Discipline", value: args.settings.discipline },
        ...accessDetails(args.settings),
      ],
    });
    return tournamentId;
  },
});

export const update = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    name: v.string(),
    description: v.optional(v.string()),
    club: v.string(),
    venueId: v.optional(v.id("venues")),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    maxParticipants: v.optional(v.number()),
    status: tournamentStatusValidator,
    settings: tournamentSettingsValidator,
  },
  handler: async (ctx, args) => {
    const { viewer, tournament: before } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    const name = args.name.trim();
    if (name.length < 3) {
      throw new ConvexError("Donnez un nom au tournoi.");
    }
    const club = resolveClub(viewer, args.club);
    checkSettings(args.settings);
    await ctx.db.patch(args.tournamentId, {
      name,
      description: optional(args.description),
      club,
      venueId: args.venueId,
      startDate: args.startDate,
      endDate: args.endDate,
      maxParticipants: args.maxParticipants,
      status: args.status,
      settings: args.settings,
    });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.TOURNAMENT_UPDATE,
      summary: `a modifié le tournoi ${name}`,
      targetType: "tournament",
      targetId: args.tournamentId,
      targetLabel: name,
      details: [
        { label: "Format", value: formatLabel(args.settings.format) },
        ...(before.club !== club
          ? [{ label: "Club", value: `${before.club ?? "—"} → ${club}` }]
          : []),
        ...accessDetails(args.settings),
        ...(before.status !== args.status
          ? [
              {
                label: "Statut",
                value: `${before.status} → ${args.status}`,
              },
            ]
          : []),
      ],
    });
    return args.tournamentId;
  },
});

export const setStatus = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    status: tournamentStatusValidator,
  },
  handler: async (ctx, args) => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    await ctx.db.patch(args.tournamentId, { status: args.status });
    await recordAudit(ctx, {
      actor: viewer,
        action: AUDIT_ACTIONS.TOURNAMENT_STATUS,
      summary: `a passé le tournoi ${tournament.name} en « ${statusLabel(args.status)} »`,
      targetType: "tournament",
      targetId: args.tournamentId,
      targetLabel: tournament.name,
      details: [
        {
          label: "Statut",
          value: `${tournament.status} → ${args.status}`,
        },
      ],
    });
    return args.tournamentId;
  },
});

/* -------------------------------------------------------------------------- */
/*                                Inscriptions                                */
/* -------------------------------------------------------------------------- */

export const register = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    partnerId: v.optional(v.id("users")),
    federalRanking: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament) throw new ConvexError("Tournoi introuvable.");
    if (tournament.status !== "open") {
      throw new ConvexError(
        "Les inscriptions à ce tournoi ne sont pas ouvertes pour le moment.",
      );
    }

    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const existing = rows.find((row) => row.userId === viewer._id);
    const confirmedCount = rows.filter((row) => row.status === "confirmed").length;
    const full =
      tournament.maxParticipants !== undefined &&
      confirmedCount >= tournament.maxParticipants;

    // Si le tournoi demande une validation, la demande n'accorde aucune place :
    // elle reste « en attente » tant qu'un organisateur ne l'a pas tranchée.
    const status: Doc<"registrations">["status"] = tournament.settings
      .registrationApproval
      ? "pending"
      : full
        ? "waitlist"
        : "confirmed";

    if (existing) {
      if (existing.status !== "cancelled") {
        throw new ConvexError("Vous êtes déjà inscrit à ce tournoi.");
      }
      await ctx.db.patch(existing._id, {
        status,
        partnerId: args.partnerId,
        federalRanking: optional(args.federalRanking),
        reviewedBy: undefined,
        reviewedAt: undefined,
      });
      return { registrationId: existing._id, status };
    }

    const registrationId = await ctx.db.insert("registrations", {
      tournamentId: args.tournamentId,
      userId: viewer._id,
      playerName: registrationName(viewer),
      status,
      partnerId: args.partnerId,
      federalRanking: optional(args.federalRanking),
      registeredBy: viewer._id,
    });
    return { registrationId, status };
  },
});

/**
 * Validation d'une inscription par l'organisation : un organisateur du club du
 * tournoi ou un administrateur confirme (ou refuse) une demande en attente.
 * La place est attribuée au moment de la validation : si le tournoi s'est
 * rempli entre-temps, le joueur part en liste d'attente plutôt que d'être
 * confirmé de force.
 */
/**
 * Prévient un joueur de la décision prise sur son inscription : une ligne dans
 * le journal des notifications de l'application mobile, et une alerte sur son
 * téléphone quand il l'a installée. Une inscription héritée sans compte
 * rattaché n'a personne à prévenir.
 */
async function notifyRegistrant(
  ctx: MutationCtx,
  args: {
    userId: Id<"users"> | undefined;
    tournamentId: Id<"tournaments">;
    tournamentName: string;
    title: string;
    body: string;
  },
) {
  if (!args.userId) return;
  await ctx.scheduler.runAfter(0, internal.push.dispatch, {
    userIds: [args.userId],
    kind: "registration",
    title: args.title,
    body: args.body,
    tournamentId: args.tournamentId,
    tournamentName: args.tournamentName,
  });
}

export const reviewRegistration = mutation({
  args: {
    registrationId: v.id("registrations"),
    decision: v.union(v.literal("confirm"), v.literal("reject")),
  },
  handler: async (ctx, args) => {
    const registration = await ctx.db.get(args.registrationId);
    if (!registration) throw new ConvexError("Inscription introuvable.");
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      registration.tournamentId,
    );
    if (registration.status !== "pending") {
      throw new ConvexError(
        "Cette inscription a déjà été traitée : utilisez le statut pour la corriger.",
      );
    }

    if (args.decision === "reject") {
      await ctx.db.patch(args.registrationId, {
        status: "cancelled",
        reviewedBy: viewer._id,
        reviewedAt: Date.now(),
      });
      await recordAudit(ctx, {
        actor: viewer,
        action: AUDIT_ACTIONS.REGISTRATION_REJECT,
        summary: `a refusé l'inscription de ${registration.playerName} au tournoi ${tournament.name}`,
        targetType: "tournament",
        targetId: tournament._id,
        targetLabel: tournament.name,
        details: [{ label: "Joueur", value: registration.playerName }],
      });
      await notifyRegistrant(ctx, {
        userId: registration.userId,
        tournamentId: tournament._id,
        tournamentName: tournament.name,
        title: "Inscription non retenue",
        body: `L'organisation du tournoi ${tournament.name} n'a pas retenu votre inscription.`,
      });
      return { registrationId: args.registrationId, status: "cancelled" as const };
    }

    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
      .take(500);
    const confirmedCount = rows.filter((row) => row.status === "confirmed").length;
    const full =
      tournament.maxParticipants !== undefined &&
      confirmedCount >= tournament.maxParticipants;
    const status: Doc<"registrations">["status"] = full
      ? "waitlist"
      : "confirmed";

    await ctx.db.patch(args.registrationId, {
      status,
      reviewedBy: viewer._id,
      reviewedAt: Date.now(),
    });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.REGISTRATION_APPROVE,
      summary: `a validé l'inscription de ${registration.playerName} au tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: tournament._id,
      targetLabel: tournament.name,
      details: [
        { label: "Joueur", value: registration.playerName },
        { label: "Statut", value: status === "confirmed" ? "Confirmée" : "Liste d'attente" },
      ],
    });
    await notifyRegistrant(ctx, {
      userId: registration.userId,
      tournamentId: tournament._id,
      tournamentName: tournament.name,
      title:
        status === "confirmed"
          ? "Inscription confirmée"
          : "Inscription acceptée, en liste d'attente",
      body:
        status === "confirmed"
          ? `Votre inscription au tournoi ${tournament.name} est confirmée.`
          : `La place est attribuée : vous êtes en liste d'attente pour le tournoi ${tournament.name}.`,
    });
    return { registrationId: args.registrationId, status };
  },
});

/**
 * Les inscriptions en attente sur les tournois que le lecteur gère : de quoi
 * afficher une file d'attente sur le tableau de bord et dans le menu, sans
 * ouvrir chaque tournoi.
 */
export const pendingRegistrations = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    if (!isManager(viewer)) return [];

    const tournaments = await ctx.db.query("tournaments").order("desc").take(100);
    const result = [];
    for (const tournament of tournaments) {
      if (!canManageTournament(viewer, tournament)) continue;
      const registrations = await ctx.db
        .query("registrations")
        .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
        .take(500);
      const pending = registrations
        .filter((registration) => registration.status === "pending")
        .sort((a, b) => a._creationTime - b._creationTime);
      if (pending.length === 0) continue;
      result.push({
        tournamentId: tournament._id,
        tournamentName: tournament.name,
        club: tournament.club ?? null,
        count: pending.length,
        players: pending.slice(0, 12).map((registration) => ({
          _id: registration._id,
          playerName: registration.playerName,
          registeredAt: registration._creationTime,
        })),
      });
    }
    return result;
  },
});

export const cancelOwnRegistration = mutation({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    const mine = rows.find((row) => row.userId === viewer._id);
    if (!mine) throw new ConvexError("Vous n'êtes pas inscrit à ce tournoi.");

    const entries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    if (entries.some((entry) => entry.members.includes(mine._id))) {
      throw new ConvexError(
        "Vous faites partie d'une équipe engagée : contactez un administrateur pour vous retirer.",
      );
    }
    await ctx.db.patch(mine._id, { status: "cancelled" });
  },
});

/**
 * Inscription d'un joueur par l'organisation (ajout au comptoir, joker).
 * Le joueur est toujours un compte du club : on choisit un joueur dans
 * l'autocomplétion, jamais un nom libre, pour que chacun retrouve ses matchs
 * dans son espace et reçoive les notifications du tournoi.
 */
export const addRegistration = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    userId: v.id("users"),
    federalRanking: v.optional(v.string()),
    isJoker: v.optional(v.boolean()),
    status: v.optional(registrationStatusValidator),
  },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament) throw new ConvexError("Tournoi introuvable.");
    const user = await ctx.db.get(args.userId);
    if (!user || user.isAnonymous || user.anonymizedAt || user.deletedAt) {
      throw new ConvexError("Ce joueur n'a pas de compte actif dans l'application.");
    }
    const name = registrationName(user);

    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_tournament_and_user", (q) =>
        q.eq("tournamentId", args.tournamentId).eq("userId", args.userId),
      )
      .take(10);
    if (rows.some((row) => row.status !== "cancelled")) {
      throw new ConvexError(`${name} est déjà inscrit à ce tournoi.`);
    }

    const registrationId = await ctx.db.insert("registrations", {
      tournamentId: args.tournamentId,
      userId: args.userId,
      playerName: name,
      status: args.status ?? "confirmed",
      federalRanking: optional(args.federalRanking),
      isJoker: args.isJoker ?? false,
      registeredBy: staff._id,
    });
    await recordAudit(ctx, {
      actor: staff,
      action: AUDIT_ACTIONS.REGISTRATION_UPDATE,
      summary: `a inscrit ${name} au tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: args.tournamentId,
      targetLabel: tournament.name,
      details: [
        { label: "Joueur", value: name },
        ...(args.isJoker ? [{ label: "Rôle", value: "Joker" }] : []),
      ],
    });
    return registrationId;
  },
});

export const updateRegistration = mutation({
  args: {
    registrationId: v.id("registrations"),
    /**
     * Rattache un compte du club à une inscription héritée qui n'en avait pas
     * (les noms libres ne sont plus acceptés à l'inscription).
     */
    userId: v.optional(v.id("users")),
    status: v.optional(registrationStatusValidator),
    federalRanking: v.optional(v.string()),
    isSeed: v.optional(v.boolean()),
    seedRank: v.optional(v.number()),
    partnerId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const registration = await ctx.db.get(args.registrationId);
    if (!registration) throw new ConvexError("Inscription introuvable.");
    const { viewer } = await requireTournamentManager(
      ctx,
      registration.tournamentId,
    );

    const patch: {
      userId?: Id<"users">;
      playerName?: string;
      status?: Doc<"registrations">["status"];
      federalRanking?: string;
      isSeed?: boolean;
      seedRank?: number;
      partnerId?: Id<"users">;
    } = {};
    if (args.userId !== undefined) {
      const user = await ctx.db.get(args.userId);
      if (!user || user.isAnonymous || user.anonymizedAt || user.deletedAt) {
        throw new ConvexError(
          "Ce joueur n'a pas de compte actif dans l'application.",
        );
      }
      const others = await ctx.db
        .query("registrations")
        .withIndex("by_tournament_and_user", (q) =>
          q
            .eq("tournamentId", registration.tournamentId)
            .eq("userId", args.userId),
        )
        .take(10);
      if (
        others.some(
          (row) => row._id !== args.registrationId && row.status !== "cancelled",
        )
      ) {
        throw new ConvexError(
          `${registrationName(user)} est déjà inscrit à ce tournoi.`,
        );
      }
      patch.userId = args.userId;
      patch.playerName = registrationName(user);
    }
    if (args.status !== undefined) patch.status = args.status;
    if (args.federalRanking !== undefined) {
      patch.federalRanking = optional(args.federalRanking) ?? undefined;
    }
    if (args.isSeed !== undefined) {
      patch.isSeed = args.isSeed;
      if (!args.isSeed) patch.seedRank = undefined;
    }
    if (args.seedRank !== undefined) patch.seedRank = args.seedRank;
    if (args.partnerId !== undefined) {
      patch.partnerId = args.partnerId ?? undefined;
    }

    await ctx.db.patch(args.registrationId, patch);
    const tournament = await ctx.db.get(registration.tournamentId);
    const details = Object.entries(patch).map(([key, value]) => ({
      label: REGISTRATION_FIELD_LABELS[key] ?? key,
      value: formatFieldValue(value),
    }));
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.REGISTRATION_UPDATE,
      summary: `a modifié l'inscription de ${patch.playerName ?? registration.playerName}`,

      targetType: "tournament",
      targetId: registration.tournamentId,
      targetLabel: tournament?.name ?? undefined,
      details,
    });
    return args.registrationId;
  },
});

export const removeRegistration = mutation({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, args) => {
    const found = await ctx.db.get(args.registrationId);
    if (!found) return;
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      found.tournamentId,
    );
    const registration = found;

    const entries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) =>
        q.eq("tournamentId", registration.tournamentId),
      )
      .take(500);
    for (const entry of entries) {
      if (!entry.members.includes(args.registrationId)) continue;
      const members = entry.members.filter((id) => id !== args.registrationId);
      if (members.length === 0) {
        await ctx.db.delete(entry._id);
      } else {
        await ctx.db.patch(entry._id, { members });
      }
    }
    await ctx.db.delete(args.registrationId);
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.REGISTRATION_DELETE,
      summary: `a retiré ${registration.playerName} du tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: registration.tournamentId,
      targetLabel: tournament.name,
      details: [{ label: "Joueur", value: registration.playerName }],
    });
  },
});

/* -------------------------------------------------------------------------- */
/*                             Équipes et jokers                              */
/* -------------------------------------------------------------------------- */

export const createEntry = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    memberIds: v.array(v.id("registrations")),
    name: v.optional(v.string()),
    isJoker: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    await assertNoStructure(ctx, args.tournamentId);

    const names = await resolveMemberNames(ctx, args.memberIds);
    const name =
      args.name?.trim() ||
      (names.length > 0 ? names.join(" / ") : "Équipe sans nom");

    const entryId = await ctx.db.insert("entries", {
      tournamentId: args.tournamentId,
      name,
      members: args.memberIds,
      isJoker: args.isJoker ?? false,
    });
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.REGISTRATION_UPDATE,
      summary: `a engagé l'équipe ${name} dans le tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: args.tournamentId,
      targetLabel: tournament.name,
      details: [
        { label: "Équipe", value: name },
        { label: "Joueurs", value: String(args.memberIds.length) },
      ],
    });
    return entryId;
  },
});

export const updateEntry = mutation({
  args: {
    entryId: v.id("entries"),
    name: v.optional(v.string()),
    addMemberIds: v.optional(v.array(v.id("registrations"))),
    removeMemberIds: v.optional(v.array(v.id("registrations"))),
    isJoker: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) throw new ConvexError("Équipe introuvable.");
    await requireTournamentManager(ctx, entry.tournamentId);
    await assertNoStructure(ctx, entry.tournamentId);

    const members = new Set(entry.members);
    for (const id of args.removeMemberIds ?? []) members.delete(id);
    for (const id of args.addMemberIds ?? []) members.add(id);

    // A player can only play for one entry of the tournament.
    const tournamentEntries = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) =>
        q.eq("tournamentId", entry.tournamentId),
      )
      .take(500);
    for (const other of tournamentEntries) {
      if (other._id === entry._id) continue;
      for (const id of args.addMemberIds ?? []) {
        if (!other.members.includes(id)) continue;
        const otherMembers = other.members.filter((member) => member !== id);
        if (otherMembers.length === 0) {
          await ctx.db.delete(other._id);
        } else {
          await ctx.db.patch(other._id, { members: otherMembers });
        }
      }
    }

    const memberIds = [...members];
    if (memberIds.length === 0) {
      await ctx.db.delete(entry._id);
      return null;
    }
    const names = await resolveMemberNames(ctx, memberIds);
    await ctx.db.patch(entry._id, {
      members: memberIds,
      name:
        args.name?.trim() ||
        (entry.name && members.size === entry.members.length
          ? entry.name
          : names.join(" / ")),
      isJoker: args.isJoker ?? entry.isJoker,
    });
    return entry._id;
  },
});

export const deleteEntry = mutation({
  args: { entryId: v.id("entries") },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) return;
    const { viewer } = await requireTournamentManager(ctx, entry.tournamentId);
    await assertNoStructure(ctx, entry.tournamentId);
    await ctx.db.delete(args.entryId);
    const tournament = await ctx.db.get(entry.tournamentId);
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.REGISTRATION_DELETE,
      summary: `a dissous l'équipe ${entry.name} du tournoi ${tournament?.name ?? ""}`,
      targetType: "tournament",
      targetId: entry.tournamentId,
      targetLabel: tournament?.name ?? undefined,
      details: [{ label: "Équipe", value: entry.name }],
    });
  },
});

/**
 * Builds the engaged entries from the confirmed registrations. For doubles and
 * team tournaments the draw follows the modality chosen by the administrators:
 * automatic (random) or driven by the partner each player asked for.
 */
export const generateTeams = mutation({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    await assertNoStructure(ctx, args.tournamentId);

    const existing = await ctx.db
      .query("entries")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    for (const entry of existing) await ctx.db.delete(entry._id);

    const registrations = await confirmedRegistrations(ctx, args.tournamentId);
    if (registrations.length < 2) {
      throw new ConvexError(
        "Il faut au moins deux joueurs confirmés pour composer les équipes.",
      );
    }

    const settings = tournament.settings;
    const discipline = settings.discipline;
    const teamSize = discipline === "singles" ? 1 : Math.max(2, settings.teamSize);
    const seed = hashSeed(`${args.tournamentId}:${registrations.length}`);
    const grid = await loadLevelGrid(ctx);

    const groups: Doc<"registrations">[][] = [];

    if (teamSize === 1) {
      for (const registration of registrations) groups.push([registration]);
    } else {
      const remaining = [...registrations];
      const take = (id: Id<"registrations"> | undefined) => {
        if (!id) return undefined;
        const index = remaining.findIndex((item) => item._id === id);
        if (index === -1) return undefined;
        return remaining.splice(index, 1)[0];
      };

      if (settings.teamFormation === "player_choice") {
        // Mutual partner requests first, then one-way requests.
        for (const registration of [...remaining]) {
          if (!remaining.includes(registration)) continue;
          const partner = remaining.find(
            (item) =>
              item._id !== registration._id &&
              item.userId !== undefined &&
              item.userId === registration.partnerId &&
              item.partnerId === registration.userId,
          );
          if (!partner) continue;
          take(registration._id);
          take(partner._id);
          groups.push([registration, partner]);
        }
        for (const registration of [...remaining]) {
          if (!remaining.includes(registration)) continue;
          const wanted = registration.partnerId;
          if (!wanted) continue;
          const partner = remaining.find(
            (item) => item._id !== registration._id && item.userId === wanted,
          );
          if (!partner) continue;
          take(registration._id);
          take(partner._id);
          groups.push([registration, partner]);
        }
      }

      // Reste des joueurs : équilibrage à partir de la grille des classements.
      const pool = seededShuffle(remaining.splice(0, remaining.length), seed);
      const profiles = new Map<Id<"users">, Doc<"users">>();
      for (const registration of pool) {
        if (!registration.userId) continue;
        const user = await ctx.db.get(registration.userId);
        if (user) profiles.set(registration.userId, user);
      }
      const { groups: paired, leftovers } = buildPairs(
        pool.map((registration) => {
          const profile = registration.userId
            ? profiles.get(registration.userId)
            : undefined;
          return {
            item: registration,
            weight: effectiveWeight(profile, grid),
            gender: profile?.gender ?? null,
          };
        }),
        {
          mode: settings.pairingMode ?? "balanced",
          teamSize,
          // En double mixte, une paire reste une femme et un homme.
          genderAware: discipline === "mixed_doubles",
        },
      );
      for (const group of paired) groups.push(group);
      // Joueurs sans partenaire (nombre impair, mixte déséquilibré) : ils
      // restent engagés seuls et seront complétés depuis l'onglet Équipes.
      for (const leftover of leftovers) groups.push([leftover]);
    }

    let teamNumber = 1;
    for (const group of groups) {
      if (group.length === 0) continue;
      const name =
        group.length <= 2
          ? group.map((registration) => registration.playerName).join(" / ")
          : `Équipe ${teamNumber}`;
      await ctx.db.insert("entries", {
        tournamentId: args.tournamentId,
        name,
        members: group.map((registration) => registration._id),
        seedRank: group.find((registration) => registration.isSeed)?.seedRank,
      });
      teamNumber += 1;
    }
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.TOURNAMENT_STRUCTURE,
      summary: `a composé les équipes du tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: args.tournamentId,
      targetLabel: tournament.name,
      details: [
        { label: "Équipes", value: String(groups.length) },
        {
          label: "Formation",
          value:
            settings.teamFormation === "player_choice"
              ? "selon les partenaires demandés"
              : "automatique",
        },
      ],
    });
    return groups.length;
  },
});

async function resolveMemberNames(
  ctx: MutationCtx,
  memberIds: Id<"registrations">[],
) {
  const names: string[] = [];
  for (const id of memberIds) {
    const registration = await ctx.db.get(id);
    if (registration) names.push(registration.playerName);
  }
  return names;
}
