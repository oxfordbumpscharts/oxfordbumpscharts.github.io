// Where grey lines cross, crossedGrey() cuts a gap in the line going under,
// leaving the paper beneath untouched. On plain paper, that should look
// exactly like the direct way of drawing it: paint the lines in turn, from
// the bottom up, each first as a white stroke as wide as the line and its
// clearance either side (cutting out whatever is beneath), then as itself.
// These tests rasterise both, without smoothing (a pixel is grey if its
// centre is inside a grey shape), and check they match pixel for pixel.

import { describe, expect, it } from "vitest";
import { crossedGrey } from "../src/draw.ts";
import type { Point, Run } from "../src/layout.ts";
import type { Path } from "../src/scene.ts";

const WIDTH = 0.5;
const CLEAR = 0.45;
/** The pixel size, in mm, and the window rasterised (around the origin, where every case crosses). */
const PIXEL = 0.02;
const WINDOW = 4;
/** Keeps pixel centres off the cases' round-number coordinates. */
const NUDGE = 0.001_373;

/**
 * Whether p is on a stroke along the points: square ends, and mitred joins
 * with SVG's (and the PDFs') mitre limit of 4, beyond which a join is bevelled.
 */
function onStroke(points: Point[], half: number, p: Point): boolean {
  const [x, y] = p;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = ((x - ax) * dx + (y - ay) * dy) / len2;
    if (t >= 0 && t <= 1 && Math.abs((x - ax) * dy - (y - ay) * dx) / Math.sqrt(len2) <= half) return true;
  }
  for (let i = 1; i < points.length - 1; i++) {
    const v = points[i];
    const unit = (a: Point, b: Point): Point => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const d1 = unit(points[i - 1], v);
    const d2 = unit(v, points[i + 1]);
    const turn = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(turn) < 1e-12) continue;
    // The outside of the bend: to the right of a left turn, and the left of a right turn.
    const side = turn > 0 ? -1 : 1;
    const o1: Point = [-d1[1] * side, d1[0] * side];
    const o2: Point = [-d2[1] * side, d2[0] * side];
    const c1: Point = [v[0] + o1[0] * half, v[1] + o1[1] * half];
    const c2: Point = [v[0] + o2[0] * half, v[1] + o2[1] * half];
    const bis = Math.hypot(o1[0] + o2[0], o1[1] + o2[1]); // 2 cos(half the turn)
    const join: Point[] = 2 / bis > 4
      ? [v, c1, c2]
      : [v, c1, [v[0] + ((o1[0] + o2[0]) / bis) * (2 * half / bis), v[1] + ((o1[1] + o2[1]) / bis) * (2 * half / bis)], c2];
    if (inPolygon(join, p)) return true;
  }
  return false;
}

/** Whether p is inside a polygon (even-odd). */
function inPolygon(points: Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const vertices = (path: Path): Point[] => path.filter((s) => s[0] === "M" || s[0] === "L").map((s) => [s[1], s[2]] as Point);

/** A day's width, in mm: a dashed piece 10 mm across is one day, with dashes of 1.25, 2.5 and 1.25 mm. */
const DAY = 10;

/**
 * The direct drawing of a crew's line, made of runs meeting end to end:
 * where it is drawn (all of a solid piece; a dashed piece's dashes, an
 * eighth, a quarter and an eighth of each day), joined into strokes,
 * mitred, wherever one drawn part meets the next, as one dashed stroke
 * along the line would be.
 */
function directStrokes(line: Run[]): Point[][] {
  const out: Point[][] = [];
  let current: Point[] | null = null;
  for (const r of line) {
    for (let s = 0; s < r.points.length - 1; s++) {
      const [a, b] = [r.points[s], r.points[s + 1]];
      const days = Math.max(1, Math.round((b[0] - a[0]) / DAY));
      const drawn: [number, number][] = [];
      if (r.dotted) {
        for (let d = 0; d < days; d++) for (const [p, q] of [[0, 1 / 8], [3 / 8, 5 / 8], [7 / 8, 1]]) drawn.push([(d + p) / days, (d + q) / days]);
      } else {
        drawn.push([0, 1]);
      }
      const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      for (const [t0, t1] of drawn) {
        // A part meeting the last (at a corner, or a dash meeting the next day's) carries it on.
        if (!(current && Math.abs(t0) < 1e-12)) {
          current = [at(t0)];
          out.push(current);
        }
        current.push(at(t1));
        if (Math.abs(t1 - 1) > 1e-12) current = null;
      }
    }
  }
  return out;
}

/**
 * Pixels where crossedGrey's drawing (with clearance `clear`) and the
 * direct drawing differ, of crews' lines listed from the bottom up, each
 * made of runs meeting end to end.
 */
function mismatches(lines: Run[][], clear = CLEAR): { count: number; grey: number; first: Point[] } {
  // Handed over top first: which goes over must come from the lines, not the order they come in.
  const { strokes: drawnStrokes, fills } = crossedGrey([...lines].reverse().flat(), DAY, WIDTH, clear);
  const strokes = drawnStrokes.map(vertices);
  const slivers = fills.map(vertices);
  const drawn = (p: Point) => strokes.some((s) => onStroke(s, WIDTH / 2, p)) || slivers.some((s) => inPolygon(s, p));
  // Each line's white stroke runs its whole length, dashed or not.
  const direct_ = lines.map((l) => ({
    whole: [l[0].points[0], ...l.flatMap((r) => r.points.slice(1))],
    strokes: directStrokes(l),
  }));
  const direct = (p: Point) => {
    let grey = false;
    for (const l of direct_) {
      if (onStroke(l.whole, WIDTH / 2 + CLEAR, p)) grey = false;
      if (l.strokes.some((s) => onStroke(s, WIDTH / 2, p))) grey = true;
    }
    return grey;
  };
  const n = Math.round((2 * WINDOW) / PIXEL);
  let count = 0;
  let grey = 0;
  const first: Point[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const p: Point = [-WINDOW + (i + 0.5) * PIXEL + NUDGE, -WINDOW + (j + 0.5) * PIXEL + NUDGE];
      const want = direct(p);
      if (want) grey++;
      if (drawn(p) !== want) {
        count++;
        if (first.length < 5) first.push(p);
      }
    }
  }
  return { count, grey, first };
}

/** A crew's line: solid throughout. */
const line = (...points: Point[]): Run[] => [{ points, dotted: false }];
/** Pieces of a crew's line, to join end to end: raced (solid), and not raced (dashed). */
const raced = (...points: Point[]): Run => ({ points, dotted: false });
const notRaced = (...points: Point[]): Run => ({ points, dotted: true });

// Each case lists its lines from the bottom up, as crossedGrey stacks them
// where they cross: the steeper climb (y decreasing) over the shallower, so
// a line going up is over one going up less, holding its place or going
// down, and the steepest going down is under the rest. Every crossing is
// near the origin, and every line runs well beyond the window.
const CASES: [string, Run[][]][] = [
  ["a line bending into a stretch without racing", [
    [raced([-20, -6], [-1, 0]), notRaced([-1, 0], [9, 0])],
  ]],
  ["a line bending out of a stretch without racing", [
    [notRaced([-11, 0], [-1, 0]), raced([-1, 0], [20, 6])],
  ]],
  ["a stretch without racing between two bends, crossed by a steep line", [
    [raced([-20, -4], [-3.5, 0]), notRaced([-3.5, 0], [6.5, 0]), raced([6.5, 0], [20, 4])],
    line([-2.5, 20], [5.5, -20]),
  ]],
  ["a stretch without racing over a line going down", [
    line([-20, -5], [20, 5]),
    [raced([-20, 0], [-5, 0]), notRaced([-5, 0], [5, 0]), raced([5, 0], [20, 0])],
  ]],
  ["a bump: one crew going up past one going down", [
    line([-20, -10], [20, 10]),
    line([-20, 10], [20, -10]),
  ]],
  ["a steep line across a level one", [
    line([-20, 0], [20, 0]),
    line([-3, 20], [3, -20]),
  ]],
  ["a shallow crossing", [
    line([-20, -5], [20, 5]),
    line([-20, 0], [20, 0]),
  ]],
  ["three lines through one point", [
    line([-10, -20], [10, 20]),
    line([-20, -8], [20, 8]),
    line([-6, 20], [6, -20]),
  ]],
  ["three lines crossing close together", [
    line([-10, -20], [10, 20]),
    line([-20, -7.7], [20, 8.3]),
    line([-5.6, 20], [6.4, -20]),
  ]],
  ["two lines going up and two going down, crossing close together", [
    line([-6, -20], [6.6, 20]),
    line([-20, -6], [20, 6.6]),
    line([-20, 7], [20, -5]),
    line([-5, 20], [5.6, -20]),
  ]],
  ["a line going up across one going up less, and one going down across one going down less", [
    line([-20, -12], [20, 12]),
    line([-20, -3], [20, 3]),
    line([-20, 2], [20, -2]),
    line([-20, 10], [20, -10]),
  ]],
  ["two lines across one, apart", [
    line([-20, 0], [20, 0]),
    line([-6, 20], [2, -20]),
    line([-1.5, 20], [6.5, -20]),
  ]],
  ["a line over one and under another, at different places", [
    line([-20, -6], [20, 6]),
    line([-20, 1], [20, 1]),
    line([-5, 20], [3, -20]),
  ]],
  ["a gap running on past a bend in the line going under", [
    line([-20, -6], [0.1, 0], [20, 4]),
    line([0, 20], [0, -20]),
  ]],
  ["a crossing just past a sharp bend in the line going under (its mitre near the gap)", [
    line([-20, 0], [-0.8, 0], [5, 12]),
    line([0, 20], [0, -20]),
  ]],
  ["a crossing just past a sharp bend, the other way", [
    line([-20, 0], [-0.8, 0], [5, -12]),
    line([0, 20], [0, -20]),
  ]],
  ["a crossing just past a bend, the line going over pointing back at the piece before the bend (as across a gutter)", [
    // Carried on backwards, the line going over would meet the steep piece
    // at (-1.5, 3); it starts well short of it.
    line([-20, 7], [-2, 7], [-1, -1], [20, -1]),
    line([-0.25, 1], [2.25, -3], [20, -3]),
  ]],
  ["the same, the line going over starting level, just short of the steep piece (its outline nicks it)", [
    line([-20, 7], [-2, 7], [-1, -1], [20, -1]),
    line([-1, 1.5], [-0.5, 1.5], [2.25, -3], [20, -3]),
  ]],
  ["a bend too sharp to mitre (bevelled), its point inside the gap", [
    line([-20, -2], [0.6, 0], [-20, 2]),
    line([0, 20], [0, -20]),
  ]],
  ["two neighbouring places under a steep line", [
    line([-20, 0], [20, 0]),
    line([-20, 1.2], [20, 1.2]),
    line([-4, 20], [4, -20]),
  ]],
  ["an overbump: one line going up across three", [
    line([-20, -6.5], [20, 3.5]),
    line([-20, -5], [20, 5]),
    line([-20, -3.5], [20, 6.5]),
    line([-5, 20], [5, -20]),
  ]],
  ["a bend well away from the crossing, in the line going over", [
    line([-20, 0], [20, 0]),
    line([-12, 20], [-3, 3], [3, -3], [12, -20]),
  ]],
];

describe("crossedGrey, on plain paper", () => {
  it.each(CASES)("draws %s exactly as cutting out with white strokes would", (_, runs) => {
    const { count, grey, first } = mismatches(runs);
    expect(grey * PIXEL * PIXEL).toBeGreaterThan(2); // the window does show the lines: over 2 mm² of grey
    expect({ count, first }).toEqual({ count: 0, first: [] });
  });

  it("notices a small difference (the comparison isn't blind)", () => {
    // A twentieth of a millimetre less clearance than the direct drawing's.
    const bump = CASES.find(([name]) => name.startsWith("a bump"))![1];
    expect(mismatches(bump, CLEAR - 0.05).count).toBeGreaterThan(100);
  });
});
