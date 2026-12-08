// The data the charts are drawn from: docs/data/<event>-<gender>.json and
// docs/data/clubs.json, as written by pipeline/build.py.

export type Event = "eights" | "torpids";
export type Gender = "men" | "women";

export interface Crew {
  club: string;
  number: number;
  name: string;
  /** Position at the start and after each day; null where not known. */
  positions: (number | null)[];
  /** One per day where any isn't 0: -1 means the crew didn't race that day. */
  flags?: number[];
}

export interface RacedYear {
  year: number;
  days: number;
  /** Division sizes, head first; null where not known. */
  divisions: number[] | null;
  crews: Crew[];
}

export interface GapYear {
  year: number;
  cancelled?: string;
  missing?: string;
}

export type Year = RacedYear | GapYear;

export interface Series {
  event: Event;
  gender: Gender;
  years: Year[];
}

/**
 * A club's colours, "#RRGGBB", as a highlighted line shows them: edge 1, the
 * middle and edge 2, side by side. In clubs.json an edge can be null (the
 * same as the middle, or for edge 2, as edge 1).
 */
export interface Colours {
  middle: string;
  edge1: string | null;
  edge2: string | null;
}

export interface Club {
  name: string;
  names: Record<string, string>;
  colours: Colours | null;
}

export type Clubs = Record<string, Club>;

export function raced(y: Year): y is RacedYear {
  return "crews" in y;
}

/** The number of places on the river that year. */
export function places(y: RacedYear): number {
  if (y.divisions) return y.divisions.reduce((a, b) => a + b, 0);
  let max = 0;
  for (const c of y.crews) for (const p of c.positions) if (p !== null && p > max) max = p;
  return max;
}
