// layout(series, clubs, spec, font, allFonts): everything a chart draws, in
// mm on the paper it is laid out on: always A3, in the spec's orientation,
// scaled to the paper when it is written out (see scene.ts). So a chart is
// the same on any paper, only bigger or smaller; spec.textScale and
// spec.lineScale set how big its text and lines are.
//
// Across the page, each x-position is a moment when the order is known: the
// start of the first year, then after each day. One year's finish and the
// next year's start share an x-position, so a crew whose place changed
// between years shows a break there; or, with spec.yearGaps, they are
// a narrow shaded gutter apart, and every crew's line crosses it to its new
// place, so a line only ends where its crew does, marked with a dot. A year
// without results is as wide as a usual year, and crews hold their places across it, dotted, as on any day
// they didn't race; so decade charts of the same event line up.
//
// Space for text is measured in every font the app offers, taking the
// widest, so a chart's lines fall in the same places whichever font it uses.

import { type Clubs, type Colours, type RacedYear, type Series, type Year, places, raced } from "./data.ts";
import { linkYears } from "./links.ts";
import { EVENTS, type Spec, crewColours, defaultTitle, isHighlighted, layoutSize, pageSize } from "./spec.ts";
import { type FontPair, measure, sizeForCap } from "./text.ts";

export type Point = [number, number];

export interface Label {
  text: string;
  x: number;
  y: number; // baseline
  /** Capital height in mm; the font size follows from the font. */
  cap: number;
  bold: boolean;
  colour: string;
  anchor: "start" | "middle" | "end";
}

export interface Run {
  points: Point[];
  dotted: boolean;
}

export interface Line {
  /** null: an ordinary (grey) crew. */
  colours: Colours | null;
  runs: Run[];
}

export interface Rule {
  x0: number;
  x1: number;
  y: number;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Geometry {
  /** The paper it is laid out on (A3), in mm. */
  width: number;
  height: number;
  /** The paper it prints on, in mm. */
  paper: [number, number];
  title: Label;
  years: Label[];
  /** Shaded: years without results, and days on which none of the crews shown raced. */
  gaps: Rect[];
  /** The gutters between years, from left to right edge (with spec.yearGaps), where crews' lines move to their new places. */
  gutters: [number, number][];
  /**
   * The change of year, at each shared x-position (none where years have a
   * gutter between them), from the top of the plot down to y1: as far as
   * the places of the years either side.
   */
  yearRules: { x: number; y1: number }[];
  /** Every x-position: the start, then after each day (and each day of a year without results). */
  grid: number[];
  /** Vertical gridlines, at every x-position but a gutter's edges; empty unless asked for. */
  verticalGridlines: number[];
  /** Horizontal gridlines, between places in each year; empty unless asked for. */
  horizontalGridlines: Rule[];
  /** Alternate places shaded, in each year; empty unless asked for. */
  placeBands: Rect[];
  plotTop: number;
  plotBottom: number;
  /** Division boundaries, each carried on across the years, stepping where it moves. */
  divisionLines: Point[][];
  divisionLabels: Label[];
  crewLabels: Label[];
  lines: Line[];
  /** Where an ordinary crew's line begins or ends partway through the chart (with spec.yearGaps). */
  terminals: Point[];
  greyWidth: number;
  /** A highlighted line's total width; each colour takes a third. */
  lineWidth: number;
  description: string;
}

// Sizes in mm are on A3, and scale with the paper. Those marked T are
// multiplied by the size of text (spec.textScale), and those marked L by the
// width of lines (spec.lineScale).
const MARGIN = 0.04; // of the page's shorter side
const TITLE_CAP = 0.016; // T of the page's shorter side
const LABEL_CAP = 0.5; // T of the row height
const MAX_LABEL_CAP = 3.2; // T mm
const LINE = 0.6; // L a highlighted line's width, of the row height
const MAX_LINE = 3.6; // L mm
const GREY_LINE = 0.12; // L an ordinary crew's line's width, of the row height
const MAX_GREY_LINE = 0.6; // L mm
const MIN_GREY_LINE = 0.15; // mm, so it still prints on A3
// However big the text and lines, so neighbours don't overlap: names'
// capitals and highlighted lines at most this much of the row height.
const MOST_LABEL_CAP = 0.6;
const MOST_LINE = 0.8;
const GUTTER = 0.25; // the gutter at each change of year (spec.yearGaps), of a day
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export const GREY = "#BDBDBD";
export const GREY_TEXT = "#7A7A7A";
/**
 * The greys, in three steps of strength, each told apart by both lightness
 * and width: gridlines faintest and finest, crews' lines (GREY) the data,
 * and the division rules darkest but thin.
 */
export const RULE = "#707070";
export const GRIDLINE = "#E0E0E0";
/**
 * The shades behind everything: alternate places palest, and gutters, years
 * and days without racing very slightly darker, so they read as columns
 * straight through the shaded places.
 */
export const BAND = "#F5F5F5";
export const SHADE = "#F0F0F0";
export const INK = "#1A1A1A";

/** The places shown in a year, counted from the head. */
interface Shown {
  first: number;
  last: number;
  sizes: number[];
  firstDivision: number;
}

function shown(y: RacedYear, divisions: Spec["divisions"]): Shown {
  const sizes = y.divisions ?? [places(y)];
  if (divisions === "all" || !y.divisions) return { first: 1, last: places(y), sizes, firstDivision: 1 };
  const from = Math.max(1, divisions[0]);
  const to = Math.min(sizes.length, divisions[1]);
  const before = sizes.slice(0, from - 1).reduce((s, n) => s + n, 0);
  const inRange = sizes.slice(from - 1, to);
  return { first: before + 1, last: before + inRange.reduce((s, n) => s + n, 0), sizes: inRange, firstDivision: from };
}

/** The most common value (the first, if tied). */
function mode(values: number[]): number {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

/** The widest of a text in any of the fonts, with capitals `cap` mm tall. */
function widest(all: FontPair[], text: string, cap: number, bold: boolean): number {
  return Math.max(...all.map((f) => measure(f, text, { size: sizeForCap(f, cap), bold })));
}

/** The part of segment a-b between heights y0 and y1, or null. */
export function clipSegment(a: Point, b: Point, y0: number, y1: number): [Point, Point] | null {
  const at = (y: number): Point => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  let p = a;
  let q = b;
  for (const [lim, below] of [[y0, true], [y1, false]] as const) {
    const out = (pt: Point) => (below ? pt[1] < lim : pt[1] > lim);
    if (out(p) && out(q)) return null;
    if (out(p)) p = at(lim);
    else if (out(q)) q = at(lim);
  }
  return [p, q];
}

export function layout(series: Series, clubs: Clubs, spec: Spec, all: FontPair[]): Geometry {
  const [W, H] = layoutSize(spec);
  const [t, l] = [spec.textScale, spec.lineScale];
  const [from, to] = spec.years;
  const years: Year[] = series.years.filter((y) => y.year >= from && y.year <= to);
  const racedYears = years.filter(raced);
  if (racedYears.length === 0) throw new Error(`no results between ${from} and ${to}`);
  const view = racedYears.map((y) => shown(y, spec.divisions));
  const lastI = racedYears.length - 1;

  const m = MARGIN * Math.min(W, H);
  const titleCap = TITLE_CAP * t * Math.min(W, H);
  const title: Label = {
    text: spec.title ?? defaultTitle(spec), x: W / 2, y: m + titleCap,
    cap: titleCap, bold: true, colour: INK, anchor: "middle",
  };
  const yearCap = titleCap * 0.55;
  const plotTop = title.y + titleCap * 1.2 + yearCap * 2.2;
  const plotBottom = H - m;

  const rows = Math.max(...view.map((v) => v.last - v.first + 1));
  const rowH = (plotBottom - plotTop) / rows;
  const rowY = (i: number, p: number) => plotTop + (p - view[i].first + 0.5) * rowH;
  const inView = (i: number, p: number | null): p is number => p !== null && p >= view[i].first && p <= view[i].last;
  const bottomOf = (i: number) => plotTop + (view[i].last - view[i].first + 1) * rowH;

  // Names, sized to the rows; their space is the widest in any font.
  const labelCap = Math.min(LABEL_CAP * t * rowH, MAX_LABEL_CAP * t, MOST_LABEL_CAP * rowH);
  const hi = (c: { club: string; number: number }) => isHighlighted(spec, c.club, c.number);
  const startCrews = racedYears[0].crews.filter((c) => inView(0, c.positions[0]));
  const endCrews = racedYears[lastI].crews.filter((c) => inView(lastI, c.positions[c.positions.length - 1]));
  const column = (cs: RacedYear["crews"]) => Math.max(0, ...cs.map((c) => widest(all, c.name, labelCap, hi(c))));
  const numeralW = widest(all, "VIII", labelCap, true);
  const pad = labelCap * 0.8;
  const plotLeft = m + numeralW + pad + column(startCrews) + pad;
  const plotRight = W - m - pad - column(endCrews) - pad - numeralW;

  // Steps across the page: one per day, so every year with the usual number
  // of days is the same width, and so is a year without results; and a
  // gutter between years, if they are joined across it.
  const usual = mode(racedYears.map((y) => y.days));
  const steps = years.reduce((s, y) => s + (raced(y) ? y.days : usual), 0);
  const gutter = spec.yearGaps ? GUTTER : 0;
  const stepW = (plotRight - plotLeft) / (steps + (years.length - 1) * gutter);
  const gutterW = gutter * stepW;
  /** Every x-position on the chart, including those inside years without results. */
  const grid: number[] = [];
  const verticalGridlines: number[] = [];

  const xs: number[][] = [];
  /** For each raced year, where the gutter before it begins: where a crew's move into it is drawn from. */
  const linkFrom: number[] = [];
  const gaps: Rect[] = [];
  const gutters: [number, number][] = [];
  const yearLabels: Label[] = [];
  const yearRules: { x: number; y1: number }[] = [];
  let x = plotLeft;
  let ri = 0;
  /** The foot of a year's places shown; a year without results is shaded all the way down. */
  const footOf = (k: number) => (raced(years[k]) ? bottomOf(years.slice(0, k).filter(raced).length) : plotBottom);
  years.forEach((y, k) => {
    const before = x;
    // The gutter, or the rule, reaches as far down as the places of the
    // year either side.
    const foot = k > 0 ? Math.max(footOf(k - 1), footOf(k)) : plotBottom;
    if (k > 0 && gutterW > 0) {
      // The gutter, shaded in place of the rule: nobody races there.
      gaps.push({ x0: x, x1: x + gutterW, y0: plotTop, y1: foot });
      gutters.push([x, x + gutterW]);
      x += gutterW;
    } else if (k > 0) {
      yearRules.push({ x, y1: foot });
    }
    const head = { y: plotTop - yearCap * 0.9, cap: yearCap, anchor: "middle" as const };
    const n = raced(y) ? y.days : usual;
    const w = n * stepW;
    for (let d = 0; d <= n; d++) {
      const g = x + d * stepW;
      if (grid.length === 0 || g !== grid[grid.length - 1]) grid.push(g);
      // Vertical gridlines: at every x-position, but not along a gutter's
      // edges, where the shading already shows the change of year.
      const gutterEdge = gutterW > 0 && ((d === 0 && k > 0) || (d === n && k < years.length - 1));
      const last = verticalGridlines[verticalGridlines.length - 1];
      if (spec.verticalGridlines && !gutterEdge && g !== last) verticalGridlines.push(g);
    }
    if (raced(y)) {
      linkFrom[ri] = before;
      xs[ri++] = Array.from({ length: y.days + 1 }, (_, d) => x + d * stepW);
      yearLabels.push({ ...head, text: String(y.year), x: x + w / 2, bold: true, colour: INK });
    } else {
      gaps.push({ x0: x, x1: x + w, y0: plotTop, y1: plotBottom });
      yearLabels.push({ ...head, text: String(y.year), x: x + w / 2, bold: false, colour: GREY_TEXT });
    }
    x += w;
  });

  // A day on which none of the crews shown raced is shaded like a year
  // without results, as far down as that year's places.
  racedYears.forEach((y, i) => {
    for (let d = 1; d <= y.days; d++) {
      const shownCrews = y.crews.filter((c) => inView(i, c.positions[d - 1]) || inView(i, c.positions[d]));
      if (shownCrews.length && shownCrews.every((c) => c.flags?.[d - 1] === -1)) {
        gaps.push({ x0: xs[i][d - 1], x1: xs[i][d], y0: plotTop, y1: bottomOf(i) });
      }
    }
  });

  // Division boundaries; at the chart's ends they run out to the numerals.
  // Each boundary (the foot of a division) carries on from year to year,
  // across the gutter (or the change of year) and any years without
  // results; where it moves, because a division's size changed, it steps
  // halfway across the gutter before the new year.
  const divisionLines: Point[][] = [];
  const divisionLabels: Label[] = [];
  let open = new Map<number, Point[]>();
  racedYears.forEach((y, i) => {
    const v = view[i];
    const next = new Map<number, Point[]>();
    let edge = 0;
    v.sizes.forEach((size, k) => {
      const top = edge;
      edge += size;
      const x0 = i === 0 ? m : xs[i][0];
      const x1 = i === lastI ? W - m : xs[i][xs[i].length - 1];
      if (k < v.sizes.length - 1) {
        const division = v.firstDivision + k;
        const yy = plotTop + edge * rowH;
        const line = open.get(division);
        if (line) {
          const mid = linkFrom[i] + gutterW / 2;
          const prevY = line[line.length - 1][1];
          if (prevY !== yy) line.push([mid, prevY], [mid, yy]);
          line.push([x1, yy]);
          next.set(division, line);
        } else {
          const fresh: Point[] = [[x0, yy], [x1, yy]];
          divisionLines.push(fresh);
          next.set(division, fresh);
        }
      }
      if (y.divisions) {
        const label = {
          text: NUMERALS[v.firstDivision - 1 + k] ?? String(v.firstDivision + k),
          y: plotTop + ((top + edge) / 2) * rowH + labelCap / 2, cap: labelCap, bold: true, colour: GREY_TEXT,
        };
        if (i === 0) divisionLabels.push({ ...label, x: m, anchor: "start" });
        if (i === lastI) divisionLabels.push({ ...label, x: W - m, anchor: "end" });
      }
    });
    open = next;
  });

  // Optionally, in each year: a hairline between each pair of places, except
  // where a division rule already is (spec.horizontalGridlines); and
  // every other place shaded, counted from the head, so the shading lines
  // up from year to year (spec.shadePlaces).
  const horizontalGridlines: Rule[] = [];
  const placeBands: Rect[] = [];
  racedYears.forEach((_, i) => {
    const x0 = xs[i][0];
    const x1 = xs[i][xs[i].length - 1];
    // This year's division boundaries, as places from the top of those shown.
    const ruled = new Set(view[i].sizes.map((_, k) => view[i].sizes.slice(0, k + 1).reduce((s, n) => s + n, 0)));
    for (let p = view[i].first; p <= view[i].last; p++) {
      const top = plotTop + (p - view[i].first) * rowH;
      if (spec.horizontalGridlines && p > view[i].first && !ruled.has(p - view[i].first)) {
        horizontalGridlines.push({ x0, x1, y: top });
      }
      if (spec.shadePlaces && p % 2 === 0) placeBands.push({ x0, x1, y0: top, y1: top + rowH });
    }
  });

  // Lines. Each crew is followed from year to year (see links.ts); its line
  // carries straight on where it starts a year in the place it finished the
  // last, and otherwise breaks. Within a year it's solid on days the crew
  // raced and dotted on days it didn't, and is cut where it leaves the
  // divisions shown.
  const next = racedYears.slice(0, -1).map((y, i) => linkYears(y, racedYears[i + 1]));
  const continued = new Set<string>();
  next.forEach((l, i) => l.forEach((j) => j >= 0 && continued.add(`${i + 1}:${j}`)));

  const lines: Line[] = [];
  const terminals: Point[] = [];
  racedYears.forEach((_, i0) => {
    racedYears[i0].crews.forEach((_, j0) => {
      if (continued.has(`${i0}:${j0}`)) return;
      // A crew new partway through the chart: a dot where its line begins.
      const first = racedYears[i0].crews[j0];
      if (gutterW > 0 && i0 > 0 && !hi(first) && inView(i0, first.positions[0])) {
        terminals.push([xs[i0][0], rowY(i0, first.positions[0])]);
      }
      let line: Line | null = null;
      let run: Run | null = null;
      const extend = (a: Point, b: Point, dotted: boolean) => {
        const last = run?.points[run.points.length - 1];
        if (!run || run.dotted !== dotted || !last || last[0] !== a[0] || last[1] !== a[1]) {
          run = { points: [a], dotted };
          line!.runs.push(run);
        }
        run.points.push(b);
      };
      let i = i0;
      let j = j0;
      while (true) {
        const c = racedYears[i].crews[j];
        const colours = hi(c) ? crewColours(spec, clubs, c.club, c.number) : null;
        if (!line || JSON.stringify(line.colours) !== JSON.stringify(colours)) {
          line = { colours, runs: [] };
          lines.push(line);
          run = null;
        }
        // Years without results before the first raced year: the crews hold
        // their places from the names on the left.
        const s = c.positions[0];
        if (i === 0 && xs[0][0] > plotLeft && inView(0, s)) extend([plotLeft, rowY(0, s)], [xs[0][0], rowY(0, s)], true);
        for (let d = 1; d <= racedYears[i].days; d++) {
          const pa = c.positions[d - 1];
          const pb = c.positions[d];
          if (pa === null || pb === null) {
            run = null;
            continue;
          }
          const seg = clipSegment([xs[i][d - 1], rowY(i, pa)], [xs[i][d], rowY(i, pb)], plotTop, bottomOf(i));
          if (!seg) {
            run = null;
            continue;
          }
          extend(seg[0], seg[1], c.flags?.[d - 1] === -1);
        }
        const k = i < lastI ? next[i][j] : -1;
        if (k < 0) {
          // Years without results after the last raced year: on to the names on the right.
          const e = c.positions[c.positions.length - 1];
          const xEnd = xs[i][xs[i].length - 1];
          if (i === lastI && xEnd < plotRight && inView(i, e)) extend([xEnd, rowY(i, e)], [plotRight, rowY(i, e)], true);
          // A crew gone before the chart ends: a dot where its line ends.
          if (gutterW > 0 && i < lastI && !hi(c) && inView(i, e)) terminals.push([xEnd, rowY(i, e)]);
          break;
        }
        const n = racedYears[i + 1].crews[k];
        const p0 = c.positions[c.positions.length - 1];
        const p1 = n.positions[0];
        const xEnd = xs[i][xs[i].length - 1];
        const xNext = xs[i + 1][0];
        // Where the change of place between the years is drawn from: the
        // year's end, or the start of the gutter before the next year.
        const xLink = gutterW > 0 ? linkFrom[i + 1] : xNext;
        // Across years without results, the crew holds its place: dotted, as
        // on any day it didn't race.
        if (xLink > xEnd && p0 !== null && inView(i, p0)) {
          extend([xEnd, rowY(i, p0)], [xLink, rowY(i, p0)], true);
        } else if (xLink > xEnd) {
          run = null;
        }
        if (gutterW > 0 && p0 !== null && p1 !== null) {
          // Across the gutter: straight on, or to its new place.
          const y0 = rowY(i, p0);
          const y1 = rowY(i + 1, p1);
          const seg = clipSegment([xLink, y0], [xNext, y1], plotTop, Math.max(bottomOf(i), bottomOf(i + 1)));
          if (seg) extend(seg[0], seg[1], false);
          else run = null;
        } else {
          // Where its place changed between years, the line simply breaks.
          const straight = p0 !== null && p1 !== null && rowY(i, p0) === rowY(i + 1, p1);
          if (!straight) run = null;
        }
        i += 1;
        j = k;
      }
    });
  });

  // Names at both ends: the first year's start order and the last year's finish.
  const crewLabels: Label[] = [];
  const name = (c: RacedYear["crews"][number], i: number, p: number, side: "left" | "right") => {
    const h = hi(c);
    crewLabels.push({
      text: c.name, cap: labelCap, bold: h, colour: h ? INK : GREY_TEXT,
      x: side === "left" ? plotLeft - pad : plotRight + pad, y: rowY(i, p) + labelCap / 2,
      anchor: side === "left" ? "end" : "start",
    });
  };
  for (const c of startCrews) name(c, 0, c.positions[0] as number, "left");
  for (const c of endCrews) name(c, lastI, c.positions[c.positions.length - 1] as number, "right");

  const highlighted = new Set<string>();
  for (const y of racedYears) for (const c of y.crews) if (hi(c)) highlighted.add(c.name);
  const { event, gender } = EVENTS[spec.event];
  const description =
    `Bumps chart of ${event === "eights" ? "Summer Eights" : "Torpids"}, ${gender}, ${from} to ${to}: each crew's position after each day.` +
    (highlighted.size ? ` Highlighted: ${[...highlighted].join(", ")}.` : "");

  return {
    width: W, height: H, paper: pageSize(spec), title, years: yearLabels, gaps, gutters, yearRules, grid, verticalGridlines, placeBands,
    plotTop, plotBottom,
    horizontalGridlines, divisionLines, divisionLabels, crewLabels, lines, terminals,
    greyWidth: Math.max(Math.min(GREY_LINE * l * rowH, MAX_GREY_LINE * l), MIN_GREY_LINE),
    lineWidth: Math.min(LINE * l * rowH, MAX_LINE * l, MOST_LINE * rowH), description,
  };
}
