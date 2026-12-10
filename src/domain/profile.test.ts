import { describe, expect, it } from "vitest";
import { parseSportsProfile } from "./profile";

describe("profil demandé à la création du compte", () => {
  it("accepte un surnom et un classement fédéral", () => {
    expect(parseSportsProfile({ alias: "Chlo", level: "R5" })).toEqual({
      alias: "Chlo",
      level: "R5",
      weightEstimate: null,
    });
  });

  it("accepte un surnom et un niveau estimé", () => {
    expect(parseSportsProfile({ alias: "Chlo", weightEstimate: "6.5" })).toEqual({
      alias: "Chlo",
      level: null,
      weightEstimate: 6.5,
    });
  });

  it("refuse sans surnom", () => {
    expect(parseSportsProfile({ alias: " ", level: "R5" })).toBeNull();
    expect(parseSportsProfile({ alias: "C", weightEstimate: "5" })).toBeNull();
  });

  it("refuse sans classement ni niveau estimé", () => {
    expect(parseSportsProfile({ alias: "Chlo" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", level: "X9" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", weightEstimate: "0" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", weightEstimate: "12" })).toBeNull();
  });

  it("refuse un niveau estimé hors échelle et garde les demi-points", () => {
    expect(parseSportsProfile({ alias: "Chlo", weightEstimate: "-3" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", weightEstimate: "12" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", weightEstimate: "9.5" })?.weightEstimate).toBe(9.5);
  });
});
