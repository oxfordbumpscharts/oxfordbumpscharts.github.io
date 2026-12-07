// scene(geometry, font): the shapes of a chart laid out by layout(), with its
// text converted to outlines, so it prints the same anywhere without fonts;
// and draw(geometry, font), the same as SVG.

import { isPale } from "./colour.ts";
import type { Colours } from "./data.ts";
import { type Geometry, type Label, type Point, type Run, GREY, RULE } from "./layout.ts";
import { type Layer, type Path, type Scene, polygon, polyline, rect } from "./scene.ts";
import { toSvg } from "./svg.ts";
import { type FontPair, outline, sizeForCap } from "./text.ts";

const KEYLINE = "#333333";

/**
 * A polyline moved sideways by d (positive: to the right of its direction),
 * with mitred corners. Its two ends stay on the verticals through the
 * original ends, so a line starts and stops exactly on the x-position (a
 * year's start or end) where it does; or, for an end flagged in `flat`
 * (where a line leaves the divisions shown), on the horizontal through it.
 */
export function offset(points: Point[], d: number, flat: [boolean, boolean] = [false, false]): Point[] {
  const n = points.length;
  const normal = (a: Point, b: Point): Point => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  };
  return points.map((p, i) => {
    const n1 = i > 0 ? normal(points[i - 1], p) : null;
    const n2 = i < n - 1 ? normal(p, points[i + 1]) : null;
    if (!n1 || !n2) {
      const [nx, ny] = n1 ?? n2 ?? [0, 0];
      // The offset edge runs along the segment (direction (ny, -nx)); where
      // it crosses this end's vertical: at x = p.x.
      const ux = ny;
      const uy = -nx;
      if (flat[i === 0 ? 0 : 1]) {
        // Where it crosses this end's horizontal: at y = p.y.
        if (Math.abs(uy) < 1e-9) return [p[0] + nx * d, p[1] + ny * d];
        const t = -(ny * d) / uy;
        return [p[0] + nx * d + ux * t, p[1]];
      }
      if (Math.abs(ux) < 1e-9) return [p[0] + nx * d, p[1] + ny * d];
      const t = -(nx * d) / ux;
      return [p[0], p[1] + ny * d + uy * t];
    }
    // The mitre: along the bisector, lengthened so each side keeps its width.
    let bx = n1[0] + n2[0];
    let by = n1[1] + n2[1];
    const len = Math.hypot(bx, by) || 1;
    bx /= len;
    by /= len;
    const cos = Math.max(bx * n1[0] + by * n1[1], 0.25);
    return [p[0] + (bx * d) / cos, p[1] + (by * d) / cos];
  });
}

function text(font: FontPair, l: Label): Layer {
  return { fill: l.colour, paths: [outline(font, l.text, l.x, l.y, { size: sizeForCap(font, l.cap), bold: l.bold }, l.anchor)] };
}

/**
 * A highlighted line's bands, as [from, to, colour], offsets from its centre
 * (negative: to the left of its direction): three equal stripes, the accent
 * on the left, the main colour in the middle and the second accent on the
 * right; and a dark keyline along any outer edge whose colour is pale (so a
 * white edge still shows on white paper), and between two pale stripes.
 */
function bands(c: Colours, width: number): [number, number, string][] {
  const w = width / 3;
  const k = Math.max(w * 0.18, 0.08);
  const accent = c.accent ?? c.main;
  const accent2 = c.accent2 ?? accent;
  const out: [number, number, string][] = [
    [-1.5 * w, -0.5 * w, accent],
    [-0.5 * w, 0.5 * w, c.main],
    [0.5 * w, 1.5 * w, accent2],
  ];
  if (isPale(accent)) out.push([-1.5 * w - k, -1.5 * w, KEYLINE]);
  if (isPale(accent2)) out.push([1.5 * w, 1.5 * w + k, KEYLINE]);
  if (isPale(accent) && isPale(c.main) && accent !== c.main) out.push([-0.5 * w - k / 2, -0.5 * w + k / 2, KEYLINE]);
  if (isPale(accent2) && isPale(c.main) && accent2 !== c.main) out.push([0.5 * w - k / 2, 0.5 * w + k / 2, KEYLINE]);
  return out;
}

/** One day's piece of a highlighted line: its shapes, and whether it rises, falls or holds. */
export interface Piece {
  layers: Layer[];
  /** 0 falling, 1 level, 2 rising: drawn in that order, so rising crews are on top. */
  order: number;
}

/** A line made of runs that meet end to end, with which of its segments are dashed. */
export interface Chain {
  points: Point[];
  dashed: boolean[];
}

/** Join runs that meet end to end, so their edges are worked out together. */
export function chains(runs: Run[]): Chain[] {
  const out: Chain[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    const end = last?.points[last.points.length - 1];
    const startsAtEnd = end && end[0] === r.points[0][0] && end[1] === r.points[0][1];
    const chain = startsAtEnd ? last : { points: [r.points[0]], dashed: [] };
    if (!startsAtEnd) out.push(chain);
    for (let i = 1; i < r.points.length; i++) {
      chain.points.push(r.points[i]);
      chain.dashed.push(r.dotted);
    }
  }
  return out;
}

/**
 * Where a crew didn't race (a day it sat out, a day nobody raced, a year
 * without results), its line is dashed: a dash a quarter of a day long
 * centred on each day's start, middle and end, so over any run of days
 * the dashes and the gaps between them are all a quarter of a day. Within
 * one day that is an eighth at each end (meeting the next day's eighth, or
 * the solid line) and a quarter in the middle. The parts of a segment of
 * `days` days that are drawn, as fractions of it.
 */
export function dashParts(days: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < days; k++) {
    for (const [a, b] of [[0, 0.125], [0.375, 0.625], [0.875, 1]]) out.push([(k + a) / days, (k + b) / days]);
  }
  return out;
}

/** A drawn part of a chain: along segment `s`, from fraction t0 to t1. */
interface Part {
  s: number;
  t0: number;
  t1: number;
}

/**
 * A chain's band edges, worked out over the whole chain, so solid days and
 * dashes share mitred corners exactly: `at(s, d, t)` is the point at
 * fraction t along segment s of the edge offset d from the centre (at either
 * end of a segment, the mitred corner it shares with the next; elsewhere,
 * square across); and the parts of each segment that are drawn.
 */
function shape(chain: Chain, stepW: number, grid: number[]) {
  const { points } = chain;
  // An end that isn't on an x-position is where the line leaves the
  // divisions shown: cut it along that edge, not across the page.
  const onGrid = (x: number) => grid.some((g) => Math.abs(g - x) < 1e-6);
  const flat: [boolean, boolean] = [!onGrid(points[0][0]), !onGrid(points[points.length - 1][0])];
  const edges = new Map<number, Point[]>();
  const edge = (d: number) => {
    if (!edges.has(d)) edges.set(d, offset(points, d, flat));
    return edges.get(d)!;
  };
  const at = (s: number, d: number, t: number): Point => {
    if (t === 0) return edge(d)[s];
    if (t === 1) return edge(d)[s + 1];
    const [A, B] = [points[s], points[s + 1]];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    const n: Point = [-(B[1] - A[1]) / len, (B[0] - A[0]) / len];
    return [A[0] + (B[0] - A[0]) * t + n[0] * d, A[1] + (B[1] - A[1]) * t + n[1] * d];
  };
  const parts: Part[][] = [];
  for (let s = 0; s < points.length - 1; s++) {
    const days = Math.max(1, Math.round((points[s + 1][0] - points[s][0]) / stepW));
    const ts = chain.dashed[s] ? dashParts(days) : [[0, 1] as [number, number]];
    parts.push(ts.map(([t0, t1]) => ({ s, t0, t1 })));
  }
  return { edge, at, parts };
}

/**
 * A highlighted line, as one piece per day, each band a filled shape
 * between its two offset edges. Pieces meet along their mitres; see
 * backing() for what fills the seams between them.
 */
export function pieces(chain: Chain, c: Colours, width: number, stepW: number, grid: number[]): Piece[] {
  const { points } = chain;
  const bs = bands(c, width);
  const { at, parts } = shape(chain, stepW, grid);
  return parts.map((ps, s) => {
    const layers: Layer[] = [];
    for (const [a, b, colour] of bs) {
      for (const { t0, t1 } of ps) {
        layers.push({ fill: colour, paths: [polygon([at(s, a, t0), at(s, a, t1), at(s, b, t1), at(s, b, t0)])] });
      }
    }
    const dy = points[s + 1][1] - points[s][1];
    return { layers, order: dy < -1e-9 ? 2 : dy > 1e-9 ? 0 : 1 };
  });
}

/**
 * The same shapes as a line's pieces, but each unbroken stretch of a band
 * as one shape, drawn beneath all the pieces. Renderers that smooth edges
 * can leave a hairline of the paper showing where two shapes meet (here,
 * where one day's piece meets the next); this fills it with the band's own
 * colour, while the pieces on top keep a rising crew above where lines cross.
 */
export function backing(chain: Chain, c: Colours, width: number, stepW: number, grid: number[]): Layer[] {
  const { edge, at, parts } = shape(chain, stepW, grid);
  // Join parts that meet: within a segment, or across a corner.
  const stretches: [Part, Part][] = [];
  for (const p of parts.flat()) {
    const last = stretches[stretches.length - 1];
    const meets = last && ((last[1].s === p.s && Math.abs(last[1].t1 - p.t0) < 1e-9) ||
      (last[1].s + 1 === p.s && last[1].t1 === 1 && p.t0 === 0));
    if (meets) last[1] = p;
    else stretches.push([p, p]);
  }
  const side = (d: number, [from, to]: [Part, Part]): Point[] => {
    const out = [at(from.s, d, from.t0)];
    for (let s = from.s; s < to.s; s++) out.push(edge(d)[s + 1]);
    out.push(at(to.s, d, to.t1));
    return out;
  };
  return bands(c, width).map(([a, b, colour]) => ({
    fill: colour,
    paths: stretches.map((st) => polygon([...side(a, st), ...side(b, st).reverse()])),
  }));
}

/** An ordinary crew's dashed run: the dashes, as one path of separate strokes. */
function greyDashes(points: Point[], stepW: number): Path {
  const out: Path = [];
  for (let s = 0; s < points.length - 1; s++) {
    const [a, b] = [points[s], points[s + 1]];
    const days = Math.max(1, Math.round((b[0] - a[0]) / stepW));
    for (const [t0, t1] of dashParts(days)) {
      out.push(["M", a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]);
      out.push(["L", a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]);
    }
  }
  return out;
}

const vertical = (x: number, y0: number, y1: number): Path => polyline([[x, y0], [x, y1]]);

export function scene(g: Geometry, font: FontPair): Scene {
  const layers: Layer[] = [];
  layers.push({ fill: "#FFFFFF", paths: [rect(0, 0, g.width, g.height)] });

  // Years without results, and days none of the crews shown raced, shaded.
  layers.push({ fill: "#F0F0F0", paths: g.gaps.map((r) => rect(r.x0, r.y0, r.x1, r.y1)) });

  // Division boundaries, and the change of year.
  layers.push({
    stroke: RULE,
    width: g.greyWidth * 0.8,
    paths: [
      ...g.divisionRules.map((r) => polyline([[r.x0, r.y], [r.x1, r.y]])),
      ...g.yearRules.map((x) => vertical(x, g.plotTop, g.plotBottom)),
    ],
  });

  // Optionally (spec.page.dayLines), a thin line at every x-position.
  if (g.dayLines) {
    layers.push({ stroke: "#B0B0B0", width: g.greyWidth * 0.4, paths: g.grid.map((x) => vertical(x, g.plotTop, g.plotBottom)) });
  }

  const stepW = g.grid[1] - g.grid[0];

  // Ordinary crews: solid where they raced, dashed where they didn't.
  const ordinary = g.lines.filter((l) => !l.colours).flatMap((l) => l.runs);
  layers.push({
    stroke: GREY, width: g.greyWidth, join: "round", cap: "round",
    paths: ordinary.filter((r) => !r.dotted).map((r) => polyline(r.points)),
  });
  layers.push({
    stroke: GREY, width: g.greyWidth, join: "round", cap: "butt",
    paths: ordinary.filter((r) => r.dotted).map((r) => greyDashes(r.points, stepW)),
  });

  // Highlighted crews, on top: each day's pieces with falling crews below
  // level ones and rising crews on top, so where two highlighted crews
  // cross, the one going up is drawn over. Stretches without racing are
  // dashed, among the level pieces.
  const all: Piece[] = [];
  for (const l of g.lines.filter((l) => l.colours)) {
    for (const chain of chains(l.runs)) {
      layers.push(...backing(chain, l.colours!, g.lineWidth, stepW, g.grid));
      all.push(...pieces(chain, l.colours!, g.lineWidth, stepW, g.grid));
    }
  }
  all.sort((a, b) => a.order - b.order);
  for (const p of all) layers.push(...p.layers);

  for (const l of [g.title, ...g.years, ...g.divisionLabels, ...g.crewLabels]) layers.push(text(font, l));

  return { width: g.width, height: g.height, title: g.title.text, description: g.description, layers };
}

export function draw(g: Geometry, font: FontPair): string {
  return toSvg(scene(g, font));
}
