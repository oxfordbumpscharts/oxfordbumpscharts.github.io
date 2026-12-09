// scene(geometry, font): the shapes of a chart laid out by layout(), with its
// text converted to outlines, so it prints the same anywhere without fonts;
// and draw(geometry, font), the same as SVG.

import { isPale } from "./colour.ts";
import type { Colours } from "./data.ts";
import { type Geometry, type Label, type Point, type Run, BAND, GREY, GRIDLINE, RULE, SHADE } from "./layout.ts";
import { type Layer, type Path, type Scene, polygon, polyline, rect } from "./scene.ts";
import { toSvg } from "./svg.ts";
import { type FontPair, outline, sizeForCap } from "./text.ts";

const KEYLINE = "#333333";
// The finest things are drawn, in mm on A3, so they still print there; on
// other paper they scale with the rest of the chart.
/** The finest rule or gridline. */
const MIN_RULE = 0.1;
/** The finest keyline along a highlighted line. */
const MIN_KEYLINE = 0.08;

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
 * (negative: to the left of its direction): three equal stripes, edge 1 on
 * the left, the middle colour in the middle and edge 2 on the right; and a
 * dark keyline along any outer edge whose colour is pale (so a white edge
 * still shows on white paper), and between two pale stripes.
 */
function bands(c: Colours, width: number): [number, number, string][] {
  const w = width / 3;
  const k = Math.max(w * 0.18, MIN_KEYLINE);
  const edge1 = c.edge1 ?? c.middle;
  const edge2 = c.edge2 ?? edge1;
  const out: [number, number, string][] = [
    [-1.5 * w, -0.5 * w, edge1],
    [-0.5 * w, 0.5 * w, c.middle],
    [0.5 * w, 1.5 * w, edge2],
  ];
  if (isPale(edge1)) out.push([-1.5 * w - k, -1.5 * w, KEYLINE]);
  if (isPale(edge2)) out.push([1.5 * w, 1.5 * w + k, KEYLINE]);
  if (isPale(edge1) && isPale(c.middle) && edge1 !== c.middle) out.push([-0.5 * w - k / 2, -0.5 * w + k / 2, KEYLINE]);
  if (isPale(edge2) && isPale(c.middle) && edge2 !== c.middle) out.push([0.5 * w - k / 2, 0.5 * w + k / 2, KEYLINE]);
  return out;
}

/**
 * How steeply a piece of line from a to b climbs: its angle above the
 * horizontal (y runs down the page), negative where it falls. Where crews
 * cross, the steeper climb goes over: the crew going up most is never
 * interrupted, and the one going down most is under everything it meets.
 */
export const rise = (a: Point, b: Point) => Math.atan2(a[1] - b[1], b[0] - a[0]);

/**
 * One day's piece of a highlighted line (or its move across a gutter): its
 * shapes, and where it comes in the drawing order (see drawingOrder()).
 */
export interface Piece {
  layers: Layer[];
  /**
   * See rise(): drawn in rising order, so the steepest climb is on top. In
   * a gutter, where crews never cross, a piece's own slope says nothing
   * about who is overtaking whom; and neighbours moving together there run
   * parallel and so close that they overlap. A piece in a gutter takes
   * instead the mean rise of its line's pieces either side, so two lines
   * overlapping there keep the order they have on the days either side,
   * and which is on top doesn't change at the corners where they bend.
   */
  rise: number;
  /** How far down the page its middle is: of two pieces that rise equally, the one higher up (the crew ahead) is on top. */
  y: number;
}

/** The order to draw pieces in, of lines that may overlap: see Piece. */
export const drawingOrder = (a: Piece, b: Piece) => (Math.abs(a.rise - b.rise) > 1e-9 ? a.rise - b.rise : b.y - a.y);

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
 * A highlighted line, as one piece per day (and one across each gutter
 * between years, from x0 to x1), each band a filled shape between its two
 * offset edges. Pieces meet along their mitres. Renderers that smooth
 * edges can leave a hairline of whatever is beneath showing where two
 * shapes meet: where the line is on paper, backing() fills it; where it
 * crosses over another highlighted line, which is drawn over the backing,
 * each band has a short lip reaching over the seam into the next piece and
 * the one before, in the same path, so whichever of two pieces is drawn
 * later covers the seam between them.
 */
export function pieces(
  chain: Chain, c: Colours, width: number, stepW: number, grid: number[], gutters: [number, number][] = [],
): Piece[] {
  const { points } = chain;
  const bs = bands(c, width);
  const { at, parts } = shape(chain, stepW, grid);
  const inGutter = (s: number) => {
    const [x0, x1] = [Math.min(points[s][0], points[s + 1][0]), Math.max(points[s][0], points[s + 1][0])];
    return gutters.some(([g0, g1]) => x0 >= g0 - 1e-9 && x1 <= g1 + 1e-9);
  };
  const rises = parts.map((_, s) => rise(points[s], points[s + 1]));
  const lipLength = width / 12;
  /**
   * The lip of band [a, b] of piece s over its seam with piece n, the next
   * or the one before, if their drawn parts meet there: the seam moved
   * along n by lipLength, but no further than the end of n's part there.
   */
  const lip = (s: number, n: number, a: number, b: number): Point[] => {
    const next = n === s + 1;
    const [mine, theirs] = next ? [parts[s][parts[s].length - 1], parts[n]?.[0]] : [parts[s][0], parts[n]?.[parts[n].length - 1]];
    if (!theirs || (next ? mine.t1 !== 1 || theirs.t0 !== 0 : mine.t0 !== 0 || theirs.t1 !== 1)) return [];
    const [p, q] = next ? [at(s, a, 1), at(s, b, 1)] : [at(s, a, 0), at(s, b, 0)];
    const [A, B] = [points[n], points[n + 1]];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    const k = ((next ? 1 : -1) * lipLength) / len;
    const u: Point = [(B[0] - A[0]) * k, (B[1] - A[1]) * k];
    // The far end of n's part, and which side of it the seam is.
    const far = next ? theirs.t1 : theirs.t0;
    const [f, g] = [at(n, a, far), at(n, b, far)];
    const side = ([x, y]: Point) => (g[0] - f[0]) * (y - f[1]) - (g[1] - f[1]) * (x - f[0]);
    const seam = Math.sign(side([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]));
    return clip([p, q, [q[0] + u[0], q[1] + u[1]], [p[0] + u[0], p[1] + u[1]]], (x) => -seam * side(x));
  };
  return parts.map((ps, s) => {
    const layers: Layer[] = [];
    for (const [a, b, colour] of bs) {
      for (const { t0, t1 } of ps) {
        const path = polygon([at(s, a, t0), at(s, a, t1), at(s, b, t1), at(s, b, t0)]);
        for (const l of [t0 === 0 ? lip(s, s - 1, a, b) : [], t1 === 1 ? lip(s, s + 1, a, b) : []]) {
          if (l.length) path.push(...polygon(l));
        }
        layers.push({ fill: colour, paths: [path] });
      }
    }
    let r = rises[s];
    if (inGutter(s)) {
      const either = [s - 1, s + 1].filter((k) => k >= 0 && k < parts.length && !inGutter(k)).map((k) => rises[k]);
      r = either.length ? either.reduce((sum, x) => sum + x, 0) / either.length : 0;
    }
    return { layers, rise: r, y: (points[s][1] + points[s + 1][1]) / 2 };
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

const vertical = (x: number, y0: number, y1: number): Path => polyline([[x, y0], [x, y1]]);

/** A circle, as four Bézier quarters. */
function circle(x: number, y: number, r: number): Path {
  const k = 0.5523 * r;
  return [
    ["M", x + r, y],
    ["C", x + r, y + k, x + k, y + r, x, y + r],
    ["C", x - k, y + r, x - r, y + k, x - r, y],
    ["C", x - r, y - k, x - k, y - r, x, y - r],
    ["C", x + k, y - r, x + r, y - k, x + r, y],
    ["Z"],
  ];
}

/** Parts of [0, 1] (sorted, not overlapping) with the gaps taken out. */
export function subtract(parts: [number, number][], gaps: [number, number][]): [number, number][] {
  let out = parts;
  for (const [g0, g1] of gaps) {
    out = out.flatMap(([a, b]): [number, number][] => {
      if (g1 <= a || g0 >= b) return [[a, b]];
      const keep: [number, number][] = [];
      if (g0 > a) keep.push([a, g0]);
      if (g1 < b) keep.push([g1, b]);
      return keep;
    });
  }
  return out;
}

/**
 * Where a gap is cut in a piece of line, as fractions along it: from where
 * the piece first meets the band around the line going over, at either
 * edge, to where it last leaves it. The stroke stops square at t0 and
 * starts again at t1; between, what is left of the piece outside the band
 * is filled.
 */
interface Gap {
  t0: number;
  t1: number;
}

/** One straight piece of an ordinary crew's line. */
interface Seg {
  run: number;
  a: Point;
  b: Point;
  /** See rise(): where two cross, the steeper climb goes over. */
  rise: number;
  /** In a gutter between years: never cut, and never cutting another. */
  inGutter: boolean;
}

/**
 * Where a line goes under another, a convex shape it is cut away within:
 * part of the outline of the line going over, widened by the clearance
 * either side, as a white stroke along it would cover. Its corners; for
 * each edge, a function of a point that is positive outside the edge; and
 * the pieces of the line going over that it is drawn around.
 */
interface Cut {
  corners: Point[];
  edges: ((p: Point) => number)[];
  from: number[];
}

function signedArea(poly: Point[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

function area(poly: Point[]): number {
  return Math.abs(signedArea(poly));
}

/** A cut with the given corners, in order either way round, around pieces `from`; null if it has no area. */
function cutWithin(corners: Point[], from: number[]): Cut | null {
  const a = signedArea(corners);
  if (Math.abs(a) < 1e-12) return null;
  const sign = a > 0 ? 1 : -1;
  const edges = corners.map((v, i) => {
    const w = corners[(i + 1) % corners.length];
    return ([px, py]: Point) => -sign * ((w[0] - v[0]) * (py - v[1]) - (w[1] - v[1]) * (px - v[0]));
  });
  return { corners, edges, from };
}

/** What of a convex polygon is inside a cut. */
const inside = (poly: Point[], c: Cut) => c.edges.reduce((p, f) => clip(p, f), poly);

/** A convex polygon cut down to where f, a linear function, is at most zero; empty if nothing is left. */
function clip(poly: Point[], f: (p: Point) => number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const fp = f(p);
    const fq = f(q);
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out.length >= 3 ? out : [];
}

/**
 * A convex polygon with the cuts taken out of it: the convex pieces left.
 * Outside a cut is, for each of its edges in turn, what is outside that edge
 * but inside the edges before it.
 */
function cutOut(poly: Point[], cuts: Cut[]): Point[][] {
  let pieces = [poly];
  for (const c of cuts) {
    pieces = pieces.flatMap((p) => {
      if (inside(p, c).length === 0) return [p];
      return c.edges
        .map((f, i) => c.edges.slice(0, i).reduce((q, g) => clip(q, g), clip(p, (x) => -f(x))))
        .filter((q) => q.length);
    });
  }
  return pieces;
}

/** What a stroke `width` wide covers along a piece of line, from fraction t0 to t1 (square ends). */
function strokeShape(seg: Seg, width: number, t0: number, t1: number): Point[] {
  const [a, b] = [seg.a, seg.b];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = (-(b[1] - a[1]) / len) * (width / 2);
  const ny = ((b[0] - a[0]) / len) * (width / 2);
  const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const [p, q] = [at(t0), at(t1)];
  return [[p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny], [p[0] - nx, p[1] - ny]];
}

/** The gap a cut makes in a piece of line `width` wide, or null if it misses the piece. */
function gapIn(seg: Seg, cut: Cut, width: number): Gap | null {
  const within = inside(strokeShape(seg, width, 0, 1), cut);
  if (within.length === 0) return null;
  const [dx, dy] = [seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]];
  const ts = within.map(([x, y]) => ((x - seg.a[0]) * dx + (y - seg.a[1]) * dy) / (dx * dx + dy * dy));
  return { t0: Math.min(...ts), t1: Math.max(...ts) };
}

/**
 * The outside corner a mitred stroke adds where a line bends at v, or null
 * where it runs straight on: bevelled beyond the mitre limit of 4, as SVG
 * and the PDFs draw it.
 */
function mitre(prev: Point, v: Point, next: Point, half: number): Point[] | null {
  const unit = (p: Point, q: Point): Point => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  };
  const d1 = unit(prev, v);
  const d2 = unit(v, next);
  const turn = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(turn) < 1e-12) return null;
  // The outside of the bend: to the right of a left turn, and the left of a right turn.
  const side = turn > 0 ? -1 : 1;
  const o1: Point = [-d1[1] * side, d1[0] * side];
  const o2: Point = [-d2[1] * side, d2[0] * side];
  const c1: Point = [v[0] + o1[0] * half, v[1] + o1[1] * half];
  const c2: Point = [v[0] + o2[0] * half, v[1] + o2[1] * half];
  const bis = Math.hypot(o1[0] + o2[0], o1[1] + o2[1]); // twice the cosine of half the turn
  if (2 / bis > 4) return [v, c1, c2];
  const reach = (2 * half) / bis / bis;
  return [v, c1, [v[0] + (o1[0] + o2[0]) * reach, v[1] + (o1[1] + o2[1]) * reach], c2];
}

/** Overlapping gaps, merged: each run of them, from its start to its end. */
function merged(gaps: Gap[]): [number, number][] {
  const out: [number, number][] = [];
  for (const g of [...gaps].sort((p, q) => p.t0 - q.t0)) {
    const last = out[out.length - 1];
    if (last && g.t0 <= last[1]) last[1] = Math.max(last[1], g.t1);
    else out.push([g.t0, g.t1]);
  }
  return out;
}

/**
 * Ordinary crews' lines, with a gap in each where another crosses over it:
 * of two pieces that cross, the one climbing more steeply goes over (see
 * rise()), so a crew going up crosses over one going up less, holding its
 * place or going down, and the crew going down most steeply is under all
 * it meets. Each gap leaves `clear` of paper either side of the line
 * going over, its ends cut parallel to it. Runs that meet end to end are
 * one line (see chains()), so a stretch without racing carries on from a
 * solid one round a mitred corner. In the gutters between years (from x0
 * to x1), where crews only close up or open out and so never cross, lines
 * are neither cut nor cut others. The result: the lines as strokes, solid
 * or dashed, square-ended and mitred; and, near gaps, shapes to be filled.
 */
export function crossedGrey(
  runs: Run[], stepW: number, width: number, clear: number, gutters: [number, number][] = [],
): { strokes: Path[]; fills: Path[] } {
  const lines = chains(runs);
  const segs: Seg[] = [];
  lines.forEach((c, run) => {
    for (let s = 0; s < c.points.length - 1; s++) {
      const [a, b] = [c.points[s], c.points[s + 1]];
      const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
      const inGutter = gutters.some(([g0, g1]) => x0 >= g0 - 1e-9 && x1 <= g1 + 1e-9);
      segs.push({ run, a, b, rise: rise(a, b), inGutter });
    }
  });
  // Sweep across the page, finding where pieces cross.
  const crossings: { under: number; over: number; u: number }[] = [];
  const byX = segs.map((_, i) => i).sort((i, j) => Math.min(segs[i].a[0], segs[i].b[0]) - Math.min(segs[j].a[0], segs[j].b[0]));
  let active: number[] = [];
  for (const i of byX) {
    const p = segs[i];
    const x0 = Math.min(p.a[0], p.b[0]);
    active = active.filter((j) => Math.max(segs[j].a[0], segs[j].b[0]) > x0 + 1e-9);
    for (const j of active) {
      const q = segs[j];
      if (q.run === p.run || p.inGutter || q.inGutter) continue;
      // Where p.a + t (p.b - p.a) meets q.a + u (q.b - q.a).
      const rx = p.b[0] - p.a[0];
      const ry = p.b[1] - p.a[1];
      const sx = q.b[0] - q.a[0];
      const sy = q.b[1] - q.a[1];
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-12) continue;
      const wx = q.a[0] - p.a[0];
      const wy = q.a[1] - p.a[1];
      const t = (wx * sy - wy * sx) / den;
      const u = (wx * ry - wy * rx) / den;
      if (t <= 1e-6 || t >= 1 - 1e-6 || u <= 1e-6 || u >= 1 - 1e-6) continue;
      // Pieces that cross aren't parallel, so they never climb equally.
      if (p.rise > q.rise) crossings.push({ under: j, over: i, u: t });
      else crossings.push({ under: i, over: j, u });
    }
    active.push(i);
  }
  // Where a line goes under another, it is cut away within the other's
  // outline, widened by the clearance either side: along the piece going
  // over, and the pieces either side of it round their mitred corners, but
  // no further, as a white stroke along the line going over would be. The
  // cuts are made in the piece that crosses and in its neighbours, in case
  // the gap runs on past a bend; but never in a piece where it crosses
  // over the part of the outline's line the cut is drawn around (as where
  // two crews bump and bump back, each going over in turn).
  const h = width / 2 + clear;
  const goesOver = new Set(crossings.map((c) => `${c.over}>${c.under}`));
  /** A piece and its neighbours along the same line, but none in a gutter. */
  const neighbours = (k: number) => [k - 1, k, k + 1].filter((m) => segs[m]?.run === segs[k].run && !segs[m].inGutter);
  /** The outline of the line going over around piece m, but for m itself (and for any piece in a gutter). */
  const around = new Map<number, Cut[]>();
  const aroundOf = (m: number) => {
    if (!around.has(m)) {
      const cuts: (Cut | null)[] = [];
      const [prev, next] = [m - 1, m + 1].map((k) => segs[k]?.run === segs[m].run && !segs[k].inGutter);
      if (prev) cuts.push(cutWithin(strokeShape(segs[m - 1], 2 * h, 0, 1), [m - 1]));
      if (next) cuts.push(cutWithin(strokeShape(segs[m + 1], 2 * h, 0, 1), [m + 1]));
      if (prev) cuts.push(cutWithin(mitre(segs[m - 1].a, segs[m].a, segs[m].b, h) ?? [], [m - 1, m]));
      if (next) cuts.push(cutWithin(mitre(segs[m].a, segs[m].b, segs[m + 1].b, h) ?? [], [m, m + 1]));
      around.set(m, cuts.filter((c): c is Cut => c !== null));
    }
    return around.get(m)!;
  };
  const cuts: Cut[][] = segs.map(() => []);
  for (const { under, over, u } of crossings) {
    const q = segs[over];
    const x: Point = [q.a[0] + (q.b[0] - q.a[0]) * u, q.a[1] + (q.b[1] - q.a[1]) * u];
    const ol = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]);
    let o: Point = [(q.b[0] - q.a[0]) / ol, (q.b[1] - q.a[1]) / ol];
    // Keep a shallow crossing's gap bounded: at less than about 11.5
    // degrees, the piece going over is cut round as if they crossed at that
    // angle, turned about the crossing.
    const p = segs[under];
    const pl = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
    const d: Point = [(p.b[0] - p.a[0]) / pl, (p.b[1] - p.a[1]) / pl];
    const sin = o[0] * d[1] - o[1] * d[0];
    if (Math.abs(sin) < 0.2) {
      const cos = o[0] * d[0] + o[1] * d[1] < 0 ? -Math.sqrt(0.96) : Math.sqrt(0.96);
      const s = sin < 0 ? -0.2 : 0.2;
      o = [cos * d[0] + s * d[1], cos * d[1] - s * d[0]];
    }
    // The piece going over, from end to end, measured along o from the crossing.
    const along = ([px, py]: Point) => o[0] * (px - x[0]) + o[1] * (py - x[1]);
    const n: Point = [-o[1] * h, o[0] * h];
    const at = (l: number): Point => [x[0] + o[0] * l, x[1] + o[1] * l];
    const [s0, s1] = [at(along(q.a)), at(along(q.b))];
    const own = cutWithin([
      [s0[0] + n[0], s0[1] + n[1]], [s1[0] + n[0], s1[1] + n[1]],
      [s1[0] - n[0], s1[1] - n[1]], [s0[0] - n[0], s0[1] - n[1]],
    ], [over]);
    const made = [...(own ? [own] : []), ...aroundOf(over)];
    for (const k of neighbours(under)) cuts[k].push(...made.filter((c) => !c.from.some((m) => goesOver.has(`${k}>${m}`))));
  }
  // Each line's drawn parts, joined into strokes where they meet; and near
  // gaps, what is left of its outline outside the bands, filled.
  const out: Point[][] = [];
  const fills: Path[] = [];
  let first = 0;
  lines.forEach((r) => {
    const n = r.points.length - 1;
    // Each piece's gaps, and its parts drawn: all of it, or its dashes, less the gaps.
    const gapsOf: Gap[][] = [];
    const baseOf: [number, number][][] = [];
    const partsOf: [number, number][][] = [];
    for (let s = 0; s < n; s++) {
      const seg = segs[first + s];
      const days = Math.max(1, Math.round((seg.b[0] - seg.a[0]) / stepW));
      const base: [number, number][] = r.dashed[s] ? dashParts(days) : [[0, 1]];
      const gaps = cuts[first + s].map((c) => gapIn(seg, c, width)).filter((g): g is Gap => g !== null);
      gapsOf.push(gaps);
      baseOf.push(base);
      partsOf.push(subtract(base, merged(gaps)));
    }
    // At each bend, the stroke carries on round it, mitred, unless a gap
    // stops it either side, or a cut reaches into its corner: then it stops
    // square either side, and what is left of the corner is filled.
    const broken: boolean[] = [];
    for (let s = 1; s < n; s++) {
      const [pa, pb] = [partsOf[s - 1], partsOf[s]];
      const meets = pa.length > 0 && pa[pa.length - 1][1] === 1 && pb.length > 0 && pb[0][0] === 0;
      const corner = mitre(r.points[s - 1], r.points[s], r.points[s + 1], width / 2);
      if (!corner) {
        broken[s] = !meets;
        continue;
      }
      const left = cutOut(corner, [...new Set([...cuts[first + s - 1], ...cuts[first + s]])]);
      const whole = area(corner) - left.reduce((sum, p) => sum + area(p), 0) < 1e-12;
      broken[s] = !meets || !whole;
      if (broken[s]) for (const p of left) fills.push(polygon(p));
    }
    let current: Point[] | null = null;
    for (let s = 0; s < n; s++) {
      const seg = segs[first + s];
      const [a, b] = [seg.a, seg.b];
      const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (broken[s]) current = null;
      for (const [t0, t1] of partsOf[s]) {
        if (!(current && t0 === 0)) {
          current = [at(t0)];
          out.push(current);
        }
        current.push(at(t1));
        if (t1 !== 1) current = null;
      }
      if (partsOf[s].length === 0 || partsOf[s][partsOf[s].length - 1][1] !== 1) current = null;
      // Around each run of gaps, the piece's outline less the bands, over
      // its dashes if it has them; reaching a little way back over the
      // stroke either side, so no seam shows where they meet.
      const overlap = width / 4 / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      for (const [c0, c1] of merged(gapsOf[s])) {
        for (const [d0, d1] of baseOf[s]) {
          const lo = Math.max(d0, c0 - overlap);
          const hi = Math.min(d1, c1 + overlap);
          if (hi <= lo) continue;
          for (const p of cutOut(strokeShape(seg, width, lo, hi), cuts[first + s])) fills.push(polygon(p));
        }
      }
    }
    first += n;
  });
  return { strokes: out.map(polyline), fills };
}

export function scene(g: Geometry, font: FontPair): Scene {
  const layers: Layer[] = [];
  layers.push({ fill: "#FFFFFF", paths: [rect(0, 0, g.width, g.height)] });

  // Optionally (spec.shadePlaces), alternate places shaded.
  layers.push({ fill: BAND, paths: g.placeBands.map((r) => rect(r.x0, r.y0, r.x1, r.y1)) });

  // Years without results, days none of the crews shown raced, and the
  // gutters between years, shaded very slightly darker, over the places.
  layers.push({ fill: SHADE, paths: g.gaps.map((r) => rect(r.x0, r.y0, r.x1, r.y1)) });

  // Optionally, gridlines (spec.verticalGridlines and horizontalGridlines):
  // the faintest and finest of the greys, beneath the rules.
  layers.push({
    stroke: GRIDLINE,
    width: Math.max(g.greyWidth * 0.3, MIN_RULE),
    paths: [
      ...g.verticalGridlines.map((x) => vertical(x, g.plotTop, g.plotBottom)),
      ...g.horizontalGridlines.map((r) => polyline([[r.x0, r.y], [r.x1, r.y]])),
    ],
  });

  // Division boundaries, and the change of year: darker than crews' lines, but thinner.
  layers.push({
    stroke: RULE,
    width: Math.max(g.greyWidth * 0.5, MIN_RULE),
    paths: [
      ...g.divisionLines.map((points) => polyline(points)),
      ...g.yearRules.map((x) => vertical(x, g.plotTop, g.plotBottom)),
    ],
  });

  const stepW = g.grid[1] - g.grid[0];

  // Ordinary crews: solid where they raced, dashed where they didn't, with
  // a gap where one goes under another.
  const ordinary = g.lines.filter((l) => !l.colours).flatMap((l) => l.runs);
  const grey = crossedGrey(ordinary, stepW, g.greyWidth, g.greyWidth * 0.9, g.gutters);
  // Mitred, as the highlighted lines are: a sharp corner at each day, and
  // where a line crosses a gutter.
  layers.push({ stroke: GREY, width: g.greyWidth, join: "miter", cap: "butt", paths: grey.strokes });
  layers.push({ fill: GREY, paths: grey.fills });
  // Optionally (spec.yearGaps), a dot where a crew's line begins or ends partway through the chart.
  layers.push({ fill: GREY, paths: g.terminals.map(([x, y]) => circle(x, y, g.greyWidth * 1.3)) });

  // Highlighted crews, on top: each day's pieces in rising order (see
  // rise()), so where two highlighted crews cross, the one climbing more
  // steeply is drawn over, as with the grey lines; in the gutters, where
  // neighbours moving together overlap, each line keeps the order it has
  // either side (see Piece). Stretches without racing are dashed, among
  // the level pieces.
  const all: Piece[] = [];
  for (const l of g.lines.filter((l) => l.colours)) {
    for (const chain of chains(l.runs)) {
      layers.push(...backing(chain, l.colours!, g.lineWidth, stepW, g.grid));
      all.push(...pieces(chain, l.colours!, g.lineWidth, stepW, g.grid, g.gutters));
    }
  }
  all.sort(drawingOrder);
  for (const p of all) layers.push(...p.layers);

  for (const l of [g.title, ...g.years, ...g.divisionLabels, ...g.crewLabels]) layers.push(text(font, l));

  return { width: g.width, height: g.height, paper: g.paper, title: g.title.text, description: g.description, layers };
}

export function draw(g: Geometry, font: FontPair): string {
  return toSvg(scene(g, font));
}
