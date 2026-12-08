// The paper size only scales the chart: it is laid out on A3 and scaled to
// the paper, so every size is the same drawing; and the size of text and
// lines is a setting of its own.

import { describe, expect, it } from "vitest";
import { GREY, GRIDLINE, RULE, layout } from "../src/layout.ts";
import { chart } from "../src/render.ts";
import { type Path, placement } from "../src/scene.ts";
import { DEFAULTS, type PaperSize, type Spec } from "../src/spec.ts";
import { toSvg } from "../src/svg.ts";
import { ALL_FONTS, FONTS, clubs, decade, series } from "./fixtures.ts";

const eightsWomen = series("eights", "women");
const eightsMen = series("eights", "men");

/** Divisions I and II of women's Eights, 2000 to 2009: rows tall enough that no floor applies. */
function sparse(paper: PaperSize, textScale = 1, lineScale = 1): Spec {
  const s = decade("eights", "women", 2000, ["lady 1", "trin 1", "lina 1"]);
  return { ...s, divisions: [1, 2], paper, textScale, lineScale, joinYears: true };
}

/** Every division of men's Eights, 2000 to 2009, with gridlines and a white highlighted crew (keylines all round). */
function crowded(paper: PaperSize, textScale = 1, lineScale = 1): Spec {
  const s = decade("eights", "men", 2000, ["lina 1"]);
  return {
    ...s,
    divisions: "all",
    colours: { lina: { middle: "FFFFFF", edge1: "FFFFFF", edge2: "FFFFFF" } },
    paper, textScale, lineScale, joinYears: true, verticalGridlines: true, horizontalGridlines: true,
  };
}

/** The distance between the parallel sides of a band's piece (a four-cornered polygon). */
function thickness(p: Path): number {
  const [a, b, , d] = p.map((s) => [s[1], s[2]] as [number, number]);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])) / len;
}

/** The height of a row: the closest any two names on the left are. */
function rowHeight(g: ReturnType<typeof layout>): number {
  const ys = g.crewLabels.filter((l) => l.anchor === "end").map((l) => l.y).sort((a, b) => a - b);
  return Math.min(...ys.slice(1).map((y, i) => y - ys[i]));
}

describe("the paper size", () => {
  const a3 = chart(eightsWomen, clubs, sparse("A3"), FONTS["noto-sans"], ALL_FONTS);

  it.each(["A4", "A2", "A1", "A0"] as const)("only scales the chart: %s is A3's drawing", (size) => {
    const other = chart(eightsWomen, clubs, sparse(size), FONTS["noto-sans"], ALL_FONTS);
    expect(other.width).toBe(a3.width);
    expect(other.height).toBe(a3.height);
    expect(other.layers).toEqual(a3.layers);
  });

  it("gives the SVG the paper's size, with the drawing in A3's units", () => {
    const a1 = toSvg(chart(eightsWomen, clubs, sparse("A1"), FONTS["noto-sans"], ALL_FONTS));
    expect(a1).toMatch(/^<svg [^>]*width="841mm" height="594mm" viewBox="0 0 420 297">/);
    const body = (svg: string) => svg.slice(svg.indexOf(">") + 1);
    expect(body(a1)).toBe(body(toSvg(a3)));
  });

  it("leaves A3 charts as they were: drawn at their own size", () => {
    expect(a3.paper).toEqual([a3.width, a3.height]);
    expect(placement(a3)).toEqual({ scale: 1, dx: 0, dy: 0 });
  });

  it("centres the drawing where the paper's sides aren't quite in A3's proportion", () => {
    const a1 = chart(eightsWomen, clubs, sparse("A1"), FONTS["noto-sans"], ALL_FONTS);
    // A1 landscape is 841 by 594 mm: twice A3's height, and 1 mm more than twice its width.
    expect(placement(a1)).toEqual({ scale: 2, dx: 0.5, dy: 0 });
  });

  it("keeps the finest lines at their A3 sizes, which scale with the paper", () => {
    const scene = chart(eightsMen, clubs, crowded("A3"), FONTS["noto-sans"], ALL_FONTS);
    const finest = (colour: string) => Math.min(...scene.layers.filter((l) => l.stroke === colour && l.paths.length).map((l) => l.width!));
    const keylines = scene.layers.filter((l) => l.fill === "#333333").flatMap((l) => l.paths).filter((p) => p.length === 5);
    expect(keylines.length).toBeGreaterThan(0);
    // This chart is crowded enough that its gridlines are at the floor.
    expect(finest(GRIDLINE)).toBeCloseTo(0.1, 9);
    expect(Math.min(...keylines.map(thickness).filter((t) => Number.isFinite(t)))).toBeGreaterThanOrEqual(0.08 - 1e-6);
    expect(finest(RULE)).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(finest(GREY)).toBeGreaterThanOrEqual(0.15 - 1e-9);
  });

  it.each(["A4", "A2", "A1", "A0"] as const)("only scales a crowded chart too, at the floors: %s is A3's drawing", (size) => {
    const a3c = chart(eightsMen, clubs, crowded("A3"), FONTS["noto-sans"], ALL_FONTS);
    const other = chart(eightsMen, clubs, crowded(size), FONTS["noto-sans"], ALL_FONTS);
    expect(other.layers).toEqual(a3c.layers);
  });
});

describe("the size of text and the width of lines", () => {
  const g = (t: number, l: number) => layout(eightsWomen, clubs, sparse("A3", t, l), ALL_FONTS);
  type G = ReturnType<typeof g>;
  const text = [(x: G) => x.title.cap, (x: G) => x.years[0].cap, (x: G) => x.crewLabels[0].cap];
  const lines = [(x: G) => x.lineWidth, (x: G) => x.greyWidth];

  it("are normal unless chosen", () => {
    expect(DEFAULTS.textScale).toBe(1);
    expect(DEFAULTS.lineScale).toBe(1);
  });

  it("scale the title, years and names, and only those, by the text size", () => {
    const [normal, big] = [g(1, 1), g(1.5, 1)];
    for (const pick of text) expect(pick(big)).toBeCloseTo(1.5 * pick(normal), 9);
    for (const pick of lines) expect(pick(big)).toBe(pick(normal));
  });

  it("scale the lines, and only those, by the line width", () => {
    const [normal, thin] = [g(1, 1), g(1, 0.7)];
    for (const pick of lines) expect(pick(thin)).toBeCloseTo(0.7 * pick(normal), 9);
    for (const pick of text) expect(pick(thin)).toBe(pick(normal));
  });

  it("never make names or highlighted lines too big for their rows", () => {
    const larger = layout(eightsMen, clubs, crowded("A3", 2, 2), ALL_FONTS);
    const row = rowHeight(larger);
    expect(larger.crewLabels[0].cap).toBeLessThanOrEqual(0.6 * row + 1e-9);
    expect(larger.crewLabels[0].cap).toBeCloseTo(0.6 * row, 6);
    expect(larger.lineWidth).toBeCloseTo(0.8 * row, 6);
  });
});
