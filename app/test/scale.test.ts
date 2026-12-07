// The paper size only scales the chart: it is laid out on A3 and scaled to
// the paper, except that on smaller paper nothing prints finer than on A3;
// and the size of text and lines is a setting of its own.

import { describe, expect, it } from "vitest";
import { GREY, GRIDLINE, RULE, layout } from "../src/layout.ts";
import { chart } from "../src/render.ts";
import { type Path, placement } from "../src/scene.ts";
import type { PaperSize, Spec, TextAndLines } from "../src/spec.ts";
import { toSvg } from "../src/svg.ts";
import { ALL_FONTS, FONTS, clubs, decade, series } from "./fixtures.ts";

const eightsWomen = series("eights", "women");
const eightsMen = series("eights", "men");

/** Divisions I and II of women's Eights, 2000 to 2009: rows tall enough that no floor applies, even on A4. */
function sparse(size: PaperSize, textAndLines: TextAndLines = "standard"): Spec {
  const s = decade("eights", "women", 2000, ["lady 1", "trin 1", "lina 1"]);
  return { ...s, chart: { ...s.chart, divisions: [1, 2] }, page: { ...s.page, size, textAndLines, yearLinks: true } };
}

/** Every division of men's Eights, 2000 to 2009, with gridlines and a white highlighted crew (keylines all round). */
function crowded(size: PaperSize, textAndLines: TextAndLines = "standard"): Spec {
  const s = decade("eights", "men", 2000, ["lina 1"]);
  return {
    ...s,
    chart: { ...s.chart, divisions: "all" },
    colours: { lina: { main: "#FFFFFF", accent: "#FFFFFF", accent2: "#FFFFFF" } },
    page: { ...s.page, size, textAndLines, yearLinks: true, verticalGridlines: true, horizontalGridlines: true },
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
    expect(layout(eightsWomen, clubs, sparse("A3"), ALL_FONTS).fine).toBe(1);
  });

  it("centres the drawing where the paper's sides aren't quite in A3's proportion", () => {
    const a1 = chart(eightsWomen, clubs, sparse("A1"), FONTS["noto-sans"], ALL_FONTS);
    // A1 landscape is 841 by 594 mm: twice A3's height, and 1 mm more than twice its width.
    expect(placement(a1)).toEqual({ scale: 2, dx: 0.5, dy: 0 });
  });

  it("prints nothing on A4 finer than it would on A3", () => {
    const scene = chart(eightsMen, clubs, crowded("A4"), FONTS["noto-sans"], ALL_FONTS);
    const { scale } = placement(scene);
    const finest = (colour: string) => Math.min(...scene.layers.filter((l) => l.stroke === colour && l.paths.length).map((l) => l.width!));
    const keylines = scene.layers.filter((l) => l.fill === "#333333").flatMap((l) => l.paths).filter((p) => p.length === 5);
    expect(keylines.length).toBeGreaterThan(0);
    const mm = {
      grey: finest(GREY) * scale,
      rule: finest(RULE) * scale,
      gridline: finest(GRIDLINE) * scale,
      keyline: Math.min(...keylines.map(thickness).filter((t) => Number.isFinite(t))) * scale,
    };
    expect(mm.grey).toBeGreaterThanOrEqual(0.15 - 1e-9);
    expect(mm.rule).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(mm.gridline).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(mm.keyline).toBeGreaterThanOrEqual(0.08 - 1e-6);
    // This chart is crowded enough that its gridlines and keylines are at the floor.
    expect(mm.gridline).toBeCloseTo(0.1, 9);
    expect(mm.keyline).toBeCloseTo(0.08, 6);
  });

  it("is the scaled A3 chart on A4 but for the floors", () => {
    const a4 = layout(eightsMen, clubs, crowded("A4"), ALL_FONTS);
    const a3 = layout(eightsMen, clubs, crowded("A3"), ALL_FONTS);
    expect(a4.fine).toBeCloseTo(297 / 210, 3);
    expect(a4.lines).toEqual(a3.lines);
    expect(a4.crewLabels).toEqual(a3.crewLabels);
  });
});

describe("the size of text and lines", () => {
  const g = (t: TextAndLines) => layout(eightsWomen, clubs, sparse("A3", t), ALL_FONTS);

  it("is standard unless chosen", () => {
    expect(sparse("A3").page.textAndLines).toBe("standard");
  });

  it("makes the title, names and lines bigger or smaller on a sparse chart", () => {
    const [smaller, standard, larger] = (["smaller", "standard", "larger"] as const).map((t) => g(t));
    for (const pick of [
      (x: typeof standard) => x.title.cap,
      (x: typeof standard) => x.crewLabels[0].cap,
      (x: typeof standard) => x.lineWidth,
      (x: typeof standard) => x.greyWidth,
    ]) {
      expect(pick(smaller)).toBeLessThan(pick(standard));
      expect(pick(larger)).toBeGreaterThan(pick(standard));
    }
  });

  it("never makes names or highlighted lines too big for their rows", () => {
    const larger = layout(eightsMen, clubs, crowded("A3", "larger"), ALL_FONTS);
    const row = rowHeight(larger);
    expect(larger.crewLabels[0].cap).toBeLessThanOrEqual(0.6 * row + 1e-9);
    expect(larger.crewLabels[0].cap).toBeCloseTo(0.6 * row, 6);
    expect(larger.lineWidth).toBeLessThanOrEqual(0.8 * row + 1e-9);
  });
});
