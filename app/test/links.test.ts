import { describe, expect, it } from "vitest";
import type { Crew, RacedYear } from "../src/data.ts";
import { linkYears } from "../src/links.ts";

const crew = (club: string, number: number, positions: (number | null)[]): Crew => ({
  club, number, name: `${club} ${number}`, positions,
});
const year = (y: number, crews: Crew[]): RacedYear => ({ year: y, days: 1, divisions: null, crews });

describe("linkYears", () => {
  it("joins each crew to the same crew the next year when nothing changes", () => {
    const a = year(2000, [crew("ball", 1, [1, 1]), crew("ball", 2, [2, 2])]);
    const b = year(2001, [crew("ball", 1, [1, 1]), crew("ball", 2, [2, 2])]);
    expect(linkYears(a, b)).toEqual([0, 1]);
  });

  it("renumbers a club's crews in finishing order: a III that finishes above its II continues as II", () => {
    const a = year(2000, [crew("trin", 2, [5, 6]), crew("trin", 3, [6, 5])]);
    const b = year(2001, [crew("trin", 2, [5, 5]), crew("trin", 3, [6, 6])]);
    // trin 3 finished 5th, above trin 2, so it is next year's trin 2 (index 0).
    expect(linkYears(a, b)).toEqual([1, 0]);
  });

  it("ends a line when the club has no crew with that number next year", () => {
    const a = year(2000, [crew("lina", 1, [3, 3]), crew("lina", 2, [9, 9])]);
    const b = year(2001, [crew("lina", 1, [3, 3])]);
    expect(linkYears(a, b)).toEqual([0, -1]);
  });

  it("doesn't join a crew whose final place isn't known, and doesn't renumber past it", () => {
    const a = year(1840, [crew("exet", 1, [1, null]), crew("exet", 2, [2, 2])]);
    const b = year(1841, [crew("exet", 1, [1, 1]), crew("exet", 2, [2, 2])]);
    // exet 1 can't be ranked, so exet 2 keeps its number.
    expect(linkYears(a, b)).toEqual([-1, 1]);
  });
});
