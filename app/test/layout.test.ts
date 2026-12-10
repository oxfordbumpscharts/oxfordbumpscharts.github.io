import { describe, expect, it } from "vitest";
import { chains } from "../src/draw.ts";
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
    const edges = [g.grid[0], ...g.yearRules.map((r) => r.x), g.grid[g.grid.length - 1]];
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
    const boundary = g.yearRules[0].x;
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

describe("the change of year", () => {
  // Women's Eights 2010 to 2019, Divisions I to IV: the divisions grew, so
  // the first years have fewer places than the chart has room for.
  for (const yearGaps of [true, false]) {
    it(`reaches only as far down as the places of the years either side (${yearGaps ? "a gutter" : "a rule"})`, () => {
      const spec = decade("eights", "women", 2010, []);
      spec.yearGaps = yearGaps;
      const g = layout(series("eights", "women"), clubs, spec, ALL_FONTS);
      const points = g.lines.flatMap((l) => l.runs.flatMap((r) => r.points));
      const ys = [...new Set(points.filter(([x]) => close(x, g.grid[0])).map(([, y]) => y))].sort((a, b) => a - b);
      const rowH = Math.min(...ys.slice(1).map((y, i) => y - ys[i]));
      // Each change of year: its left and right edges (the same, for a rule), and its foot.
      const changes: [number, number, number][] = yearGaps
        ? g.gutters.map(([x0, x1]) => [x0, x1, g.gaps.find((r) => close(r.x0, x0) && close(r.x1, x1))!.y1])
        : g.yearRules.map((r) => [r.x, r.x, r.y1]);
      expect(changes).toHaveLength(9);
      for (const [x0, x1, foot] of changes) {
        // The lowest crew either side, in the middle of the last place shown.
        const lowest = Math.max(...points.filter(([x]) => close(x, x0) || close(x, x1)).map(([, y]) => y));
        expect(foot).toBeCloseTo(lowest + rowH / 2, 6);
      }
      expect(changes[0][2]).toBeLessThan(g.plotBottom - rowH);
    });
  }
});

describe("years joined across a gutter", () => {
  const spec = decade("eights", "men", 2000, ["lina 1"]);
  spec.yearGaps = true;
  const g = layout(series("eights", "men"), clubs, spec, ALL_FONTS);

  it("puts a shaded gutter, not a rule, between each pair of years", () => {
    expect(g.yearRules).toHaveLength(0);
    // Both edges of each of the nine gutters are x-positions.
    expect(g.grid.length).toBe(1 + 10 * 4 + 9);
    const stepW = g.grid[1] - g.grid[0];
    expect(g.gaps.filter((r) => close(r.x1 - r.x0, stepW / 4))).toHaveLength(9);
  });

  it("carries a crew's line on to its new place", () => {
    // Linacre finished 2000 in 37th and started 2001 in 36th: one unbroken line.
    expect(chains(g.lines.filter((l) => l.colours).flatMap((l) => l.runs))).toHaveLength(1);
  });

  it("puts a dot where a crew's line begins or ends partway through, on an x-position", () => {
    expect(g.terminals.length).toBeGreaterThan(0);
    for (const [x] of g.terminals) expect(g.grid.some((gx) => close(gx, x))).toBe(true);
  });
});

describe("gridlines", () => {
  const s = series("eights", "men");
  const spec = decade("eights", "men", 2000, []);
  const none = layout(s, clubs, spec, ALL_FONTS);
  const lines = layout(s, clubs, { ...spec, horizontalGridlines: true }, ALL_FONTS);
  // In the first year: the lines, and the row height (the closest any two are).
  const first = lines.horizontalGridlines.filter((r) => r.x0 === lines.grid[0]);
  const rowH = Math.min(...first.slice(1).map((r, k) => r.y - first[k].y));
  const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6;

  it("are only drawn when asked", () => {
    expect(none.verticalGridlines).toHaveLength(0);
    expect(none.horizontalGridlines).toHaveLength(0);
    expect(none.placeBands).toHaveLength(0);
  });

  it("run between places, not along them, and not along a division rule", () => {
    expect(first.length).toBeGreaterThan(1);
    // The division boundaries in the first year: where those starting at the chart's left are.
    const rules = lines.divisionLines.filter((l) => l[0][0] < lines.grid[0]).map((l) => l[0][1]);
    expect(rules.length).toBeGreaterThan(0);
    for (const r of first) {
      expect(whole((r.y - lines.plotTop) / rowH)).toBe(true);
      expect(rules.some((y) => close(y, r.y))).toBe(false);
    }
  });

  it("shade every other place, counted from the head", () => {
    const g = layout(s, clubs, { ...spec, shadePlaces: true }, ALL_FONTS);
    const bands = g.placeBands.filter((r) => r.x0 === g.grid[0]);
    expect(bands.length).toBeGreaterThan(0);
    // Places 2, 4, 6, ...: the first band a row below the top, then every other row.
    bands.forEach((r, k) => expect(r.y0).toBeCloseTo(g.plotTop + (2 * k + 1) * rowH, 6));
  });

  it("leave out a gutter's edges", () => {
    const g = layout(s, clubs, { ...spec, verticalGridlines: true, yearGaps: true }, ALL_FONTS);
    expect(g.verticalGridlines).toHaveLength(1 + 10 * 4 - 9);
  });
});

describe("division boundaries", () => {
  // Women's Eights 2010 to 2019, Divisions I to IV: divisions of 12 crews
  // until 2011, then of 13 from 2012.
  const spec = decade("eights", "women", 2010, []);
  spec.yearGaps = true;
  const g = layout(series("eights", "women"), clubs, spec, ALL_FONTS);
  const rowH = (g.plotBottom - g.plotTop) / 52;

  it("run unbroken across the years, out to the numerals at both ends", () => {
    expect(g.divisionLines).toHaveLength(3);
    for (const l of g.divisionLines) {
      expect(l[0][0]).toBeLessThan(g.grid[0]);
      expect(l[l.length - 1][0]).toBeGreaterThan(g.grid[g.grid.length - 1]);
    }
  });

  it("step halfway across the gutter where a division's size changes", () => {
    g.divisionLines.forEach((l, k) => {
      // The foot of the first k + 1 divisions: 12 (k + 1) places down until
      // 2011, then 13 (k + 1); so one vertical step, k + 1 places down.
      const verticals = l.slice(1).filter((p, j) => close(p[0], l[j][0]));
      expect(verticals).toHaveLength(1);
      const j = l.findIndex((p, n) => n > 0 && close(p[0], l[n - 1][0]));
      expect(l[j][1] - l[j - 1][1]).toBeCloseTo((k + 1) * rowH, 6);
      // Halfway across the gutter before 2012: between the shaded gutter's edges.
      const gutter = g.gaps.find((r) => r.x0 < l[j][0] && r.x1 > l[j][0]);
      expect(gutter).toBeDefined();
      expect(l[j][0]).toBeCloseTo((gutter!.x0 + gutter!.x1) / 2, 6);
    });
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
