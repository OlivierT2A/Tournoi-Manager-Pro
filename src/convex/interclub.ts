import { ConvexError, v } from "convex/values";
import { AUDIT_ACTIONS } from "../lib/audit";
import { recordAudit } from "./audit";
import {
  INTERCLUB_DISCIPLINES,
  disciplineLabel,
} from "../lib/badminton";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation } from "./_generated/server";
import { requireTournamentManager } from "./permissions";

type Ctx = QueryCtx | MutationCtx;

/* -------------------------------------------------------------------------- */
/*                              Modèle interéquipes                            */
/* -------------------------------------------------------------------------- */

/**
 * Une rencontre oppose deux équipes du club sur une suite de matchs (SH, SD,
 * DH, DD, MX). Chaque match vaut un point pour l'équipe qui le gagne ; quand
 * tous les matchs sont joués, l'équipe qui en a remporté le plus marque les
 * points de rencontre fixés dans les modalités du tournoi.
 */
export type InterclubRow = {
  rank: number;
  entryId: Id<"entries">;
  name: string;
  encountersPlayed: number;
  encountersWon: number;
  encountersDrawn: number;
  encountersLost: number;
  matchWins: number;
  matchLosses: number;
  points: number;
};

/** Les disciplines prévues par une rencontre, avec un repli sûr. */
export function encounterDisciplines(
  settings: Doc<"tournaments">["settings"],
): string[] {
  const configured = settings.interclubDisciplines ?? [];
  return configured.length > 0 ? configured : [...INTERCLUB_DISCIPLINES];
}

/**
 * Classement par équipes : d'abord les points de rencontre, puis le nombre de
 * matchs individuels remportés.
 */
export async function computeInterclubStandings(
  ctx: Ctx,
  tournament: Doc<"tournaments">,
): Promise<InterclubRow[]> {
  const teams = await ctx.db
    .query("entries")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
    .take(500);
  const matches = await ctx.db
    .query("matches")
    .withIndex("by_tournament", (q) => q.eq("tournamentId", tournament._id))
    .take(500);

  const rows = new Map<Id<"entries">, InterclubRow>();
  for (const team of teams) {
    rows.set(team._id, {
      rank: 0,
      entryId: team._id,
      name: team.name,
      encountersPlayed: 0,
      encountersWon: 0,
      encountersDrawn: 0,
      encountersLost: 0,
      matchWins: 0,
      matchLosses: 0,
      points: 0,
    });
  }

  const byEncounter = new Map<number, Doc<"matches">[]>();
  for (const match of matches) {
    if (match.phase !== "interclub") continue;
    const index = match.encounterIndex ?? 0;
    const bucket = byEncounter.get(index) ?? [];
    bucket.push(match);
    byEncounter.set(index, bucket);
  }

  const { interclubWin, interclubDraw, interclubLoss } = tournament.settings;

  for (const encounter of [...byEncounter.values()]) {
    let winsA = 0;
    let winsB = 0;
    for (const match of encounter) {
      if (match.status !== "finished") continue;
      if (!match.entryA || !match.entryB) continue;
      const scoreA = match.scoreA ?? 0;
      const scoreB = match.scoreB ?? 0;
      if (scoreA === scoreB) continue;
      const winner = scoreA > scoreB ? match.entryA : match.entryB;
      const loser = scoreA > scoreB ? match.entryB : match.entryA;
      const winnerRow = rows.get(winner);
      const loserRow = rows.get(loser);
      if (winnerRow) winnerRow.matchWins += 1;
      if (loserRow) loserRow.matchLosses += 1;
      if (winner === match.entryA) winsA += 1;
      else winsB += 1;
    }

    // Une rencontre ne compte qu'une fois tous ses matchs saisis.
    if (encounter.some((match) => match.status !== "finished")) continue;
    const first = encounter[0];
    if (!first?.entryA || !first?.entryB) continue;
    const teamA = rows.get(first.entryA);
    const teamB = rows.get(first.entryB);
    if (!teamA || !teamB) continue;

    teamA.encountersPlayed += 1;
    teamB.encountersPlayed += 1;
    if (winsA === winsB) {
      teamA.encountersDrawn += 1;
      teamB.encountersDrawn += 1;
      teamA.points += interclubDraw;
      teamB.points += interclubDraw;
    } else {
      const winner = winsA > winsB ? teamA : teamB;
      const loser = winsA > winsB ? teamB : teamA;
      winner.encountersWon += 1;
      loser.encountersLost += 1;
      winner.points += interclubWin;
      loser.points += interclubLoss;
    }
  }

  const list = [...rows.values()];
  list.sort(
    (a, b) =>
      b.points - a.points ||
      b.matchWins - a.matchWins ||
      a.matchLosses - b.matchLosses ||
      a.name.localeCompare(b.name),
  );
  list.forEach((row, index) => {
    row.rank = index + 1;
  });
  return list;
}

/* -------------------------------------------------------------------------- */
/*                          Gestion des rencontres                            */
/* -------------------------------------------------------------------------- */

/** Une rencontre = une suite de matchs, un par discipline, entre deux équipes. */
export const createEncounter = mutation({
  args: {
    tournamentId: v.id("tournaments"),
    entryA: v.id("entries"),
    entryB: v.id("entries"),
  },
  handler: async (ctx, args) => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    if (tournament.settings.format !== "interclub") {
      throw new ConvexError(
        "Les rencontres par équipes sont réservées aux tournois interéquipes.",
      );
    }
    if (args.entryA === args.entryB) {
      throw new ConvexError("Choisissez deux équipes différentes.");
    }

    const existing = await ctx.db
      .query("matches")
      .withIndex("by_tournament_and_order", (q) =>
        q.eq("tournamentId", args.tournamentId),
      )
      .take(500);
    const encountresUsed = existing
      .filter((match) => match.phase === "interclub")
      .map((match) => match.encounterIndex ?? 0);
    const encounterIndex =
      encountresUsed.length > 0 ? Math.max(...encountresUsed) + 1 : 0;

    const disciplines = encounterDisciplines(tournament.settings);
    let order = existing.reduce((max, match) => Math.max(max, match.order), 0);

    for (const code of disciplines) {
      order += 1;
      await ctx.db.insert("matches", {
        tournamentId: args.tournamentId,
        order,
        phase: "interclub",
        round: encounterIndex + 1,
        encounterIndex,
        discipline: code,
        label: `Rencontre ${encounterIndex + 1} · ${disciplineLabel(code)}`,
        entryA: args.entryA,
        entryB: args.entryB,
        status: "scheduled",
      });
    }

    if (!tournament.structureGenerated) {
      await ctx.db.patch(tournament._id, {
        structureGenerated: true,
        status: tournament.status === "finished" ? "finished" : "running",
      });
    }

    const teamA = await ctx.db.get(args.entryA);
    const teamB = await ctx.db.get(args.entryB);
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.ENCOUNTER_CREATE,
      summary: `a créé la rencontre ${encounterIndex + 1} du tournoi ${tournament.name}`,
      targetType: "tournament",
      targetId: tournament._id,
      targetLabel: tournament.name,
      details: [
        { label: "Équipe A", value: teamA?.name ?? "—" },
        { label: "Équipe B", value: teamB?.name ?? "—" },
        { label: "Matchs", value: disciplines.join(", ") },
      ],
    });
    return { encounterIndex, matches: disciplines.length };
  },
});

/** Supprime une rencontre et tous ses matchs. */
export const deleteEncounter = mutation({
  args: { tournamentId: v.id("tournaments"), encounterIndex: v.number() },
  handler: async (ctx, args) => {
    const { viewer, tournament } = await requireTournamentManager(
      ctx,
      args.tournamentId,
    );
    const matches = await ctx.db
      .query("matches")
      .withIndex("by_tournament", (q) => q.eq("tournamentId", args.tournamentId))
      .take(500);
    for (const match of matches) {
      if (match.phase !== "interclub") continue;
      if ((match.encounterIndex ?? 0) !== args.encounterIndex) continue;
      await ctx.db.delete(match._id);
    }
    await recordAudit(ctx, {
      actor: viewer,
      action: AUDIT_ACTIONS.ENCOUNTER_DELETE,
      summary: `a supprimé la rencontre ${args.encounterIndex + 1} du tournoi ${tournament?.name ?? ""}`,
      targetType: "tournament",
      targetId: args.tournamentId,
      targetLabel: tournament?.name ?? undefined,
    });
    return args.encounterIndex;
  },
});
