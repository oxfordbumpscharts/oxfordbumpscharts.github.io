// What a chart shows and how it looks: the settings people choose, which
// they can download and upload as a file, and share as a link.
//
// The settings are one flat object, the same in a file and a link. Every
// highlighted club's colours are written in full, so a chart doesn't change
// when a club's colours change in clubs.json. A file writes every setting; a
// link leaves out those at their defaults. A setting left out means its
// default in the settings' own version, so from launch, changing a default,
// a key or an allowed value means a new version, and an upgrade step that
// carries older settings forward.
//
// readSpec() is the only way in: from a file, a link, or the chart maker's
// own controls, settings are checked and put in one form, so a chart has
// exactly one set of settings, and the app never holds settings it can't use.

import type { Clubs, Colours, Event, Gender } from "./data.ts";
import { type Value, decodeObject, encodeObject } from "./rison.ts";

export type PaperSize = "A4" | "A3" | "A2" | "A1" | "A0";
export type FontName = "noto-sans" | "noto-serif";
export type ChartEvent = "eights-women" | "eights-men" | "torpids-women" | "torpids-men";
export type Orientation = "portrait" | "landscape";

/** A club's or crew's colours: six hex digits, upper case, without "#". */
export interface SpecColours {
  middle: string;
  /** Left out: the same as the middle. */
  edge1?: string;
  /** Left out: the same as edge 1. */
  edge2?: string;
}

export interface Spec {
  event: ChartEvent;
  /** The first and last years. */
  years: [number, number];
  /** "all", or the first and last divisions to show, from 1 (the head). */
  divisions: "all" | [number, number];
  /** The clubs highlighted (by code, such as "lady"), each with its crews (1 is the first crew). */
  highlight: Record<string, number[]>;
  /** By club ("lina") or crew ("lady2"): every highlighted club has its colours here. */
  colours: Record<string, SpecColours>;
  /** How big the chart prints: it is laid out on A3 (see LAYOUT_PAPER) and scaled to the paper. */
  paper: PaperSize;
  orientation: Orientation;
  /** null: generated from the other settings. */
  title: string | null;
  font: FontName;
  /** The size of all text, relative to normal (1). */
  textScale: number;
  /** The width of all lines, relative to normal (1). */
  lineScale: number;
  /** A thin line at every x-position (each day's start and end). */
  verticalGridlines: boolean;
  /** A hairline between each pair of places in each year. */
  horizontalGridlines: boolean;
  /** Every other place shaded, in each year. */
  shadePlaces: boolean;
  /**
   * A narrow shaded gutter at each change of year, which every crew's line
   * crosses to its new place, with a dot where a crew's line begins or ends
   * partway through the chart.
   */
  yearGaps: boolean;
  version: 1;
}

/** The settings' version: see the note at the top. */
export const VERSION = 1;

/** Every setting, in the order they are written. */
export const KEYS = [
  "event", "years", "divisions", "highlight", "colours", "paper", "orientation", "title", "font",
  "textScale", "lineScale", "verticalGridlines", "horizontalGridlines", "shadePlaces", "yearGaps", "version",
] as const satisfies readonly (keyof Spec)[];

export const EVENTS: Record<ChartEvent, { event: Event; gender: Gender }> = {
  "eights-women": { event: "eights", gender: "women" },
  "eights-men": { event: "eights", gender: "men" },
  "torpids-women": { event: "torpids", gender: "women" },
  "torpids-men": { event: "torpids", gender: "men" },
};
export const PAPER_SIZES: PaperSize[] = ["A4", "A3", "A2", "A1", "A0"];
export const ORIENTATIONS: Orientation[] = ["landscape", "portrait"];
export const FONT_NAMES: Record<FontName, string> = { "noto-sans": "Noto Sans", "noto-serif": "Noto Serif" };
/** The range of the two scales, and their step. */
export const SCALE = { min: 0.5, max: 2, step: 0.05 };

/** The defaults: what a setting left out means. Event, years and version have none, and are always written. */
export const DEFAULTS = {
  divisions: "all",
  highlight: {},
  colours: {},
  paper: "A3",
  orientation: "landscape",
  title: null,
  font: "noto-sans",
  textScale: 1,
  lineScale: 1,
  verticalGridlines: false,
  horizontalGridlines: false,
  shadePlaces: false,
  yearGaps: true,
} as const satisfies Partial<Spec>;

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

function oriented(size: PaperSize, spec: Spec): [number, number] {
  const [w, h] = PAPER[size];
  return spec.orientation === "portrait" ? [w, h] : [h, w];
}

/** The paper the chart prints on, in mm. */
export function pageSize(spec: Spec): [number, number] {
  return oriented(spec.paper, spec);
}

/** The paper the chart is laid out on, in mm (A3, in the spec's orientation). */
export function layoutSize(spec: Spec): [number, number] {
  return oriented(LAYOUT_PAPER, spec);
}

/** The chart the app starts with: the last ten years of women's Eights, nothing highlighted. */
export function defaultSpec(lastYear: number): Spec {
  return { event: "eights-women", years: [lastYear - 9, lastYear], ...structuredClone(DEFAULTS), version: VERSION } as Spec;
}

/** A neutral colour for clubs with none recorded. */
export const NO_COLOURS: SpecColours = { middle: "5A5A5A", edge1: "5A5A5A", edge2: "5A5A5A" };

/** A club's colours now, from clubs.json, as settings write them: all three parts. */
export function clubColours(clubs: Clubs, club: string): SpecColours {
  const c = clubs[club]?.colours;
  if (!c) return { ...NO_COLOURS };
  const bare = (hex: string) => hex.replace(/^#/, "").toUpperCase();
  const edge1 = c.edge1 ?? c.middle;
  return { middle: bare(c.middle), edge1: bare(edge1), edge2: bare(c.edge2 ?? edge1) };
}

/** Colours with both edges filled in from the fallbacks. */
export function fullColours(c: SpecColours): Required<SpecColours> {
  const edge1 = c.edge1 ?? c.middle;
  return { middle: c.middle, edge1, edge2: c.edge2 ?? edge1 };
}

/** Whether two sets of colours look the same. */
export function sameColours(a: SpecColours, b: SpecColours): boolean {
  const [x, y] = [fullColours(a), fullColours(b)];
  return x.middle === y.middle && x.edge1 === y.edge1 && x.edge2 === y.edge2;
}

/**
 * A highlighted crew's colours, for drawing ("#RRGGBB"): its own, else its
 * club's, else (for settings not read by readSpec, as in tests) the club's
 * colours in clubs.json.
 */
export function crewColours(spec: Spec, clubs: Clubs, club: string, number: number): Colours {
  const c = fullColours(spec.colours[`${club}${number}`] ?? spec.colours[club] ?? clubColours(clubs, club));
  return { middle: `#${c.middle}`, edge1: `#${c.edge1}`, edge2: `#${c.edge2}` };
}

export function isHighlighted(spec: Spec, club: string, number: number): boolean {
  return spec.highlight[club]?.includes(number) ?? false;
}

export function defaultTitle(spec: Spec): string {
  const { event, gender } = EVENTS[spec.event];
  const [a, b] = spec.years;
  return `${event === "eights" ? "Summer Eights" : "Torpids"}, ${gender === "men" ? "Men" : "Women"}, ${a === b ? a : `${a} to ${b}`}`;
}

/** Settings that can't be used, with a message saying why. */
export class SpecError extends Error {
  /** Why, on its own ("the font isn't noto-sans or noto-serif"), to say where the settings came from. */
  readonly reason: string;

  constructor(reason: string, message = `These settings can't be used: ${reason}.`) {
    super(message);
    this.reason = reason;
  }
}

/** Steps that carry settings of one version to the next, by the version they start from. */
export type Upgrades = Record<number, (settings: Record<string, unknown>) => Record<string, unknown>>;

/** None yet: version 1 is the first. */
export const UPGRADES: Upgrades = {};

const HEX = /^[0-9A-Fa-f]{6}$/;

/**
 * Settings of any version, checked and put in their one form: upgraded to
 * the current version, defaults filled in, lists sorted, colours filled in
 * for every highlighted club and dropped for any other. Throws SpecError,
 * with a message for the person whose settings they are.
 */
export function readSpec(raw: unknown, clubs: Clubs, upgrades: Upgrades = UPGRADES): Spec {
  const fail = (what: string): never => {
    throw new SpecError(what);
  };
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const obj = (v: unknown, what: string) => (isObj(v) ? v : fail(what));
  let r = obj(raw, "they aren't a set of settings");
  if ("chart" in r || "page" in r) fail("they were made by a test version of this site, before its settings were settled");

  // Upgrade, one version at a time.
  let version = r.version;
  if (version === undefined) fail("they have no version");
  if (!Number.isInteger(version)) fail(`their version, ${JSON.stringify(version)}, isn't a version number`);
  if ((version as number) > VERSION) fail(`they were made by a newer version of this site (version ${version}; this site reads up to ${VERSION})`);
  while ((version as number) < VERSION) {
    const step = upgrades[version as number];
    if (!step) fail(`version ${version} isn't one this site has ever made`);
    r = step(r);
    version = r.version;
  }

  const unknown = Object.keys(r).filter((k) => !(KEYS as readonly string[]).includes(k));
  if (unknown.length) fail(`${unknown.length === 1 ? "this setting isn't" : "these settings aren't"} one this site knows: ${unknown.join(", ")}`);

  const given = <K extends keyof typeof DEFAULTS>(k: K): unknown => (k in r ? r[k] : DEFAULTS[k]);
  const oneOf = <T extends string>(v: unknown, allowed: readonly T[], what: string): T =>
    allowed.includes(v as T) ? (v as T) : fail(`${what} isn't ${allowed.slice(0, -1).join(", ")} or ${allowed[allowed.length - 1]}`);
  const pair = (v: unknown, what: string, min: number): [number, number] =>
    Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= min) && v[0] <= v[1]
      ? [v[0], v[1]]
      : fail(what);
  const bool = (k: "verticalGridlines" | "horizontalGridlines" | "shadePlaces" | "yearGaps", what: string): boolean => {
    const v = given(k);
    return typeof v === "boolean" ? v : fail(`${what} isn't true or false`);
  };
  const scale = (k: "textScale" | "lineScale", what: string): number => {
    const v = given(k);
    if (typeof v !== "number" || !Number.isFinite(v)) fail(`${what} isn't a number`);
    // Snap to a step, allowing for arithmetic such as 1.1 + 0.05 = 1.1500000000000001.
    const steps = (v as number) / SCALE.step;
    if (Math.abs(steps - Math.round(steps)) > 1e-6) fail(`${what}, ${v}, isn't a multiple of ${SCALE.step}`);
    const snapped = Math.round(steps) / Math.round(1 / SCALE.step);
    if (snapped < SCALE.min || snapped > SCALE.max) fail(`${what}, ${v}, isn't between ${SCALE.min} and ${SCALE.max}`);
    return snapped;
  };
  const knownClub = (code: string) => (code in clubs ? code : fail(`there is no club with the code "${code}"`));

  const event = oneOf(r.event, Object.keys(EVENTS) as ChartEvent[], "the event");
  const years = pair(r.years, "the years aren't a first and last year", -Infinity);
  const d = given("divisions");
  const divisions = d === "all" ? "all" : pair(d, "the divisions aren't \"all\" or a first and last division", 1);

  // Highlighted crews, sorted, without repeats; a club with none is dropped.
  const highlight: Record<string, number[]> = {};
  for (const [club, crews] of Object.entries(obj(given("highlight"), "the highlighted crews aren't a list by club")).sort(([a], [b]) => (a < b ? -1 : 1))) {
    knownClub(club);
    if (!Array.isArray(crews) || !crews.every((n) => Number.isInteger(n) && n >= 1)) fail(`the crews for ${club} aren't crew numbers`);
    const sorted = [...new Set(crews as number[])].sort((a, b) => a - b);
    if (sorted.length) highlight[club] = sorted;
  }

  // Colours: checked, then kept only for what is highlighted; every
  // highlighted club without its colours gets its colours from clubs.json.
  const read: Record<string, SpecColours> = {};
  for (const [key, c] of Object.entries(obj(given("colours"), "the colours aren't a list by club or crew"))) {
    const entry = obj(c, `the colours for ${key} aren't a set of colours`);
    const extra = Object.keys(entry).filter((k) => !["middle", "edge1", "edge2"].includes(k));
    if (extra.length) fail(`the colours for ${key} have parts this site doesn't know: ${extra.join(", ")} (it knows middle, edge1 and edge2)`);
    const part = (p: "middle" | "edge1" | "edge2"): string | undefined => {
      const v = entry[p];
      if (v === undefined) return undefined;
      if (typeof v === "number") fail(`the ${p} colour for ${key} is a number: a colour starting with a digit needs quotes in a link, as '002147'`);
      if (typeof v !== "string" || !HEX.test(v)) fail(`the ${p} colour for ${key} isn't six hex digits, like F2BF05`);
      return (v as string).toUpperCase();
    };
    const middle = part("middle") ?? fail(`the colours for ${key} have no middle colour`);
    read[key] = fullColours({ middle, edge1: part("edge1"), edge2: part("edge2") });
  }
  const colours: Record<string, SpecColours> = {};
  for (const club of Object.keys(highlight)) {
    colours[club] = read[club] ?? clubColours(clubs, club);
    for (const n of highlight[club]) if (read[`${club}${n}`]) colours[`${club}${n}`] = read[`${club}${n}`];
  }

  const paper = oneOf(given("paper"), PAPER_SIZES, "the paper size");
  const orientation = oneOf(given("orientation"), ORIENTATIONS, "the orientation");
  const t = given("title");
  if (t !== null && typeof t !== "string") fail("the title isn't text");
  const trimmed = typeof t === "string" ? t.trim() : null;
  if (trimmed && /[#%]/.test(trimmed)) fail("the title can't contain # or %");
  const title = trimmed ? trimmed : null;
  const font = oneOf(given("font"), Object.keys(FONT_NAMES) as FontName[], "the font");

  return {
    event, years, divisions, highlight, colours: sortedKeys(colours), paper, orientation, title, font,
    textScale: scale("textScale", "the size of text"),
    lineScale: scale("lineScale", "the width of lines"),
    verticalGridlines: bool("verticalGridlines", "vertical gridlines"),
    horizontalGridlines: bool("horizontalGridlines", "horizontal gridlines"),
    shadePlaces: bool("shadePlaces", "shading alternate places"),
    yearGaps: bool("yearGaps", "gaps between years"),
    version: VERSION,
  };
}

function sortedKeys<T>(o: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** A settings file's text, read: JSON, then readSpec(). */
export function parseSpec(text: string, clubs: Clubs): Spec {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SpecError("it isn't JSON", "This file isn't a settings file: it isn't JSON.");
  }
  return readSpec(raw, clubs);
}

/**
 * Settings as written, keys in their order: in a file, every setting and all
 * three parts of each colour; in a link, settings at their defaults left out,
 * and each colour's edges left out where they match what they'd fall back to.
 */
export function writeSpec(spec: Spec, form: "file" | "link"): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of KEYS) {
    let v: unknown = spec[k];
    if (k === "colours") {
      v = Object.fromEntries(Object.entries(spec.colours).map(([key, c]) => {
        const full = fullColours(c);
        if (form === "file") return [key, full];
        const short: SpecColours = { middle: full.middle };
        if (full.edge1 !== full.middle) short.edge1 = full.edge1;
        if (full.edge2 !== full.edge1) short.edge2 = full.edge2;
        return [key, short];
      }));
    }
    if (form === "link" && k in DEFAULTS && JSON.stringify(v) === JSON.stringify(DEFAULTS[k as keyof typeof DEFAULTS])) continue;
    out[k] = v;
  }
  return out;
}

/** A settings file's text. */
export function specFile(spec: Spec): string {
  return JSON.stringify(writeSpec(spec, "file"), null, 2) + "\n";
}

// --- Links ---------------------------------------------------------------
//
// A link is the settings in O-Rison after the "#" of the chart page's
// address, which browsers never send anywhere. Only what an address can't
// hold is percent-encoded (spaces, quotes and the like, and letters beyond
// ASCII, all only possible in a title), so the rest stays readable. The
// settings never contain "#" or "%", so a "%" in a link is always an escape,
// and a link escaped again by another app still reads.

/** Characters a fragment holds as they are (RFC 3986's pchar, "/" and "?"). */
const IN_FRAGMENT = /^[A-Za-z0-9\-._~!$&'()*+,;=:@/?]$/;

/** The settings as a link's fragment, without its "#". */
export function specLink(spec: Spec): string {
  const text = encodeObject(writeSpec(spec, "link") as { [key: string]: Value });
  let out = "";
  for (const ch of text) out += IN_FRAGMENT.test(ch) ? ch : encodeURIComponent(ch);
  return out;
}

/** A link's settings, from text that looks like them, though they may not read. */
const LOOKS_LIKE_SETTINGS = /(^|,)(event|version):/;

/**
 * The settings in an address's fragment ("#..." or without the "#"); or null
 * if it isn't settings (it is empty, or an ordinary anchor such as
 * "make-a-chart"). Throws SpecError if it is settings that can't be used,
 * such as a link cut short, or one from a newer version of the site.
 */
export function readLink(fragment: string, clubs: Clubs): Spec | null {
  let text = fragment.replace(/^#/, "");
  // Undo escaping, however many times an app has done it.
  while (/%[0-9A-Fa-f]{2}/.test(text)) {
    try {
      text = decodeURIComponent(text);
    } catch {
      break;
    }
  }
  if (text === "") return null;
  let raw: { [key: string]: Value };
  try {
    raw = decodeObject(text);
  } catch (e) {
    if (!LOOKS_LIKE_SETTINGS.test(text)) return null;
    const why = e instanceof Error ? e.message : String(e);
    // Quotes left off by hand say how to fix them; anything else is a link damaged on its way.
    throw new SpecError(/needs quotes/.test(why) ? why : `it can't be read (${why}): it may have been cut short or changed`);
  }
  if (!("version" in raw)) return null;
  return readSpec(raw, clubs);
}
