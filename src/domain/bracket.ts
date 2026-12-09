import { newId } from "./draw";

/* -------------------------------------------------------------------------- */
/*                            Arbre à élimination                             */
/* -------------------------------------------------------------------------- */

export type BracketEntry = { id: string; name: string };

export type BracketDraft = {
  round: number;
  label: string;
  entryA: string | null;
  entryB: string | null;
  /** Index du match du tour suivant dans le tableau renvoyé. */
  nextIndex: number | null;
  nextSlot: "A" | "B" | null;
};

/** Puissance de deux immédiatement supérieure (2 pour 2 joueurs au minimum). */
export function bracketSizeFor(count: number): number {
  let size = 1;
  while (size < Math.max(2, count)) size *= 2;
  return size;
}

/** Têtes de série classiques : 1 vs 8, 4 vs 5, 2 vs 7, 3 vs 6… */
export function bracketSeeds(size: number): number[] {
  let seeds = [1];
  while (seeds.length < size) {
    const next: number[] = [];
    const total = seeds.length * 2 + 1;
    for (const seed of seeds) next.push(seed, total - seed);
    seeds = next;
  }
  return seeds;
}

export function roundLabel(round: number, totalRounds: number): string {
  const entrants = 2 ** (totalRounds - round + 1);
  if (entrants === 2) return "Finale";
  if (entrants === 4) return "Demi-finales";
  if (entrants === 8) return "Quarts de finale";
  if (entrants === 16) return "Huitièmes de finale";
  if (entrants === 32) return "Seizièmes de finale";
  return `Tour ${round}`;
}

/**
 * Construit un tableau à élimination directe pour des qualifiés déjà classés
 * (index 0 = tête de série 1). Quand le nombre de qualifiés n'est pas une
 * puissance de deux, les mieux classés sont exemptés du premier tour : leur
 * match n'existe pas, ils sont directement placés au tour suivant. Aucun match
 * « fantôme » n'est donc créé et le classement reste lisible.
 */
export function buildBracket(entries: BracketEntry[]): BracketDraft[] {
  const count = entries.length;
  if (count < 2) return [];

  const size = bracketSizeFor(count);
  const totalRounds = Math.round(Math.log2(size));
  const seeds = bracketSeeds(size);
  const leaves = seeds.map((seed) => (seed <= count ? entries[seed - 1]!.id : null));

  // Nombre d'équipes réelles et équipe unique, pour chaque nœud de l'arbre.
  const counts: number[][] = [leaves.map((entry) => (entry ? 1 : 0))];
  const only: Array<Array<string | null>> = [leaves.map((entry) => entry)];
  for (let round = 1; round <= totalRounds; round += 1) {
    const previousCounts = counts[round - 1]!;
    const previousOnly = only[round - 1]!;
    const nodeCount = previousCounts.length / 2;
    const nextCounts: number[] = [];
    const nextOnly: Array<string | null> = [];
    for (let index = 0; index < nodeCount; index += 1) {
      const left = previousCounts[index * 2]!;
      const right = previousCounts[index * 2 + 1]!;
      nextCounts.push(left + right);
      nextOnly.push((left + right === 1 ? previousOnly[index * 2] ?? previousOnly[index * 2 + 1] : null) ?? null);
    }
    counts.push(nextCounts);
    only.push(nextOnly);
  }

  if ((counts[totalRounds]![0] ?? 0) < 2) return [];

  // Les matchs sont créés du tour final vers le premier tour : le tableau qui
  // reçoit le vainqueur existe déjà quand le match précédent est enregistré.
  const drafts: BracketDraft[] = [];
  const nodeIndex = new Map<string, number>();
  for (let round = totalRounds; round >= 1; round -= 1) {
    const nodeCount = size / 2 ** round;
    for (let index = 0; index < nodeCount; index += 1) {
      if ((counts[round]![index] ?? 0) < 2) continue;
      const nextIndex =
        round < totalRounds ? nodeIndex.get(`${round + 1}:${Math.floor(index / 2)}`) ?? null : null;
      nodeIndex.set(`${round}:${index}`, drafts.length);
      drafts.push({
        round,
        label: roundLabel(round, totalRounds),
        entryA: round === 1 ? leaves[index * 2] ?? null : null,
        entryB: round === 1 ? leaves[index * 2 + 1] ?? null : null,
        nextIndex,
        nextSlot: nextIndex === null ? null : index % 2 === 0 ? "A" : "B",
      });
    }
  }

  // Les exemptés du premier tour montent d'un cran, sans jouer.
  for (let round = 2; round <= totalRounds; round += 1) {
    const nodeCount = size / 2 ** round;
    for (let index = 0; index < nodeCount; index += 1) {
      const self = nodeIndex.get(`${round}:${index}`);
      if (self === undefined) continue;
      for (const side of [0, 1] as const) {
        const childIndex = index * 2 + side;
        if ((counts[round - 1]![childIndex] ?? 0) !== 1) continue;
        const entry = only[round - 1]![childIndex] ?? null;
        if (side === 0) drafts[self]!.entryA = entry;
        else drafts[self]!.entryB = entry;
      }
    }
  }

  return drafts;
}

/**
 * Une correction de score est refusée quand le match suivant est déjà joué et
 * que le vainqueur change : le résultat en aval ne peut plus être cohérent.
 * Une correction qui garde le même vainqueur reste acceptée.
 */
export function correctionBlocked(
  nextStatus: string | null,
  currentWinner: string | null,
  newWinner: string | null,
): boolean {
  if (nextStatus !== "finished") return false;
  return currentWinner !== newWinner;
}

/** Matchs d'un tableau à élimination directe, prêts pour l'insertion en base. */
export function bracketMatchRows(
  tournamentId: string,
  drafts: BracketDraft[],
  startSeq: number,
): Array<{ id: string; seq: number; draft: BracketDraft; nextId: string | null }> {
  const ids = new Map<number, string>();
  const rank = new Map<number, number>();
  drafts
    .map((draft, index) => ({ draft, index }))
    .sort((a, b) => a.draft.round - b.draft.round || a.index - b.index)
    .forEach((item, position) => rank.set(item.index, position));

  return drafts.map((draft, index) => {
    const matchId = newId("mat");
    ids.set(index, matchId);
    return {
      id: matchId,
      seq: startSeq + (rank.get(index) ?? index),
      draft,
      nextId: draft.nextIndex === null ? null : ids.get(draft.nextIndex) ?? null,
    };
  });
}
