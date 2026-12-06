// draw(geometry, font): the SVG for a chart laid out by layout(), with its
// text converted to outlines, so it prints the same anywhere without fonts.

import { isPale } from "./colour.ts";
import type { Colours } from "./data.ts";
import { type Geometry, type Label, type Point, type Run, GREY, RULE } from "./layout.ts";
import { type FontPair, outline, sizeForCap } from "./text.ts";

const f = (n: number) => Number(n.toFixed(3)).toString();
const KEYLINE = "#333333";

function pathOf(points: Point[]): string {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${f(x)} ${f(y)}`).join("");
}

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

function text(font: FontPair, l: Label): string {
  const d = outline(font, l.text, l.x, l.y, { size: sizeForCap(font, l.cap), bold: l.bold }, l.anchor);
  return d ? `<path d="${d}" fill="${l.colour}"/>` : "";
}

function escape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
  svg: string;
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

/**
 * A highlighted line, as one piece per day. Each band is a filled shape
 * between its two offset edges, worked out over the whole chain, so solid
 * days and dashes share mitred corners exactly; a hairline in the band's own
 * colour hides the seams some renderers leave between touching shapes.
 */
export function pieces(chain: Chain, c: Colours, width: number, stepW: number, grid: number[]): Piece[] {
  const { points } = chain;
  const bs = bands(c, width);
  // An end that isn't on an x-position is where the line leaves the
  // divisions shown: cut it along that edge, not across the page.
  const onGrid = (x: number) => grid.some((g) => Math.abs(g - x) < 1e-6);
  const flat: [boolean, boolean] = [!onGrid(points[0][0]), !onGrid(points[points.length - 1][0])];
  const edges = new Map<number, Point[]>();
  const edge = (d: number) => {
    if (!edges.has(d)) edges.set(d, offset(points, d, flat));
    return edges.get(d)!;
  };
  const out: Piece[] = [];
  for (let s = 0; s < points.length - 1; s++) {
    const [A, B] = [points[s], points[s + 1]];
    const dy = B[1] - A[1];
    const len = Math.hypot(B[0] - A[0], dy) || 1;
    const n: Point = [-dy / len, (B[0] - A[0]) / len];
    // A band edge's point at fraction t along the segment: at either end,
    // the mitred corner shared with the next piece; elsewhere, square across.
    const at = (d: number, t: number): Point => {
      if (t === 0) return edge(d)[s];
      if (t === 1) return edge(d)[s + 1];
      return [A[0] + (B[0] - A[0]) * t + n[0] * d, A[1] + dy * t + n[1] * d];
    };
    const days = Math.max(1, Math.round((B[0] - A[0]) / stepW));
    const parts = chain.dashed[s] ? dashParts(days) : [[0, 1] as [number, number]];
    const shapes: string[] = [];
    for (const [a, b, colour] of bs) {
      for (const [t0, t1] of parts) {
        const [p0, p1, q1, q0] = [at(a, t0), at(a, t1), at(b, t1), at(b, t0)];
        const d = `M${f(p0[0])} ${f(p0[1])}L${f(p1[0])} ${f(p1[1])}L${f(q1[0])} ${f(q1[1])}L${f(q0[0])} ${f(q0[1])}Z`;
        shapes.push(`<path d="${d}" fill="${colour}" stroke="${colour}" stroke-width="0.02"/>`);
      }
    }
    out.push({ svg: shapes.join(""), order: dy < -1e-9 ? 2 : dy > 1e-9 ? 0 : 1 });
  }
  return out;
}

/** An ordinary crew's dashed run: the dashes as separate strokes. */
function greyDashes(points: Point[], stepW: number): string {
  const out: string[] = [];
  for (let s = 0; s < points.length - 1; s++) {
    const [a, b] = [points[s], points[s + 1]];
    const days = Math.max(1, Math.round((b[0] - a[0]) / stepW));
    for (const [t0, t1] of dashParts(days)) {
      const p: Point = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
      const q: Point = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
      out.push(`M${f(p[0])} ${f(p[1])}L${f(q[0])} ${f(q[1])}`);
    }
  }
  return `<path d="${out.join("")}" stroke-linecap="butt"/>`;
}

export function draw(g: Geometry, font: FontPair): string {
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${f(g.width)}mm" height="${f(g.height)}mm" ` +
      `viewBox="0 0 ${f(g.width)} ${f(g.height)}">`,
    `<title>${escape(g.title.text)}</title>`,
    `<desc>${escape(g.description)}</desc>`,
    `<rect width="${f(g.width)}" height="${f(g.height)}" fill="#FFFFFF"/>`,
  );

  // Years without results, and days none of the crews shown raced, shaded.
  for (const r of g.gaps) {
    out.push(`<rect x="${f(r.x0)}" y="${f(r.y0)}" width="${f(r.x1 - r.x0)}" height="${f(r.y1 - r.y0)}" fill="#F0F0F0"/>`);
  }

  // Division boundaries, and the change of year.
  out.push(`<g stroke="${RULE}" stroke-width="${f(g.greyWidth * 0.8)}">`);
  for (const r of g.divisionRules) out.push(`<path d="M${f(r.x0)} ${f(r.y)}H${f(r.x1)}"/>`);
  for (const x of g.yearRules) out.push(`<path d="M${f(x)} ${f(g.plotTop)}V${f(g.plotBottom)}"/>`);
  out.push("</g>");

  // Optionally (spec.page.dayLines), a thin line at every x-position.
  if (g.dayLines) {
    out.push(`<g stroke="#B0B0B0" stroke-width="${f(g.greyWidth * 0.4)}">`);
    for (const x of g.grid) out.push(`<path d="M${f(x)} ${f(g.plotTop)}V${f(g.plotBottom)}"/>`);
    out.push("</g>");
  }

  const stepW = g.grid[1] - g.grid[0];

  // Ordinary crews: solid where they raced, dashed where they didn't.
  out.push(`<g fill="none" stroke="${GREY}" stroke-width="${f(g.greyWidth)}" stroke-linejoin="round" stroke-linecap="round">`);
  for (const l of g.lines.filter((l) => !l.colours)) {
    for (const r of l.runs) out.push(r.dotted ? greyDashes(r.points, stepW) : `<path d="${pathOf(r.points)}"/>`);
  }
  out.push("</g>");

  // Highlighted crews, on top: each day's pieces with falling crews below
  // level ones and rising crews on top, so where two highlighted crews
  // cross, the one going up is drawn over. Stretches without racing are
  // dashed, among the level pieces.
  out.push(`<g fill="none" stroke-linejoin="miter" stroke-miterlimit="4" stroke-linecap="butt">`);
  const all: Piece[] = [];
  for (const l of g.lines.filter((l) => l.colours)) {
    for (const chain of chains(l.runs)) all.push(...pieces(chain, l.colours!, g.lineWidth, stepW, g.grid));
  }
  all.sort((a, b) => a.order - b.order);
  for (const p of all) out.push(p.svg);
  out.push("</g>");

  for (const l of [g.title, ...g.years, ...g.divisionLabels, ...g.crewLabels]) out.push(text(font, l));

  out.push("</svg>");
  return out.join("\n") + "\n";
}
