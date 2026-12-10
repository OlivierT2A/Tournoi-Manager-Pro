import { describe, expect, it } from "vitest";
import {
  buildSeriesBoard,
  canClose,
  canRegenerate,
  canStart,
  clockLabel,
  clockRemainingMs,
  courtBoard,
  mixedSeries,
  seriesBoard,
  type SeriesMatch,
  type SeriesRow,
} from "./series";

function match(overrides: Partial<SeriesMatch> = {}): SeriesMatch {
  return {
    id: "m1",
    phase: "timed",
    round: 1,
    status: "scheduled",
    court: 1,
    score_a: null,
    score_b: null,
    forfeit_side: null,
    ...overrides,
  };
}

function row(overrides: Partial<SeriesRow> = {}): SeriesRow {
  return {
    id: "s1",
    phase: "timed",
    round: 1,
    starts_at: null,
    ends_at: null,
    closed_at: null,
    mixed_confirmed: 0,
    ...overrides,
  };
}

describe("séries", () => {
  it("découpe terminée, en cours et à venir", () => {
    const slots = buildSeriesBoard(
      [
        row({ id: "s1", round: 1, starts_at: 1000, ends_at: 2000, closed_at: 2500 }),
        row({ id: "s2", round: 2, starts_at: 3000, ends_at: 4000 }),
        row({ id: "s3", round: 3 }),
      ],
      [
        match({ id: "m1", round: 1, status: "finished", score_a: 21, score_b: 15 }),
        match({ id: "m2", round: 2, status: "running" }),
        match({ id: "m3", round: 3 }),
      ],
    );

    const board = seriesBoard(slots);
    expect(board.previous?.round).toBe(1);
    expect(board.current?.round).toBe(2);
    expect(board.next?.round).toBe(3);
  });

  it("refuse la régénération dès qu'un match est parti", () => {
    const [slot] = buildSeriesBoard([row()], [match({ status: "running" })]);
    expect(canRegenerate(slot!)).toBe(false);

    const [fresh] = buildSeriesBoard([row()], [match()]);
    expect(canRegenerate(fresh!)).toBe(true);
  });

  it("refuse la clôture tant qu'un score manque", () => {
    const [partial] = buildSeriesBoard(
      [row()],
      [match({ status: "finished", score_a: 21, score_b: 10 }), match({ id: "m2" })],
    );
    expect(canClose(partial!)).toBe(false);

    const [complete] = buildSeriesBoard(
      [row()],
      [match({ status: "finished", score_a: 21, score_b: 10 }), match({ id: "m2", status: "finished", score_a: 18, score_b: 21 })],
    );
    expect(canClose(complete!)).toBe(true);
  });

  it("ne démarre pas la série suivante avant la fin du chrono précédent", () => {
    const slots = buildSeriesBoard(
      [
        row({ id: "s1", round: 1, starts_at: 1000, ends_at: 5000, closed_at: 3000 }),
        row({ id: "s2", round: 2 }),
      ],
      [match({ round: 1, status: "finished", score_a: 21, score_b: 12 }), match({ id: "m2", round: 2 })],
    );
    const board = seriesBoard(slots);
    expect(board.current?.round).toBe(2);
    expect(canStart(board.current!, board.previous, 4000)).toBe(false);
    expect(canStart(board.current!, board.previous, 5000)).toBe(true);
  });

  it("détecte une série mixte", () => {
    expect(mixedSeries([{ name: "A", played: 2 }, { name: "B", played: 2 }]).mixed).toBe(false);
    const mixed = mixedSeries([
      { name: "A", played: 2 },
      { name: "B", played: 0 },
    ]);
    expect(mixed.mixed).toBe(true);
    expect(mixed.counts).toEqual([0, 2]);
  });

  it("affiche le chrono et range les terrains", () => {
    expect(clockLabel(clockRemainingMs(61_000, 1_000))).toBe("01:00");
    expect(clockLabel(clockRemainingMs(1_000, 2_000))).toBe("00:00");
    const board = courtBoard(
      [match({ id: "a", court: 2 }), match({ id: "b", court: 1 })],
      3,
    );
    expect(board.map((item) => item.court)).toEqual([1, 2, 3]);
    expect(board[0]!.match?.id).toBe("b");
    expect(board[2]!.match).toBeNull();
  });
});
