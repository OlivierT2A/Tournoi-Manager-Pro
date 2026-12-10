import { describe, expect, it } from "vitest";
import {
  computeStandings,
  formEntries,
  formTimedRound,
  poolMatches,
  type EntryDraft,
  type RegistrationForDraw,
} from "./draw";
import { DEFAULT_SETTINGS, type TournamentSettings } from "./types";

function settings(overrides: Partial<TournamentSettings> = {}): TournamentSettings {
  return { ...DEFAULT_SETTINGS, discipline: "doubles", ...overrides };
}

function registrations(count: number): RegistrationForDraw[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `reg-${index + 1}`,
    name: `Joueur ${index + 1}`,
    weight: 1 + (index % 5),
    seedRank: null,
    gender: null,
  }));
}

function entries(count: number): EntryDraft[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `ent-${index + 1}`,
    name: `Équipe ${index + 1}`,
    registrationIds: [`reg-${index + 1}`],
    seedRank: null,
    poolIndex: 0,
    isJoker: false,
  }));
}

describe("paires de poule (tourniquet)", () => {
  it("programme toutes les paires une seule fois, y compris en poule impaire", () => {
    for (let size = 2; size <= 9; size += 1) {
      const pool = entries(size);
      const matches = poolMatches(0, pool, 0);
      const expectedPairs = new Set<string>();
      for (let a = 0; a < pool.length; a += 1) {
        for (let b = a + 1; b < pool.length; b += 1) {
          expectedPairs.add([pool[a]!.id, pool[b]!.id].sort().join("|"));
        }
      }

      expect(matches).toHaveLength((size * (size - 1)) / 2);
      const playedPairs = matches.map((match) => [match.entryA, match.entryB].sort().join("|"));
      expect(new Set(playedPairs)).toEqual(expectedPairs);
      expect(new Set(playedPairs).size).toBe(matches.length);
      expect(matches.every((match) => match.entryA !== match.entryB)).toBe(true);

      const played = new Map<string, number>();
      for (const match of matches) {
        for (const entry of [match.entryA, match.entryB]) {
          played.set(entry, (played.get(entry) ?? 0) + 1);
        }
      }
      expect(played.size).toBe(size);
      expect([...played.values()].every((count) => count === size - 1)).toBe(true);
      expect(matches.map((match) => match.seq)).toEqual(matches.map((_, index) => index));
      expect(matches[0]!.label.startsWith("Poule A")).toBe(true);
    }
  });

  it("numérote les matchs à la suite de startSeq", () => {
    const matches = poolMatches(2, entries(4), 10);
    expect(matches.map((match) => match.seq)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(matches.every((match) => match.poolIndex === 2)).toBe(true);
  });
});

describe("composition des équipes et joker", () => {
  it("forme des paires quand le nombre de joueurs est pair", () => {
    const formed = formEntries(registrations(6), settings());
    expect(formed).toHaveLength(3);
    expect(formed.every((entry) => entry.registrationIds.length === 2)).toBe(true);
    expect(formed.some((entry) => entry.isJoker)).toBe(false);
  });

  it("donne le joueur en trop à la paire la plus légère", () => {
    const formed = formEntries(registrations(5), settings({ allowJokers: true }));
    expect(formed).toHaveLength(2);
    const joker = formed.find((entry) => entry.isJoker);
    expect(joker).toBeDefined();
    expect(joker!.registrationIds).toHaveLength(3);
    expect(joker!.name).toContain("(joker)");
    const used = formed.flatMap((entry) => entry.registrationIds);
    expect(new Set(used).size).toBe(5);
  });

  it("laisse le joueur en trop hors des poules quand les jokers sont refusés", () => {
    const formed = formEntries(registrations(5), settings({ allowJokers: false }));
    expect(formed).toHaveLength(3);
    const sittingOut = formed.filter((entry) => entry.isJoker);
    expect(sittingOut).toHaveLength(1);
    expect(sittingOut[0]!.registrationIds).toHaveLength(1);
    expect(sittingOut[0]!.poolIndex).toBeNull();
  });

  it("crée une entrée par joueur en simple", () => {
    const formed = formEntries(registrations(5), settings({ discipline: "singles" }));
    expect(formed).toHaveLength(5);
    expect(formed.every((entry) => entry.registrationIds.length === 1 && !entry.isJoker)).toBe(true);
  });
});

describe("ronde continue", () => {
  it("donne un partenaire différent à chaque ronde en paires tournantes", () => {
    const rounds = Array.from({ length: 7 }, (_, index) =>
      formTimedRound(registrations(8), settings({ format: "timed", pairsRotation: "rotating" }), index),
    );
    const seen = new Set<string>();
    for (const round of rounds) {
      expect(round).toHaveLength(4);
      for (const entry of round) {
        expect(entry.registrationIds).toHaveLength(2);
        const key = [...entry.registrationIds].sort().join("|");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
    expect(seen.size).toBe(28);
  });

  it("équilibre les paires fixes : le plus fort avec le plus faible", () => {
    const players = [
      { id: "a", name: "A", weight: 10, seedRank: null, gender: null },
      { id: "b", name: "B", weight: 8, seedRank: null, gender: null },
      { id: "c", name: "C", weight: 6, seedRank: null, gender: null },
      { id: "d", name: "D", weight: 4, seedRank: null, gender: null },
    ];
    const balanced = formTimedRound(players, settings({ format: "timed", pairsRotation: "fixed" }), 0);
    expect(balanced.map((entry) => entry.name)).toEqual(["A / D", "B / C"]);

    const homogeneous = formTimedRound(
      players,
      settings({ format: "timed", pairsRotation: "fixed", pairingMode: "homogeneous" }),
      0,
    );
    expect(homogeneous.map((entry) => entry.name)).toEqual(["A / B", "C / D"]);
  });

  it("apparie une femme et un homme en paires fixes mixtes", () => {
    const players = [
      { id: "a", name: "Alice", weight: 9, seedRank: null, gender: "female" as const },
      { id: "b", name: "Béa", weight: 7, seedRank: null, gender: "female" as const },
      { id: "c", name: "Carl", weight: 8, seedRank: null, gender: "male" as const },
      { id: "d", name: "Dan", weight: 5, seedRank: null, gender: "male" as const },
    ];
    const pairs = formTimedRound(
      players,
      settings({ format: "timed", pairsRotation: "fixed", discipline: "mixed_doubles" }),
      0,
    );
    expect(pairs.map((entry) => entry.name)).toEqual(["Alice / Carl", "Béa / Dan"]);
    expect(pairs.every((entry) => entry.registrationIds.length === 2)).toBe(true);
  });

  it("garde les mêmes paires quand la rotation est fixe", () => {
    const first = formTimedRound(registrations(8), settings({ format: "timed", pairsRotation: "fixed" }), 0);
    const second = formTimedRound(registrations(8), settings({ format: "timed", pairsRotation: "fixed" }), 1);
    const pairs = (round: EntryDraft[]) => round.map((entry) => [...entry.registrationIds].sort().join("|")).sort();
    expect(pairs(second)).toEqual(pairs(first));
  });
});

describe("classement de poule", () => {
  it("compte les victoires, les nuls et la différence, et ignore les matchs à jouer", () => {
    const rows = computeStandings(
      [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
        { id: "c", name: "C" },
      ],
      [
        { entryA: "a", entryB: "b", scoreA: 21, scoreB: 15, status: "finished" },
        { entryA: "a", entryB: "c", scoreA: 18, scoreB: 18, status: "finished" },
        { entryA: "b", entryB: "c", scoreA: 10, scoreB: 21, status: "finished" },
        { entryA: "b", entryB: "a", scoreA: 21, scoreB: 0, status: "scheduled" },
      ],
      { win: 3, draw: 2, loss: 1 },
    );

    // C gagne 1 match et a la meilleure différence (+11) : il passe devant A
    // (+6), qui a pourtant un nul.
    expect(rows.map((row) => row.entryId)).toEqual(["c", "a", "b"]);
    expect(rows[0]).toMatchObject({ played: 2, won: 1, drawn: 1, lost: 0, diff: 11, rank: 1 });
    expect(rows[1]).toMatchObject({ played: 2, won: 1, drawn: 1, diff: 6, rank: 2 });
    expect(rows[2]).toMatchObject({ played: 2, lost: 2, diff: -17, rank: 3 });
  });

  it("ignore un match terminé sans les deux équipes", () => {
    const rows = computeStandings(
      [{ id: "a", name: "A" }],
      [{ entryA: "a", entryB: null, scoreA: 21, scoreB: 0, status: "finished" }],
      { win: 3, draw: 2, loss: 1 },
    );
    expect(rows[0]!.played).toBe(0);
  });
});
