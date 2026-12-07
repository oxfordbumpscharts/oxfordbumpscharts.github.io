// What a chart shows and how it looks: the settings people choose, which
// they can download and upload as JSON. Colours resolve in layers (the
// club's colours from clubs.json, then any override for the club, then any
// for the crew), and a spec stores only the overrides, so a later fix to a
// club's colours still reaches old specs.

import type { Clubs, Colours, Event, Gender } from "./data.ts";

export type PaperSize = "A4" | "A3" | "A2" | "A1" | "A0";
export type FontName = "noto-sans" | "noto-serif";
export type TextAndLines = "smaller" | "standard" | "larger";

export interface Spec {
  version: 1;
  chart: {
    event: Event;
    gender: Gender;
    years: [number, number];
    /** "all", or the first and last divisions to show, from 1 (the head). */
    divisions: "all" | [number, number];
  };
  /** The clubs highlighted (by code, such as "lady"), each with its crews (1 is the first crew). */
  highlight: Record<string, number[]>;
  /** Colour overrides, by club ("lina") or crew ("lady 2"). */
  colours: Record<string, Partial<Colours>>;
  page: {
    /**
     * How big the chart prints: it is laid out on A3 (see LAYOUT_PAPER) and
     * scaled to the paper, so every size shows the same chart.
     */
    size: PaperSize;
    orientation: "portrait" | "landscape";
    /** null: generate it. */
    title: string | null;
    font: FontName;
    /** How big the text and lines are drawn, whatever the paper (see TEXT_AND_LINES). */
    textAndLines: TextAndLines;
    /** Vertical gridlines: a thin line at every x-position (each day's start and end). */
    verticalGridlines: boolean;
    /**
     * Horizontal gridlines: a hairline between each pair of places in each
     * year (not along them, where a crew holding its place would hide it).
     */
    horizontalGridlines: boolean;
    /** Every other place shaded, in each year. */
    placeShading: boolean;
    /**
     * A narrow shaded gutter at each change of year, which every crew's line
     * crosses to its new place, with a dot where a crew's line begins or
     * ends partway through the chart. On unless a settings file turns it off.
     */
    yearLinks: boolean;
  };
}

export const PAPER_SIZES: PaperSize[] = ["A4", "A3", "A2", "A1", "A0"];
export const FONT_NAMES: Record<FontName, string> = { "noto-sans": "Noto Sans", "noto-serif": "Noto Serif" };

/** Paper sizes in mm, portrait. */
export const PAPER: Record<PaperSize, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
};

/**
 * The paper every chart is laid out on, in the spec's orientation. A chart
 * is a poster: on other paper it is the same drawing, scaled, as every A
 * size has the same proportions.
 */
export const LAYOUT_PAPER: PaperSize = "A3";

/** How much the size of the text and lines is multiplied by. */
export const TEXT_AND_LINES: Record<TextAndLines, { label: string; factor: number }> = {
  smaller: { label: "Smaller", factor: 0.8 },
  standard: { label: "Standard", factor: 1 },
  larger: { label: "Larger", factor: 1.25 },
};

function oriented(size: PaperSize, spec: Spec): [number, number] {
  const [w, h] = PAPER[size];
  return spec.page.orientation === "portrait" ? [w, h] : [h, w];
}

/** The paper the chart prints on, in mm. */
export function pageSize(spec: Spec): [number, number] {
  return oriented(spec.page.size, spec);
}

/** The paper the chart is laid out on, in mm (A3, in the spec's orientation). */
export function layoutSize(spec: Spec): [number, number] {
  return oriented(LAYOUT_PAPER, spec);
}

/**
 * How much the drawing is enlarged to fill the paper. A sizes are rounded to
 * the mm, so their sides' ratios differ very slightly; the smaller is taken,
 * so the drawing fits, a fraction of a mm short of one pair of edges.
 */
export function paperScale(spec: Spec): number {
  const [w, h] = pageSize(spec);
  const [lw, lh] = layoutSize(spec);
  return Math.min(w / lw, h / lh);
}

/** The chart the app starts with: the last ten years of women's Eights, nothing highlighted. */
export function defaultSpec(lastYear: number): Spec {
  return {
    version: 1,
    chart: { event: "eights", gender: "women", years: [lastYear - 9, lastYear], divisions: "all" },
    highlight: {},
    colours: {},
    page: {
      size: "A3", orientation: "landscape", title: null, font: "noto-sans", textAndLines: "standard", verticalGridlines: false,
      horizontalGridlines: false, placeShading: false, yearLinks: true,
    },
  };
}

/** A neutral colour for clubs with none recorded. */
export const NO_COLOURS: Colours = { main: "#5A5A5A", accent: null, accent2: null };

/**
 * A highlighted crew's colours: the club's, then the club override, then the
 * crew override. A missing accent falls back to the main colour, and a
 * missing second accent to the first.
 */
export function crewColours(spec: Spec, clubs: Clubs, club: string, number: number): Colours {
  const base = clubs[club]?.colours ?? NO_COLOURS;
  const merged: Colours = { ...base, ...spec.colours[club], ...spec.colours[`${club} ${number}`] };
  const accent = merged.accent ?? merged.main;
  return { main: merged.main, accent, accent2: merged.accent2 ?? accent };
}

export function isHighlighted(spec: Spec, club: string, number: number): boolean {
  return spec.highlight[club]?.includes(number) ?? false;
}

export function defaultTitle(spec: Spec): string {
  const event = spec.chart.event === "eights" ? "Summer Eights" : "Torpids";
  const gender = spec.chart.gender === "men" ? "Men" : "Women";
  const [a, b] = spec.chart.years;
  return `${event}, ${gender}, ${a === b ? a : `${a} to ${b}`}`;
}

/** A spec file that can't be used, with a message saying why. */
export class SpecError extends Error {}

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * A spec read from JSON (an uploaded settings file), checked field by field.
 * Throws SpecError, with a message for the person who chose the file.
 */
export function parseSpec(text: string): Spec {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SpecError("This file isn't a settings file: it isn't JSON.");
  }
  const fail = (what: string): never => {
    throw new SpecError(`This settings file can't be used: ${what}.`);
  };
  const obj = (v: unknown, what: string): Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(what);
  const r = obj(raw, "it isn't a set of settings");
  if (r.version !== 1) fail(`it is version ${JSON.stringify(r.version)}, and this site reads version 1`);

  const chart = obj(r.chart, "it has no chart settings");
  const event = chart.event === "eights" || chart.event === "torpids" ? chart.event : fail("the event isn't eights or torpids");
  const gender = chart.gender === "men" || chart.gender === "women" ? chart.gender : fail("the gender isn't men or women");
  const pair = (v: unknown, what: string): [number, number] =>
    Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n)) && v[0] <= v[1]
      ? [v[0], v[1]]
      : fail(what);
  const years = pair(chart.years, "the years aren't a first and last year");
  const divisions = chart.divisions === "all" ? "all" : pair(chart.divisions, "the divisions aren't \"all\" or a first and last");

  const highlight: Record<string, number[]> = {};
  for (const [club, crews] of Object.entries(obj(r.highlight ?? {}, "the highlighted crews aren't a list by club"))) {
    if (!Array.isArray(crews) || !crews.every((n) => Number.isInteger(n) && n >= 1)) fail(`the crews for ${club} aren't crew numbers`);
    highlight[club] = [...new Set(crews as number[])].sort((a, b) => a - b);
  }

  const colours: Record<string, Partial<Colours>> = {};
  for (const [key, c] of Object.entries(obj(r.colours ?? {}, "the colours aren't a list by club or crew"))) {
    const entry = obj(c, `the colours for ${key} aren't a set of colours`);
    const out: Partial<Colours> = {};
    for (const part of ["main", "accent", "accent2"] as const) {
      const v = entry[part];
      if (v === undefined) continue;
      if (typeof v !== "string" || !HEX.test(v)) fail(`the ${part} colour for ${key} isn't a colour like #002147`);
      out[part] = (v as string).toUpperCase();
    }
    colours[key] = out;
  }

  const page = obj(r.page ?? {}, "the page settings aren't a set of settings");
  const size = page.size ?? "A3";
  if (!PAPER_SIZES.includes(size as PaperSize)) fail("the paper size isn't one of A4 to A0");
  const orientation = page.orientation ?? "landscape";
  if (orientation !== "portrait" && orientation !== "landscape") fail("the orientation isn't portrait or landscape");
  const title = page.title ?? null;
  if (title !== null && typeof title !== "string") fail("the title isn't text");
  const font = page.font ?? "noto-sans";
  if (!(font as string in FONT_NAMES)) fail("the font isn't one this site offers");
  const textAndLines = page.textAndLines ?? "standard";
  if (!Object.hasOwn(TEXT_AND_LINES, textAndLines as string)) fail("the size of text and lines isn't smaller, standard or larger");
  const verticalGridlines = page.verticalGridlines ?? false;
  if (typeof verticalGridlines !== "boolean") fail("vertical gridlines aren't on or off");
  const horizontalGridlines = page.horizontalGridlines ?? false;
  if (typeof horizontalGridlines !== "boolean") fail("horizontal gridlines aren't on or off");
  const placeShading = page.placeShading ?? false;
  if (typeof placeShading !== "boolean") fail("shading alternate places isn't on or off");
  const yearLinks = page.yearLinks ?? true;
  if (typeof yearLinks !== "boolean") fail("joining crews across the change of year isn't on or off");

  return {
    version: 1,
    chart: { event, gender, years, divisions },
    highlight,
    colours,
    page: {
      size: size as PaperSize, orientation: orientation as "portrait" | "landscape",
      title: title as string | null, font: font as FontName, textAndLines: textAndLines as TextAndLines, verticalGridlines: verticalGridlines as boolean,
      horizontalGridlines: horizontalGridlines as boolean, placeShading: placeShading as boolean, yearLinks: yearLinks as boolean,
    },
  };
}
