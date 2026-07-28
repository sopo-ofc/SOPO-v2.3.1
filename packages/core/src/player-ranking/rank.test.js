import { describe, expect, it } from "vitest";
import { getPlayerRank } from "./rank.js";

describe("getPlayerRank", () => {
  it.each([
    [0, "AMATEUR"],
    [500, "AMATEUR"],
    [699, "AMATEUR"],
    [700, "ACADEMY"],
    [999, "ACADEMY"],
    [1000, "SEMI_PRO"],
    [1299, "SEMI_PRO"],
    [1300, "PROFESSIONAL"],
    [1599, "PROFESSIONAL"],
    [1600, "STAR"],
    [1899, "STAR"],
    [1900, "HIGH_PERFORMANCE"],
    [2500, "HIGH_PERFORMANCE"],
  ])("classifica %i MMR como %s", (mmr, expectedRank) => {
    expect(getPlayerRank(mmr).id).toBe(expectedRank);
  });

  it.each([-1, 10.5, Number.NaN])("rejeita o MMR inválido %s", (mmr) => {
    expect(() => getPlayerRank(mmr)).toThrow(RangeError);
  });
});
