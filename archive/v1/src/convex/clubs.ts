import { v } from "convex/values";
import { normalizeClub, sameClub } from "../lib/account";
import { query } from "./_generated/server";
import { requireViewer } from "./permissions";

/**
 * Les clubs référencés dans l'application.
 *
 * Il n'y a pas de table des clubs : un club existe dès qu'un compte lui est
 * rattaché ou qu'un tournoi est organisé pour lui. Cette liste sert à proposer
 * les clubs connus partout où l'on en saisit un — création d'un tournoi,
 * profil d'un joueur, rattachement d'un organisateur — en laissant la
 * possibilité d'en écrire un nouveau.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const users = await ctx.db.query("users").take(500);
    const tournaments = await ctx.db.query("tournaments").take(200);

    const map = new Map<
      string,
      { name: string; players: number; tournaments: number }
    >();
    const touch = (club: string | undefined) => {
      const name = club?.trim();
      if (!name) return undefined;
      const key = normalizeClub(name);
      const current = map.get(key) ?? { name, players: 0, tournaments: 0 };
      map.set(key, current);
      return current;
    };

    for (const user of users) {
      const entry = touch(user.club);
      if (entry) entry.players += 1;
    }
    for (const tournament of tournaments) {
      const entry = touch(tournament.club);
      if (entry) entry.tournaments += 1;
    }

    return [...map.entries()]
      .map(([key, entry]) => ({
        key,
        name: entry.name,
        players: entry.players,
        tournaments: entry.tournaments,
        /** Le club du lecteur : proposé par défaut dans les formulaires. */
        mine: sameClub(entry.name, viewer.club),
      }))
      .sort(
        (a, b) =>
          Number(b.mine) - Number(a.mine) ||
          b.tournaments - a.tournaments ||
          b.players - a.players ||
          a.name.localeCompare(b.name),
      );
  },
});
