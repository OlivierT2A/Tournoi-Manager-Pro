import { describe, expect, it } from "vitest";
import {
  bracketSeeds,
  bracketSizeFor,
  buildBracket,
  correctionBlocked,
  roundLabel,
  type BracketEntry,
} from "./bracket";

function entrants(count: number): BracketEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `ent-${index + 1}`,
    name: `Équipe ${index + 1}`,
  }));
}

describe("arbre à élimination directe", () => {
  it("crée un arbre cohérent pour 2 à 24 qualifiés", () => {
    for (let count = 2; count <= 24; count += 1) {
      const pool = entrants(count);
      const drafts = buildBracket(pool);

      expect(drafts, `${count} qualifiés`).toHaveLength(count - 1);

      const placed = drafts.flatMap((draft) => [draft.entryA, draft.entryB]).filter(Boolean);
      expect(placed.sort()).toEqual(pool.map((entry) => entry.id).sort());

      const roots = drafts.filter((draft) => draft.nextIndex === null);
      expect(roots).toHaveLength(1);
      expect(roots[0]!.round).toBe(Math.log2(bracketSizeFor(count)));

      drafts.forEach((draft, index) => {
        if (draft.nextIndex === null) return;
        expect(draft.nextIndex, "le match suivant existe").toBeGreaterThanOrEqual(0);
        expect(draft.nextIndex, "le match suivant est un parent").toBeLessThan(index);
        expect(draft.nextSlot === "A" || draft.nextSlot === "B").toBe(true);
      });

      // Chaque match sauf la finale a un parent ; deux enfants d'un même
      // parent ne visent jamais la même place (l'autre place peut venir d'un
      // exempté).
      const edges = drafts.filter((draft) => draft.nextIndex !== null);
      expect(edges).toHaveLength(drafts.length - 1);
      const slotsByParent = new Map<number, string[]>();
      for (const draft of edges) {
        const slots = slotsByParent.get(draft.nextIndex!) ?? [];
        slots.push(draft.nextSlot!);
        slotsByParent.set(draft.nextIndex!, slots);
      }
      for (const slots of slotsByParent.values()) {
        expect(new Set(slots).size).toBe(slots.length);
      }

      // Les exemptés montent directement au deuxième tour.
      const byes = drafts
        .filter((draft) => draft.round === 2)
        .reduce((total, draft) => total + (draft.entryA ? 1 : 0) + (draft.entryB ? 1 : 0), 0);
      expect(byes).toBe(bracketSizeFor(count) - count);
    }
  });

  it("place les têtes de série dans l'ordre classique", () => {
    const drafts = buildBracket(entrants(8));
    const firstRound = drafts.filter((draft) => draft.round === 1);
    expect(firstRound.map((draft) => [draft.entryA, draft.entryB])).toEqual([
      ["ent-1", "ent-8"],
      ["ent-4", "ent-5"],
      ["ent-2", "ent-7"],
      ["ent-3", "ent-6"],
    ]);
    expect(drafts.filter((draft) => draft.round === 1)).toHaveLength(4);
    expect(drafts.filter((draft) => draft.round === 2)).toHaveLength(2);
    expect(drafts.filter((draft) => draft.round === 3)).toHaveLength(1);
  });

  it("donne l'exemple 12 qualifiés : 4 exempts et 11 matchs", () => {
    const drafts = buildBracket(entrants(12));
    expect(drafts).toHaveLength(11);
    expect(drafts.filter((draft) => draft.round === 1)).toHaveLength(4);
    expect(drafts.filter((draft) => draft.round === 2)).toHaveLength(4);
    const byes = drafts
      .filter((draft) => draft.round === 2)
      .reduce((total, draft) => total + (draft.entryA ? 1 : 0) + (draft.entryB ? 1 : 0), 0);
    expect(byes).toBe(4);
  });

  it("ne crée rien avec moins de deux équipes", () => {
    expect(buildBracket([])).toEqual([]);
    expect(buildBracket(entrants(1))).toEqual([]);
  });

  it("calcule la taille et les têtes de série", () => {
    expect(bracketSizeFor(2)).toBe(2);
    expect(bracketSizeFor(3)).toBe(4);
    expect(bracketSizeFor(16)).toBe(16);
    expect(bracketSizeFor(17)).toBe(32);
    expect(bracketSeeds(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(bracketSeeds(4)).toEqual([1, 4, 2, 3]);
  });

  it("nomme les tours", () => {
    expect(roundLabel(4, 4)).toBe("Finale");
    expect(roundLabel(3, 4)).toBe("Demi-finales");
    expect(roundLabel(2, 4)).toBe("Quarts de finale");
    expect(roundLabel(1, 4)).toBe("Huitièmes de finale");
    expect(roundLabel(2, 6)).toBe("Seizièmes de finale");
    expect(roundLabel(1, 6)).toBe("Tour 1");
  });
});

describe("correction d'un score de tableau", () => {
  it("refuse un nouveau vainqueur quand le tour suivant est déjà joué", () => {
    expect(correctionBlocked("finished", "ent-1", "ent-2")).toBe(true);
  });

  it("accepte une correction qui garde le même vainqueur", () => {
    expect(correctionBlocked("finished", "ent-1", "ent-1")).toBe(false);
  });

  it("accepte la correction tant que le tour suivant n'est pas joué", () => {
    expect(correctionBlocked("scheduled", "ent-1", "ent-2")).toBe(false);
    expect(correctionBlocked("running", "ent-1", "ent-2")).toBe(false);
    expect(correctionBlocked(null, "ent-1", "ent-2")).toBe(false);
  });
});
