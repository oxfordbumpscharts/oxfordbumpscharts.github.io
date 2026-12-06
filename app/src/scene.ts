// A chart as a list of shapes: what draw() makes from a layout, and what the
// SVG and PDF writers (svg.ts, pdf.ts) write out, so the two files always
// show the same drawing. Units are mm, with y down the page.

/** A path's steps, as in SVG path data. */
export type Step =
  | ["M" | "L", number, number]
  | ["Q", number, number, number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];

export type Path = Step[];

/**
 * Paths drawn alike. With a fill, each path is filled (nonzero rule); with
 * a stroke, each is outlined; with both, filled and then outlined.
 * Colours are "#RRGGBB".
 */
export interface Layer {
  fill?: string;
  /**
   * Filled shapes that touch others: on screen, edged with a hairline in
   * their own colour, which hides the seams some renderers leave between
   * touching shapes. Not in print, where there are no such seams and a
   * printer would widen the hairline.
   */
  seams?: boolean;
  stroke?: string;
  width?: number;
  cap?: "butt" | "round";
  join?: "miter" | "round";
  paths: Path[];
}

export interface Scene {
  /** The page, in mm. */
  width: number;
  height: number;
  title: string;
  /** What the chart shows, in words, for anyone who can't see it. */
  description: string;
  layers: Layer[];
}

/** A polyline. */
export function polyline(points: [number, number][]): Path {
  return points.map(([x, y], i): Step => [i ? "L" : "M", x, y]);
}

/** A closed polygon. */
export function polygon(points: [number, number][]): Path {
  return [...polyline(points), ["Z"]];
}

/** A rectangle. */
export function rect(x0: number, y0: number, x1: number, y1: number): Path {
  return polygon([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
}

/** Red, green and blue, 0 to 255, of "#RRGGBB". */
export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Whether a colour is a neutral grey (or black or white): red, green and blue equal. */
export function isGrey(hex: string): boolean {
  const [r, g, b] = rgb(hex);
  return r === g && g === b;
}
