import { describe, expect, it } from "vitest";
import { individualStandings } from "./standings";

describe("classement individuel (ronde continue)", () => {
  it("crédite chaque joueur de l'équipe et classe par points", () => {
    const rows = individualStandings(
      [
        { id: "a", name: "Alice" },
        { id: "b", name: "Bruno" },
        { id: "c", name: "Chloé" },
        { id: "d", name: "David" },
        { id: "e", name: "Emma" },
      ],
      [
        { id: "e1", memberIds: ["a", "b"] },
        { id: "e2", memberIds: ["c", "d"] },
      ],
      [
        { entryA: "e1", entryB: "e2", scoreA: 21, scoreB: 15, status: "finished" },
        { entryA: "e1", entryB: "e2", scoreA: 10, scoreB: 21, status: "scheduled" },
      ],
      { win: 3, draw: 2, loss: 1 },
    );

    expect(rows.map((row) => row.name)).toEqual(["Alice", "Bruno", "Chloé", "David", "Emma"]);
    expect(rows[0]).toMatchObject({ played: 1, won: 1, points: 3, diff: 6, rank: 1 });
    expect(rows[2]).toMatchObject({ played: 1, lost: 1, points: 1, diff: -6, rank: 3 });
    expect(rows[4]).toMatchObject({ played: 0, points: 0, rank: 5 });
  });

  it("compte le nul et départage par victoires puis différence", () => {
    const rows = individualStandings(
      [
        { id: "a", name: "Alice" },
        { id: "b", name: "Bruno" },
        { id: "c", name: "Chloé" },
        { id: "d", name: "David" },
      ],
      [
        { id: "e1", memberIds: ["a", "b"] },
        { id: "e2", memberIds: ["c", "d"] },
      ],
      [
        { entryA: "e1", entryB: "e2", scoreA: 21, scoreB: 21, status: "finished" },
        { entryA: "e1", entryB: "e2", scoreA: 21, scoreB: 10, status: "finished" },
      ],
      { win: 3, draw: 2, loss: 1 },
    );

    expect(rows[0]).toMatchObject({ name: "Alice", points: 5, won: 1, drawn: 1, played: 2 });
    expect(rows[2]).toMatchObject({ name: "Chloé", points: 3, lost: 1, drawn: 1, played: 2 });
  });
});
