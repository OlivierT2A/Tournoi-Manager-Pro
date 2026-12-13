import { describe, expect, it } from "vitest";
import {
  buildSeriesBoard,
  canClose,
  canRegenerate,
  canStart,
  canStop,
  clockLabel,
  clockRemainingMs,
  courtBoard,
  freeCourtNumbers,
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

  it("arrête une série avant la fin du chrono, même avec des scores manquants", () => {
    const [running] = buildSeriesBoard(
      [row({ starts_at: 1000, ends_at: 9000 })],
      [match({ status: "running" }), match({ id: "m2" })],
    );
    expect(canStop(running!)).toBe(true);

    // Série arrêtée : close, donc elle ne retient plus la suivante.
    const [stopped] = buildSeriesBoard(
      [row({ starts_at: 1000, ends_at: 4000, closed_at: 4000 })],
      [match({ status: "finished", score_a: 21, score_b: 10 }), match({ id: "m2" })],
    );
    expect(stopped!.done).toBe(true);
    expect(canStop(stopped!)).toBe(false);
  });

  it("démarre la série suivante dès que la précédente est close", () => {
    const slots = buildSeriesBoard(
      [
        row({ id: "s1", round: 1, starts_at: 1000, ends_at: 5000, closed_at: 3000 }),
        row({ id: "s2", round: 2 }),
      ],
      [match({ round: 1, status: "finished", score_a: 21, score_b: 12 }), match({ id: "m2", round: 2 })],
    );
    const board = seriesBoard(slots);
    expect(board.current?.round).toBe(2);
    // La clôture a coupé le chrono : `ends_at` reste dans le futur, la série 2
    // démarre quand même.
    expect(canStart(board.current!, board.previous)).toBe(true);
  });

  it("attend la clôture de la série précédente", () => {
    const slots = buildSeriesBoard(
      [
        row({ id: "s1", round: 1, starts_at: 1000, ends_at: 5000 }),
        row({ id: "s2", round: 2 }),
      ],
      [match({ round: 1, status: "finished", score_a: 21, score_b: 12 }), match({ id: "m2", round: 2 })],
    );
    const previous = slots.find((slot) => slot.round === 1)!;
    const next = slots.find((slot) => slot.round === 2)!;
    expect(canStart(next, previous)).toBe(false);
    expect(canStart(next, { ...previous, closed_at: 4000 })).toBe(true);
  });

  it("ne propose pas de départ quand tous les scores sont déjà saisis", () => {
    const [slot] = buildSeriesBoard(
      [row()],
      [match({ status: "finished", score_a: 21, score_b: 10 })],
    );
    expect(canStart(slot!, null)).toBe(false);
  });

  it("propose un terrain libre pour chaque match à lancer", () => {
    const courts = freeCourtNumbers(
      [
        { id: "a", status: "running", court: 1 },
        { id: "b", status: "running", court: 3 },
        { id: "c", status: "scheduled", court: null },
        { id: "d", status: "scheduled", court: null },
        { id: "e", status: "finished", court: 2 },
      ],
      3,
    );
    expect(courts.get("c")).toBe(2);
    expect(courts.get("d")).toBeUndefined();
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
