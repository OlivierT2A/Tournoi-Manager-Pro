import { describe, expect, it } from "vitest";
import { parseSportsProfile } from "./profile";

describe("profil demandé à la création du compte", () => {
  it("accepte un surnom, un sexe et un classement fédéral", () => {
    expect(parseSportsProfile({ alias: "Chlo", gender: "female", level: "R5" })).toEqual({
      alias: "Chlo",
      gender: "female",
      level: "R5",
      weightEstimate: null,
    });
  });

  it("accepte un surnom, un sexe et un niveau estimé", () => {
    expect(parseSportsProfile({ alias: "Chlo", gender: "male", weightEstimate: "6.5" })).toEqual({
      alias: "Chlo",
      gender: "male",
      level: null,
      weightEstimate: 6.5,
    });
  });

  it("refuse sans surnom", () => {
    expect(parseSportsProfile({ alias: " ", gender: "female", level: "R5" })).toBeNull();
    expect(parseSportsProfile({ alias: "C", gender: "female", weightEstimate: "5" })).toBeNull();
  });

  it("refuse sans sexe", () => {
    expect(parseSportsProfile({ alias: "Chlo", level: "R5" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", gender: "", weightEstimate: "5" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", gender: "autre", level: "R5" })).toBeNull();
  });

  it("refuse sans classement ni niveau estimé", () => {
    expect(parseSportsProfile({ alias: "Chlo", gender: "female" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", gender: "female", level: "X9" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", gender: "female", weightEstimate: "0" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", gender: "female", weightEstimate: "12" })).toBeNull();
  });

  it("refuse un niveau estimé hors échelle et garde les demi-points", () => {
    expect(parseSportsProfile({ alias: "Chlo", gender: "female", weightEstimate: "-3" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", gender: "female", weightEstimate: "12" })).toBeNull();
    expect(parseSportsProfile({ alias: "Chlo", gender: "female", weightEstimate: "9.5" })?.weightEstimate).toBe(9.5);
  });
});
