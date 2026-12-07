import { describe, expect, it } from "vitest";
import { backing, chains, dashParts, offset, pieces } from "../src/draw.ts";
import type { Point } from "../src/layout.ts";
import { render } from "../src/render.ts";
import { ALL_FONTS, FONTS, clubs, decade, series } from "./fixtures.ts";

describe("render", () => {
  it.each([
    ["eights", "men", ["lina 1", "lady 1", "trin 1"]],
    ["eights", "women", ["lina 1", "lady 1", "trin 1"]],
    ["torpids", "men", ["lina 1", "lady 1", "trin 1"]],
    ["eights", "men", ["ball 2"]],
  ] as const)("draws %s %s with no invalid coordinates", (event, gender, crews) => {
    for (const font of ["noto-sans", "noto-serif"] as const) {
      const spec = decade(event, gender, 2000, [...crews], font);
      const svg = render(series(event, gender), clubs, spec, FONTS[font], ALL_FONTS);
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).toContain("<title>");
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it("draws day lines only when asked", () => {
    const spec = decade("eights", "men", 2000, []);
    const without = render(series("eights", "men"), clubs, spec, FONTS["noto-sans"], ALL_FONTS);
    spec.page.dayLines = true;
    const withLines = render(series("eights", "men"), clubs, spec, FONTS["noto-sans"], ALL_FONTS);
    expect(withLines.length).toBeGreaterThan(without.length);
  });
});

describe("dashes", () => {
  it("are all the same length, with equal gaps, over a run of days", () => {
    // Merge the parts of four days, as consecutive days' end pieces meet.
    const merged: [number, number][] = [];
    for (const [a, b] of dashParts(4)) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last[1] - a) < 1e-9) last[1] = b;
      else merged.push([a, b]);
    }
    const inner = merged.slice(1, -1);
    for (const [a, b] of inner) expect(b - a).toBeCloseTo(1 / 16, 9);
    for (let i = 1; i < merged.length; i++) expect(merged[i][0] - merged[i - 1][1]).toBeCloseTo(1 / 16, 9);
  });
});

describe("offset", () => {
  const line: Point[] = [[0, 0], [10, 5], [20, 5]];

  it("ends exactly on the verticals through the line's ends", () => {
    for (const d of [-1, 0.5, 2]) {
      const o = offset(line, d);
      expect(o[0][0]).toBeCloseTo(0, 9);
      expect(o[o.length - 1][0]).toBeCloseTo(20, 9);
    }
  });

  it("ends on the horizontal instead where asked (a line leaving the divisions shown)", () => {
    const o = offset(line, 1, [true, false]);
    expect(o[0][1]).toBeCloseTo(0, 9);
  });

  it("keeps each side its width at a corner (the mitre)", () => {
    const o = offset([[0, 0], [10, 0], [20, 10]], 1);
    // Distance from the corner's mitre point to both segments' lines is 1.
    const [mx, my] = o[1];
    expect(Math.abs(my - 0)).toBeCloseTo(1, 9);
    expect(Math.abs((my - mx + 10) / Math.SQRT2)).toBeCloseTo(1, 9);
  });
});

describe("pieces", () => {
  const colours = { main: "#002147", accent: "#FEF200", accent2: "#FEF200" };
  const grid = [0, 10, 20, 30];

  it("are ordered so a rising day is drawn above a falling one", () => {
    // Down a place, level, then up a place.
    const [chain] = chains([{ points: [[0, 5], [10, 10], [20, 10], [30, 5]], dotted: false }]);
    expect(pieces(chain, colours, 3, 10, grid).map((p) => p.order)).toEqual([0, 1, 2]);
  });

  it("are backed by one shape per band for each unbroken stretch, so no seam shows between days", () => {
    // Solid, then a day without racing (three dashes), then solid: the
    // first dash joins the solid day before it, the last the one after.
    const [chain] = chains([
      { points: [[0, 5], [10, 10]], dotted: false },
      { points: [[10, 10], [20, 10]], dotted: true },
      { points: [[20, 10], [30, 5]], dotted: false },
    ]);
    const layers = backing(chain, colours, 3, 10, grid);
    expect(layers).toHaveLength(3 + 2); // three stripes, and keylines on the two pale edges
    for (const l of layers) expect(l.paths).toHaveLength(3);
  });

  it("are worked out across solid and dashed runs that meet, so their corners match", () => {
    const runs = [
      { points: [[0, 5], [10, 10]] as Point[], dotted: false },
      { points: [[10, 10], [20, 10]] as Point[], dotted: true },
    ];
    const cs = chains(runs);
    expect(cs).toHaveLength(1);
    expect(cs[0].dashed).toEqual([false, true]);
  });
});
