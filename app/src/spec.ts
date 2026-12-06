// What a chart shows and how it looks: the settings people choose, which
// they can download and upload as JSON. Only differences from the defaults
// are stored; colours resolve in layers (club colours from clubs.json, then
// overrides per club, then per crew), so a later fix to clubs.json still
// reaches old specs.

import type { Clubs, Colours, Event, Gender } from "./data.ts";

export type PaperSize = "A4" | "A3" | "A2" | "A1" | "A0";
export type FontName = "noto-sans" | "noto-serif";

export interface Spec {
  version: 1;
  chart: {
    event: Event;
    gender: Gender;
    years: [number, number];
    /** "all", or the first and last divisions to show, from 1 (the head). */
    divisions: "all" | [number, number];
  };
  highlight: {
    /** Club codes, such as "lady". */
    clubs: string[];
    /** Crews, as "<club> <number>", such as "lady 2". */
    crews: string[];
  };
  /** Colour overrides, by club ("lina") or crew ("lady 2"). */
  colours: Record<string, Partial<Colours>>;
  page: {
    size: PaperSize;
    orientation: "portrait" | "landscape";
    /** null: generate it. */
    title: string | null;
    font: FontName;
    /** A thin line at every x-position (each day's start and end). Default false. */
    dayLines?: boolean;
  };
}

/** Paper sizes in mm, portrait. */
export const PAPER: Record<PaperSize, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
};

export function pageSize(spec: Spec): [number, number] {
  const [w, h] = PAPER[spec.page.size];
  return spec.page.orientation === "portrait" ? [w, h] : [h, w];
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
  return spec.highlight.clubs.includes(club) || spec.highlight.crews.includes(`${club} ${number}`);
}

export function defaultTitle(spec: Spec): string {
  const event = spec.chart.event === "eights" ? "Summer Eights" : "Torpids";
  const gender = spec.chart.gender === "men" ? "Men" : "Women";
  const [a, b] = spec.chart.years;
  return `${event}, ${gender}, ${a === b ? a : `${a} to ${b}`}`;
}
