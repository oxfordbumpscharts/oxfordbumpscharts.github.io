import { describe, expect, it } from "vitest";
import { backing, chains, crossedGrey, dashParts, drawingOrder, offset, pieces, subtract } from "../src/draw.ts";
import type { Point } from "../src/layout.ts";
import { render } from "../src/render.ts";
import type { Spec } from "../src/spec.ts";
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

  it.each([
    ["vertical gridlines", (s: Spec) => { s.verticalGridlines = true; }],
    ["horizontal gridlines", (s: Spec) => { s.horizontalGridlines = true; }],
    ["alternate places shaded", (s: Spec) => { s.shadePlaces = true; }],
  ] as const)("draws %s only when asked", (_, turnOn) => {
    const spec = decade("eights", "men", 2000, []);
    const without = render(series("eights", "men"), clubs, spec, FONTS["noto-sans"], ALL_FONTS);
    turnOn(spec);
    const withLines = render(series("eights", "men"), clubs, spec, FONTS["noto-sans"], ALL_FONTS);
    expect(withLines.length).toBeGreaterThan(without.length);
  });

  it("draws years joined across gutters with no invalid coordinates", () => {
    const spec = decade("torpids", "men", 2000, ["lina 1", "lady 1"]);
    spec.yearGaps = true;
    const svg = render(series("torpids", "men"), clubs, spec, FONTS["noto-sans"], ALL_FONTS);
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  });
});

describe("crossedGrey", () => {
  // One crew going up a place, one going down: they cross halfway.
  const up = { points: [[0, 10], [10, 0]] as Point[], dotted: false };
  const down = { points: [[0, 0], [10, 10]] as Point[], dotted: false };

  it("leaves a gap in the line going under, not the one going up", () => {
    for (const runs of [[up, down], [down, up]]) {
      const { strokes: solid } = crossedGrey(runs, 10, 0.5, 0.5);
      // The rising line whole, and the falling one in two pieces.
      expect(solid).toHaveLength(3);
      const pieces = solid.filter((p) => p[0][2] === 0);
      expect(pieces).toHaveLength(1);
      expect(pieces[0]).toHaveLength(2);
    }
  });

  it("cuts the gap's ends parallel to the line going over, an even distance from it", () => {
    // The line going down at 45 degrees under one going up, square to it.
    const { fills } = crossedGrey([up, down], 10, 0.5, 0.5);
    expect(fills).toHaveLength(2);
    // No corner of the slivers is nearer the line going up than its half
    // width and the clearance (0.75), and the slanted ends are exactly that.
    const fromUp = ([, x, y]: (string | number)[]) => Math.abs((x as number) + (y as number) - 10) / Math.SQRT2;
    const corners = fills.flatMap((p) => p.filter((step) => step[0] !== "Z"));
    for (const c of corners) expect(fromUp(c)).toBeGreaterThanOrEqual(0.75 - 1e-9);
    expect(corners.filter((c) => Math.abs(fromUp(c) - 0.75) < 1e-9)).toHaveLength(4);
  });

  it("cuts each of two crews that bump and bump back only where it goes under", () => {
    // A goes up over B, then B goes up over A, on consecutive days (or at
    // a steeper angle, as across a gutter).
    for (const [x1, x2] of [[10, 20], [10, 12]]) {
      const a = { points: [[0, 10], [x1, 0], [x2, 10]] as Point[], dotted: false };
      const b = { points: [[0, 0], [x1, 10], [x2, 0]] as Point[], dotted: false };
      for (const runs of [[a, b], [b, a]]) {
        const { strokes } = crossedGrey(runs, 10, 0.5, 0.5);
        // Each line in two pieces, either side of the one gap where it goes under.
        expect(strokes).toHaveLength(4);
        // A whole from its start round its peak, through the first
        // crossing; B whole round its trough to its end, through the second.
        expect(strokes.find((s) => s[0][1] === 0 && s[0][2] === 10)).toHaveLength(3);
        expect(strokes.find((s) => s[s.length - 1][1] === x2 && s[s.length - 1][2] === 0)).toHaveLength(3);
      }
    }
  });

  it("leaves lines in a gutter whole, even beside a crossing just past it", () => {
    // Across a gutter from x = 0 to 2, two crews close up four places
    // (steeply, so close together); then, on the next day, one crosses the other.
    const gutter: [number, number] = [0, 2];
    const below = { points: [[-10, 25], [0, 25], [2, 5], [12, 5]] as Point[], dotted: false };
    const crossing = { points: [[-10, 30], [0, 30], [2, 10], [12, 0]] as Point[], dotted: false };
    const { strokes } = crossedGrey([below, crossing], 10, 0.5, 0.45, [gutter]);
    const across = (from: Point, to: Point) =>
      strokes.some((s) => s.some((p, i) => p[1] === from[0] && p[2] === from[1] && s[i + 1]?.[1] === to[0] && s[i + 1]?.[2] === to[1]));
    expect(across([0, 25], [2, 5])).toBe(true);
    expect(across([0, 30], [2, 10])).toBe(true);
    // The crossing still cuts the line below, just past the gutter.
    expect(strokes).toHaveLength(3);
  });

  it("leaves lines that don't cross whole", () => {
    const level = { points: [[0, 20], [10, 20]] as Point[], dotted: false };
    expect(crossedGrey([up, level], 10, 0.5, 0.5).strokes).toHaveLength(2);
  });
});

describe("subtract", () => {
  it("takes gaps out of the parts drawn", () => {
    expect(subtract([[0, 0.5], [0.6, 1]], [[0.4, 0.7]])).toEqual([[0, 0.4], [0.7, 1]]);
    expect(subtract([[0, 1]], [[-0.1, 0.2]])).toEqual([[0.2, 1]]);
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
  const colours = { middle: "#002147", edge1: "#FEF200", edge2: "#FEF200" };
  const grid = [0, 10, 20, 30];

  it("are ordered so a day climbing more steeply is drawn above one climbing less", () => {
    // Down two places, down one, level, up one, then up two.
    const [chain] = chains([{ points: [[0, 0], [10, 10], [20, 15], [30, 15], [40, 10], [50, 0]], dotted: false }]);
    const rises = pieces(chain, colours, 3, 10, [...grid, 40, 50]).map((p) => p.rise);
    for (let i = 1; i < rises.length; i++) expect(rises[i]).toBeGreaterThan(rises[i - 1]);
    expect(rises[2]).toBe(0);
  });

  // Two crews one place (5) apart both move up a place across a gutter from
  // x = 10 to 12, so steeply that their lines (3 wide) overlap there. The
  // order the pieces are drawn in, each named by its line and day: b
  // before the gutter, g across it, a after it. The lower line is listed
  // first, so list order would put the upper one on top wherever they tie.
  const gutter: [number, number] = [10, 12];
  const drawn = (upper: Point[], lower: Point[]) => {
    const named = (name: string, points: Point[]) => {
      const [chain] = chains([{ points, dotted: false }]);
      return pieces(chain, colours, 3, 10, [0, 10, 12, 22], [gutter]).map((p, i) => ({ ...p, name: name + "bga"[i] }));
    };
    return [...named("L", lower), ...named("U", upper)].sort(drawingOrder).map((p) => p.name);
  };

  it("keep, across a gutter, the order the lines have on the days either side", () => {
    // The lower crew bumps on the last day before the gutter and the first
    // after it, the second time bumping the upper crew: it is on top
    // throughout, so which is on top doesn't change at the corners.
    const order = drawn([[0, 5], [10, 5], [12, 0], [22, 5]], [[0, 15], [10, 10], [12, 5], [22, 0]]);
    expect(Math.max(...["Ub", "Ug", "Ua"].map((n) => order.indexOf(n))))
      .toBeLessThan(Math.min(...["Lb", "Lg", "La"].map((n) => order.indexOf(n))));
  });

  it("put the crew ahead on top across a gutter where the lines rise equally either side", () => {
    // Both row over either side of the gutter.
    const order = drawn([[0, 5], [10, 5], [12, 0], [22, 0]], [[0, 10], [10, 10], [12, 5], [22, 5]]);
    // Each piece of the lower line under every piece of the upper it touches.
    for (const [under, over] of [["Lb", "Ub"], ["Lb", "Ug"], ["Lg", "Ub"], ["Lg", "Ug"], ["Lg", "Ua"], ["La", "Ug"], ["La", "Ua"]]) {
      expect(order.indexOf(under), `${under} under ${over}`).toBeLessThan(order.indexOf(over));
    }
  });

  it("reach over each seam with the next piece and the one before, within the line's own outline", () => {
    // Round sharp corners across a gutter, then on into a day without racing.
    const [chain] = chains([
      { points: [[0, 5], [10, 10], [12, 0], [22, 0]], dotted: false },
      { points: [[22, 0], [32, 5]], dotted: true },
    ]);
    const grid = [0, 10, 12, 22, 32];
    const ps = pieces(chain, colours, 3, 10, grid, [[10, 12]]);
    const outline = backing(chain, colours, 3, 10, grid);
    const subpaths = (path: (string | number)[][]) => {
      const out: Point[][] = [];
      for (const [op, x, y] of path) {
        if (op === "M") out.push([]);
        if (op === "M" || op === "L") out[out.length - 1].push([x as number, y as number]);
      }
      return out;
    };
    // Inside a polygon, or on its edge.
    const within = ([x, y]: Point, poly: Point[]) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [[xi, yi], [xj, yj]] = [poly[i], poly[j]];
        const [dx, dy] = [xj - xi, yj - yi];
        const t = Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(xi + dx * t - x, yi + dy * t - y) < 1e-9) return true;
        if (yi > y !== yj > y && x < xi + ((y - yi) * dx) / dy) inside = !inside;
      }
      return inside;
    };
    // Bands in order: three stripes, then keylines on the two pale edges.
    const lipsOf = (p: (typeof ps)[number]) => p.layers.map((l) => subpaths(l.paths[0]).slice(1));
    // Solid pieces: a lip each way they meet another, in each band.
    expect(lipsOf(ps[0]).map((l) => l.length)).toEqual([1, 1, 1, 1, 1]);
    expect(lipsOf(ps[1]).map((l) => l.length)).toEqual([2, 2, 2, 2, 2]);
    expect(lipsOf(ps[2]).map((l) => l.length)).toEqual([2, 2, 2, 2, 2]);
    // The dashed day: only its first dash meets the piece before.
    expect(lipsOf(ps[3]).map((l) => l.length)).toEqual(Array(5 * 3).fill(0).map((_, i) => (i % 3 === 0 ? 1 : 0)));
    // Each band's lips within the same band's outline (a piece's layers are
    // its parts, band by band, as the outline's are its bands).
    for (const p of ps) {
      p.layers.forEach((l, i) => {
        const band = outline[Math.floor(i / (p.layers.length / outline.length))];
        for (const lip of subpaths(l.paths[0]).slice(1)) {
          for (const v of lip) expect(band.paths.some((b) => within(v, subpaths(b)[0])), `${v} in ${l.fill}`).toBe(true);
        }
      });
    }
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
