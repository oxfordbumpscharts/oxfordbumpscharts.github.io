import { describe, expect, it } from "vitest";
import { clipSegment, layout } from "../src/layout.ts";
import { ALL_FONTS, clubs, decade, series } from "./fixtures.ts";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

describe("x-positions", () => {
  // Torpids men 2000 to 2009: 2000, 2002 and 2007 were cancelled.
  const g = layout(series("torpids", "men"), clubs, decade("torpids", "men", 2000, ["lina 1"]), ALL_FONTS);
  const stepW = g.grid[1] - g.grid[0];

  it("has one per day, a cancelled year counting as a usual year", () => {
    expect(g.grid.length).toBe(1 + 10 * 4);
  });

  it("gives every year the same width, cancelled ones included", () => {
    const edges = [g.grid[0], ...g.yearRules, g.grid[g.grid.length - 1]];
    for (let i = 1; i < edges.length; i++) expect(edges[i] - edges[i - 1]).toBeCloseTo(4 * stepW, 6);
  });

  it("shades cancelled years, and a day none of the crews shown raced", () => {
    const widths = g.gaps.map((r) => Math.round((r.x1 - r.x0) / stepW));
    expect(widths.filter((w) => w === 4)).toHaveLength(3); // 2000, 2002, 2007
    expect(widths.filter((w) => w === 1).length).toBeGreaterThanOrEqual(1); // 2003, day 4
  });
});

describe("lines", () => {
  const g = layout(series("eights", "men"), clubs, decade("eights", "men", 2000, ["lina 1"]), ALL_FONTS);
  const linacre = g.lines.filter((l) => l.colours);

  it("break where a crew's place changes between years", () => {
    // Linacre finished 2000 in 37th and started 2001 in 36th.
    const boundary = g.yearRules[0];
    const runs = linacre.flatMap((l) => l.runs);
    const ending = runs.filter((r) => close(r.points[r.points.length - 1][0], boundary));
    const starting = runs.filter((r) => close(r.points[0][0], boundary));
    expect(ending.length).toBeGreaterThan(0);
    expect(starting.length).toBeGreaterThan(0);
  });

  it("stay within the divisions shown", () => {
    for (const l of g.lines) {
      for (const r of l.runs) {
        for (const [, y] of r.points) {
          expect(y).toBeGreaterThanOrEqual(g.plotTop - 1e-6);
          expect(y).toBeLessThanOrEqual(g.plotBottom + 1e-6);
        }
      }
    }
  });

  it("bend only on x-positions", () => {
    for (const l of g.lines) {
      for (const r of l.runs) {
        for (const [x] of r.points.slice(1, -1)) expect(g.grid.some((gx) => close(gx, x))).toBe(true);
      }
    }
  });
});

describe("layout", () => {
  it("is the same whichever font the chart is drawn in", () => {
    const s = series("eights", "women");
    const sans = layout(s, clubs, decade("eights", "women", 2000, ["lady 1"], "noto-sans"), ALL_FONTS);
    const serif = layout(s, clubs, decade("eights", "women", 2000, ["lady 1"], "noto-serif"), ALL_FONTS);
    expect(serif).toEqual(sans);
  });
});

describe("clipSegment", () => {
  it("keeps a segment inside the band whole", () => {
    expect(clipSegment([0, 1], [1, 2], 0, 3)).toEqual([[0, 1], [1, 2]]);
  });

  it("cuts a segment where it leaves the band", () => {
    expect(clipSegment([0, 2], [2, 6], 0, 4)).toEqual([[0, 2], [1, 4]]);
  });

  it("drops a segment wholly outside", () => {
    expect(clipSegment([0, 5], [1, 6], 0, 4)).toBeNull();
  });
});
