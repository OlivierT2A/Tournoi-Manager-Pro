import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { canManageTournament, requireViewer } from "./permissions";

/**
 * Championnat.
 *
 * Un tournoi « championnat » ne se joue ni en poules ni en tableau final : il
 * ouvre un tableau simple et/ou un tableau double pour toute l'année. Les
 * joueurs forment une **équipe éphémère** — seuls en simple, à deux en double,
 * sans aucune contrainte de sexe — puis défient une autre équipe déjà formée.
 * L'équipe défiée accepte, le match se joue, un joueur saisit le score et
 * l'équipe adverse le valide. Le classement se met à jour à chaque match, puis
 * l'équipe est dissoute et chacun reforme une équipe pour le match suivant.
 *
 * Une équipe éphémère est une entrée (`entries`) portant ses champs `league*` :
 * elle réutilise ainsi la saisie de score et la validation adverse des autres
 * formats, et le match reste lisible une fois l'équipe dissoute.
 */

type Ctx = QueryCtx | MutationCtx;

const disciplineValidator = v.union(
  v.literal("singles"),
  v.literal("doubles"),
);
type LeagueDiscipline = "singles" | "doubles";

/** Une équipe encore engagée dans un tableau : elle occupe ses joueurs. */
const ACTIVE_STATUSES = ["waiting", "challenged", "playing"] as const;

function isActive(entry: Doc<"entries">): boolean {
  return (
    entry.leagueStatus !== undefined &&
    (ACTIVE_STATUSES as readonly string[]).includes(entry.leagueStatus)
  );
}

function isLeagueEntry(entry: Doc<"entries">): boolean {
  return entry.leagueDiscipline !== undefined;
}

/** Charge un tournoi en vérifiant qu'il s'agit bien d'un championnat. */
async function loadChampionship(
  ctx: Ctx,
  tournamentId: Id<"tournaments">,
): Promise<Doc<"tournaments">> {
  const tournament = await ctx.db.get(tournamentId);
  if (!tournament) throw new ConvexError("Tournoi introuvable.");
  if (tournament.settings.format !== "championship") {
    throw new ConvexError("Ce tournoi n'est pas un championnat.");
  }
  return tournament;
}

function assertLadderOpen(
  tournament: Doc<"tournaments">,
  discipline: LeagueDiscipline,
): void {
  const open = tournament.settings.leagueDisciplines ?? [];
  if (!open.includes(discipline)) {
    throw new ConvexError(
      discipline === "singles"
        ? "Le tableau simple n'est pas ouvert dans ce championnat."
        : "Le tableau double n'est pas ouvert dans ce championnat.",
    );
  }
}

/**
 * Conduite du championnat par l'organisation.
 *
 * Un arbitre, un organisateur du club ou un administrateur agit comme un joueur
 * — il forme une équipe pour un joueur, lance ou accepte un défi, crée un match
 * directement et tranche un score. L'arbitre et l'administrateur interviennent
 * partout, l'organisateur reste sur les tournois de son club.
 */
function canDriveChampionship(
  viewer: Doc<"users">,
  tournament: Doc<"tournaments">,
): boolean {
  const role = viewer.role;
  if (role === "admin" || role === "referee") return true;
  if (role === "organizer") return canManageTournament(viewer, tournament);
  return false;
}

async function confirmedRegistrations(
  ctx: Ctx,
  tournamentId: Id<"tournaments">,
): Promise<Doc<"registrations">[]> {
  const rows = await ctx.db
    .query("registrations")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .take(500);
  return rows.filter((row) => row.status === "confirmed");
}

async function registrationOf(
  ctx: Ctx,
  tournamentId: Id<"tournaments">,
  userId: Id<"users">,
): Promise<Doc<"registrations"> | null> {
  const rows = await confirmedRegistrations(ctx, tournamentId);
  return rows.find((row) => row.userId === userId) ?? null;
}

/** Équipes éphémères d'un tournoi, tous tableaux confondus. */
async function leagueEntries(
  ctx: Ctx,
  tournamentId: Id<"tournaments">,
): Promise<Doc<"entries">[]> {
  const rows = await ctx.db
    .query("entries")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournamentId))
    .take(500);
  return rows.filter(isLeagueEntry);
}

async function isMember(
  ctx: Ctx,
  entry: Doc<"entries">,
  userId: Id<"users">,
): Promise<boolean> {
  for (const memberId of entry.members) {
    const registration = await ctx.db.get(memberId);
    if (registration?.userId === userId) return true;
  }
  return false;
}

async function memberUserIds(
  ctx: Ctx,
  entry: Doc<"entries">,
): Promise<Id<"users">[]> {
  const ids: Id<"users">[] = [];
  for (const memberId of entry.members) {
    const registration = await ctx.db.get(memberId);
    if (registration?.userId && registration.status === "confirmed") {
      ids.push(registration.userId);
    }
  }
  return ids;
}

/** Refuse qu'un joueur soit engagé dans deux équipes actives du même tableau. */
function assertMembersFree(
  entries: Doc<"entries">[],
  discipline: LeagueDiscipline,
  memberIds: Id<"registrations">[],
): void {
  for (const entry of entries) {
    if (entry.leagueDiscipline !== discipline) continue;
    if (!isActive(entry)) continue;
    if (entry.members.some((member) => memberIds.includes(member))) {
      throw new ConvexError(
        "Un des joueurs est déjà engagé dans une équipe de ce tableau. Dissolvez-la ou terminez son match.",
      );
    }
  }
}

/**
 * Crée le match d'un championnat entre deux équipes éphémères déjà formées, et
 * place les deux équipes « en jeu ». Utilisé par l'acceptation d'un défi comme
 * par l'organisation qui annonce un match directement.
 */
async function insertLeagueMatch(
  ctx: MutationCtx,
  tournament: Doc<"tournaments">,
  teamA: Doc<"entries">,
  teamB: Doc<"entries">,
  discipline: LeagueDiscipline,
): Promise<Id<"matches">> {
  const matches = await ctx.db
    .query("matches")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
    .take(500);
  const order =
    matches.reduce((max, match) => Math.max(max, match.order), 0) + 1;

  const matchId = await ctx.db.insert("matches", {
    tournamentId: tournament._id,
    order,
    phase: "league",
    round: 1,
    label: `${teamA.name} vs ${teamB.name}`,
    entryA: teamA._id,
    entryB: teamB._id,
    status: "scheduled",
    discipline,
    updatedAt: Date.now(),
  });

  await ctx.db.patch(teamA._id, { leagueStatus: "playing" });
  await ctx.db.patch(teamB._id, { leagueStatus: "playing" });
  return matchId;
}

/* -------------------------------------------------------------------------- */
/*                                   Queries                                  */
/* -------------------------------------------------------------------------- */

/**
 * Le tableau de bord du championnat : les équipes en attente, les défis en
 * cours et les joueurs disponibles pour composer une équipe. Les matchs, eux,
 * sont lus via `matches.list`, qui sait déjà dire de quel côté du filet on joue.
 */
export const board = query({
  args: { tournamentId: v.id("tournaments") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tournament = await ctx.db.get(args.tournamentId);
    if (!tournament || tournament.settings.format !== "championship") {
      return null;
    }

    const disciplines = (tournament.settings.leagueDisciplines ?? []).filter(
      (item): item is LeagueDiscipline =>
        item === "singles" || item === "doubles",
    );

    const registrations = await confirmedRegistrations(ctx, args.tournamentId);
    const registrationById = new Map(
      registrations.map((row) => [row._id, row]),
    );
    const mine =
      registrations.find((row) => row.userId === viewer._id) ?? null;

    const entries = await leagueEntries(ctx, args.tournamentId);
    const challenges = await ctx.db
      .query("leagueChallenges")
      .withIndex("by_tournament_and_status", (q) =>
        q.eq("tournamentId", args.tournamentId).eq("status", "pending"),
      )
      .take(500);

    const nameOf = (entry: Doc<"entries">) => entry.name;
    const memberNames = (entry: Doc<"entries">) =>
      entry.members
        .map((memberId) => registrationById.get(memberId)?.playerName)
        .filter((name): name is string => Boolean(name));

    return {
      disciplines,
      myRegistrationId: mine?._id ?? null,
      canManage: canManageTournament(viewer, tournament),
      /** L'organisation peut conduire le championnat sans jouer elle-même. */
      canDrive: canDriveChampionship(viewer, tournament),
      players: registrations
        .map((row) => ({
          registrationId: row._id,
          name: row.playerName,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      teams: entries
        .filter(isActive)
        .map((entry) => ({
          entryId: entry._id,
          discipline: entry.leagueDiscipline as LeagueDiscipline,
          name: entry.name,
          status: entry.leagueStatus as
            | "waiting"
            | "challenged"
            | "playing",
          memberIds: entry.members,
          memberNames: memberNames(entry),
          createdBy: entry.createdBy ?? null,
          mine: mine ? entry.members.includes(mine._id) : false,
          createdAt: entry.createdAt ?? entry._creationTime,
        })),
      challenges: challenges.map((challenge) => {
        const challenger = entries.find(
          (entry) => entry._id === challenge.challengerEntry,
        );
        const opponent = entries.find(
          (entry) => entry._id === challenge.opponentEntry,
        );
        const onChallenger = mine
          ? (challenger?.members.includes(mine._id) ?? false)
          : false;
        const onOpponent = mine
          ? (opponent?.members.includes(mine._id) ?? false)
          : false;
        return {
          challengeId: challenge._id,
          discipline: challenge.discipline as LeagueDiscipline,
          challengerEntry: challenge.challengerEntry,
          challengerName: challenger ? nameOf(challenger) : "Équipe dissoute",
          opponentEntry: challenge.opponentEntry,
          opponentName: opponent ? nameOf(opponent) : "Équipe dissoute",
          message: challenge.message ?? null,
          createdAt: challenge.createdAt,
          mine: onChallenger || onOpponent,
          myRole: onChallenger
            ? ("challenger" as const)
            : onOpponent
              ? ("opponent" as const)
              : null,
        };
      }),
    };
  },
});

/* -------------------------------------------------------------------------- */
/*                                  Mutations                                 */
/* -------------------------------------------------------------------------- */

/** Forme une équipe éphémère : seul en simple, avec un partenaire en double. */
export const formTeam = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    discipline: disciplineValidator,
    partnerRegistrationId: v.optional(v.id("registrations")),
    /**
     * Organisation : forme l'équipe à la place d'un joueur (accueil au
     * gymnase, joueur sans téléphone). Réservé aux arbitres, organisateurs et
     * administrateurs.
     */
    playerRegistrationId: v.optional(v.id("registrations")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tournament = await loadChampionship(ctx, args.tournamentId);
    assertLadderOpen(tournament, args.discipline);

    const registrations = await confirmedRegistrations(ctx, args.tournamentId);
    let mine = await registrationOf(ctx, args.tournamentId, viewer._id);
    if (args.playerRegistrationId) {
      if (!canDriveChampionship(viewer, tournament)) {
        throw new ConvexError(
          "Seule l'organisation peut former une équipe pour un joueur.",
        );
      }
      mine =
        registrations.find((row) => row._id === args.playerRegistrationId) ??
        null;
      if (!mine) {
        throw new ConvexError("Ce joueur n'est pas inscrit dans ce championnat.");
      }
    }
    if (!mine) {
      throw new ConvexError(
        "Inscrivez-vous d'abord dans ce championnat pour former une équipe.",
      );
    }
    let members: Id<"registrations">[] = [mine._id];
    if (args.discipline === "doubles") {
      const partnerId = args.partnerRegistrationId;
      if (!partnerId) {
        throw new ConvexError("Choisissez votre partenaire de double.");
      }
      if (partnerId === mine._id) {
        throw new ConvexError(
          "Votre partenaire doit être un autre joueur que vous.",
        );
      }
      if (!registrations.some((row) => row._id === partnerId)) {
        throw new ConvexError(
          "Ce joueur n'est pas inscrit dans ce championnat.",
        );
      }
      members = [mine._id, partnerId];
    }

    const existing = await leagueEntries(ctx, args.tournamentId);
    assertMembersFree(existing, args.discipline, members);

    // Les partenaires peuvent être de sexes différents ou non : aucune
    // contrainte, toutes les combinaisons sont acceptées.
    const name = members
      .map(
        (memberId) =>
          registrations.find((row) => row._id === memberId)?.playerName,
      )
      .filter((item): item is string => Boolean(item))
      .join(" / ");

    const entryId = await ctx.db.insert("entries", {
      tournamentId: args.tournamentId,
      name: name || "Équipe",
      members,
      leagueDiscipline: args.discipline,
      leagueStatus: "waiting",
      createdBy: viewer._id,
      createdAt: Date.now(),
    });
    return entryId;
  },
});

/** Dissout l'équipe éphémère du joueur, tant qu'aucun défi ne l'engage. */
export const cancelTeam = mutation({
  args: { entryId: v.id("entries") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const entry = await ctx.db.get(args.entryId);
    if (!entry || !isLeagueEntry(entry)) {
      throw new ConvexError("Équipe introuvable.");
    }
    const tournament = await loadChampionship(ctx, entry.tournamentId);
    const manager = canDriveChampionship(viewer, tournament);
    if (!manager && entry.createdBy !== viewer._id) {
      throw new ConvexError(
        "Seul le joueur qui a formé l'équipe peut la dissoudre.",
      );
    }
    if (entry.leagueStatus === "challenged" || entry.leagueStatus === "playing") {
      throw new ConvexError(
        "Cette équipe est engagée dans un défi : annulez le défi avant de la dissoudre.",
      );
    }
    await ctx.db.delete(entry._id);
    return null;
  },
});

/** Défie une équipe déjà formée. */
export const challenge = mutation({
  args: {
    challengerEntryId: v.id("entries"),
    opponentEntryId: v.id("entries"),
    message: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    if (args.challengerEntryId === args.opponentEntryId) {
      throw new ConvexError("Une équipe ne peut pas se défier elle-même.");
    }
    const challenger = await ctx.db.get(args.challengerEntryId);
    const opponent = await ctx.db.get(args.opponentEntryId);
    if (!challenger || !opponent) {
      throw new ConvexError("Équipe introuvable.");
    }
    if (!isLeagueEntry(challenger) || !isLeagueEntry(opponent)) {
      throw new ConvexError("Ces équipes ne sont pas des équipes de championnat.");
    }
    if (challenger.tournamentId !== opponent.tournamentId) {
      throw new ConvexError("Ces deux équipes ne jouent pas le même tournoi.");
    }
    const tournament = await loadChampionship(ctx, challenger.tournamentId);

    const manager = canDriveChampionship(viewer, tournament);
    if (!manager && !(await isMember(ctx, challenger, viewer._id))) {
      throw new ConvexError(
        "Seuls les joueurs de l'équipe qui défie peuvent lancer le défi.",
      );
    }
    if (
      challenger.leagueDiscipline !== opponent.leagueDiscipline
    ) {
      throw new ConvexError("Les deux équipes doivent jouer le même tableau.");
    }
    if (challenger.leagueStatus !== "waiting") {
      throw new ConvexError(
        "Votre équipe est déjà engagée dans un défi ou un match.",
      );
    }
    if (opponent.leagueStatus !== "waiting") {
      throw new ConvexError(
        "Cette équipe est déjà engagée dans un défi ou un match.",
      );
    }

    const challengeId = await ctx.db.insert("leagueChallenges", {
      tournamentId: challenger.tournamentId,
      discipline: challenger.leagueDiscipline as LeagueDiscipline,
      challengerEntry: challenger._id,
      opponentEntry: opponent._id,
      message: args.message?.trim() || undefined,
      status: "pending",
      createdBy: viewer._id,
      createdAt: Date.now(),
    });
    await ctx.db.patch(challenger._id, { leagueStatus: "challenged" });
    await ctx.db.patch(opponent._id, { leagueStatus: "challenged" });

    const recipients = await memberUserIds(ctx, opponent);
    if (recipients.length > 0) {
      await ctx.scheduler.runAfter(0, internal.push.dispatch, {
        userIds: recipients,
        kind: "match",
        title: "Un défi vous attend",
        body: `${challenger.name} défie votre équipe dans ${tournament.name}. Ouvrez le championnat pour accepter ou refuser.`,
        tournamentId: tournament._id,
        tournamentName: tournament.name,
      });
    }
    return challengeId;
  },
});

/** Accepte ou refuse un défi reçu. Accepter crée le match du championnat. */
export const respondChallenge = mutation({
  args: { challengeId: v.id("leagueChallenges"), accept: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const challenge = await ctx.db.get(args.challengeId);
    if (!challenge) throw new ConvexError("Défi introuvable.");
    if (challenge.status !== "pending") {
      throw new ConvexError("Ce défi n'est plus en attente.");
    }
    const tournament = await loadChampionship(ctx, challenge.tournamentId);
    const challenger = await ctx.db.get(challenge.challengerEntry);
    const opponent = await ctx.db.get(challenge.opponentEntry);
    if (!challenger || !opponent) {
      throw new ConvexError("Une des équipes de ce défi n'existe plus.");
    }

    const manager = canDriveChampionship(viewer, tournament);
    if (!manager && !(await isMember(ctx, opponent, viewer._id))) {
      throw new ConvexError(
        "Seuls les joueurs de l'équipe défiée peuvent répondre au défi.",
      );
    }

    if (!args.accept) {
      await ctx.db.patch(challenge._id, {
        status: "declined",
        respondedBy: viewer._id,
        respondedAt: Date.now(),
      });
      await ctx.db.patch(challenger._id, { leagueStatus: "waiting" });
      await ctx.db.patch(opponent._id, { leagueStatus: "waiting" });
      const recipients = await memberUserIds(ctx, challenger);
      if (recipients.length > 0) {
        await ctx.scheduler.runAfter(0, internal.push.dispatch, {
          userIds: recipients,
          kind: "match",
          title: "Défi refusé",
          body: `${opponent.name} a refusé votre défi. Vous pouvez défier une autre équipe.`,
          tournamentId: tournament._id,
          tournamentName: tournament.name,
        });
      }
      return { status: "declined" as const, matchId: null };
    }

    const matchId = await insertLeagueMatch(
      ctx,
      tournament,
      challenger,
      opponent,
      challenge.discipline,
    );

    await ctx.db.patch(challenge._id, {
      status: "accepted",
      matchId,
      respondedBy: viewer._id,
      respondedAt: Date.now(),
    });

    const recipients = await memberUserIds(ctx, challenger);
    if (recipients.length > 0) {
      await ctx.scheduler.runAfter(0, internal.push.dispatch, {
        userIds: recipients,
        kind: "match",
        title: "Défi accepté",
        body: `${opponent.name} a accepté votre défi. Bon match ! Le score est à saisir puis à valider par l'équipe adverse.`,
        tournamentId: tournament._id,
        tournamentName: tournament.name,
      });
    }
    return { status: "accepted" as const, matchId };
  },
});

/** Annule un défi encore en attente, du côté qui l'a lancé. */
export const cancelChallenge = mutation({
  args: { challengeId: v.id("leagueChallenges") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const challenge = await ctx.db.get(args.challengeId);
    if (!challenge) return null;
    if (challenge.status !== "pending") {
      throw new ConvexError("Ce défi n'est plus en attente.");
    }
    const tournament = await loadChampionship(ctx, challenge.tournamentId);
    const challenger = await ctx.db.get(challenge.challengerEntry);
    const manager = canDriveChampionship(viewer, tournament);
    if (
      !manager &&
      (!challenger || !(await isMember(ctx, challenger, viewer._id)))
    ) {
      throw new ConvexError(
        "Seule l'équipe qui a lancé le défi peut l'annuler.",
      );
    }
    await ctx.db.patch(challenge._id, {
      status: "cancelled",
      respondedBy: viewer._id,
      respondedAt: Date.now(),
    });
    if (challenger) {
      await ctx.db.patch(challenger._id, { leagueStatus: "waiting" });
    }
    const opponent = await ctx.db.get(challenge.opponentEntry);
    if (opponent) {
      await ctx.db.patch(opponent._id, { leagueStatus: "waiting" });
    }
    return null;
  },
});

/**
 * Organisation : crée directement le match de deux équipes en attente, sans
 * passer par un défi à accepter.
 *
 * C'est le geste du bord du terrain : les deux équipes sont d'accord, l'arbitre
 * ou l'organisateur annonce le match, les joueurs n'ont plus qu'à saisir le
 * score et à le faire valider par l'adversaire.
 */
export const createLeagueMatch = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    entryA: v.id("entries"),
    entryB: v.id("entries"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tournament = await loadChampionship(ctx, args.tournamentId);
    if (!canDriveChampionship(viewer, tournament)) {
      throw new ConvexError(
        "Seuls les arbitres, les organisateurs et les administrateurs peuvent créer un match.",
      );
    }
    if (args.entryA === args.entryB) {
      throw new ConvexError("Choisissez deux équipes différentes.");
    }
    const teamA = await ctx.db.get(args.entryA);
    const teamB = await ctx.db.get(args.entryB);
    if (!teamA || !teamB) throw new ConvexError("Équipe introuvable.");
    if (!isLeagueEntry(teamA) || !isLeagueEntry(teamB)) {
      throw new ConvexError(
        "Ces équipes ne sont pas des équipes de championnat.",
      );
    }
    if (
      teamA.tournamentId !== args.tournamentId ||
      teamB.tournamentId !== args.tournamentId
    ) {
      throw new ConvexError("Ces deux équipes ne jouent pas le même tournoi.");
    }
    if (teamA.leagueDiscipline !== teamB.leagueDiscipline) {
      throw new ConvexError("Les deux équipes doivent jouer le même tableau.");
    }
    if (teamA.leagueStatus !== "waiting" || teamB.leagueStatus !== "waiting") {
      throw new ConvexError(
        "Les deux équipes doivent être en attente d'un adversaire.",
      );
    }

    const discipline = teamA.leagueDiscipline as LeagueDiscipline;
    assertLadderOpen(tournament, discipline);
    const matchId = await insertLeagueMatch(
      ctx,
      tournament,
      teamA,
      teamB,
      discipline,
    );

    const recipients = [
      ...(await memberUserIds(ctx, teamA)),
      ...(await memberUserIds(ctx, teamB)),
    ];
    if (recipients.length > 0) {
      await ctx.scheduler.runAfter(0, internal.push.dispatch, {
        userIds: recipients,
        kind: "match",
        title: "Votre match est prêt",
        body: `${teamA.name} affronte ${teamB.name} dans ${tournament.name}. Saisissez le score puis faites-le valider par l'équipe adverse.`,
        tournamentId: tournament._id,
        tournamentName: tournament.name,
      });
    }
    return matchId;
  },
});
