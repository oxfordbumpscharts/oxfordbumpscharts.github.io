// Text measured and drawn from the font files themselves (opentype.js), so a
// chart lays out the same in every browser and in Node, and its text can be
// converted to outlines for print. The caller parses the fonts.

import type { Font } from "opentype.js";
import type { Path, Step } from "./scene.ts";

export interface FontPair {
  regular: Font;
  bold: Font;
}

export interface TextStyle {
  bold?: boolean;
  /** Font size in mm (the em). */
  size: number;
}

const OPTIONS = { kerning: true };

function pick(fonts: FontPair, style: TextStyle): Font {
  return style.bold ? fonts.bold : fonts.regular;
}

/** The width of a string, in mm. */
export function measure(fonts: FontPair, text: string, style: TextStyle): number {
  return pick(fonts, style).getAdvanceWidth(text, style.size, OPTIONS);
}

/** The height of capital letters, as a fraction of the font size. */
export function capHeight(fonts: FontPair): number {
  const f = fonts.regular;
  const os2 = f.tables.os2 as { sCapHeight?: number } | undefined;
  return (os2?.sCapHeight || f.ascender * 0.7) / f.unitsPerEm;
}

/** The font size (in mm) at which capitals are `cap` mm tall. */
export function sizeForCap(fonts: FontPair, cap: number): number {
  return cap / capHeight(fonts);
}

/**
 * A string as a path, its baseline starting at (x, y), or ending there with
 * anchor "end", or centred on x with "middle".
 */
export function outline(
  fonts: FontPair,
  text: string,
  x: number,
  y: number,
  style: TextStyle,
  anchor: "start" | "middle" | "end" = "start",
): Path {
  const w = measure(fonts, text, style);
  const x0 = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
  return steps(pick(fonts, style).getPath(text, x0, y, style.size, OPTIONS).commands);
}

type Command =
  | { type: "M" | "L"; x: number; y: number }
  | { type: "Q"; x1: number; y1: number; x: number; y: number }
  | { type: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: "Z" };

/**
 * A glyph path's commands as path steps. Taken from the commands rather than
 * with opentype.js's toPathData, whose path tidying (in 2.0.0) can write NaN
 * for some words.
 */
function steps(commands: readonly object[]): Path {
  return (commands as Command[]).map((c): Step => {
    switch (c.type) {
      case "M":
      case "L":
        return [c.type, c.x, c.y];
      case "Q":
        return ["Q", c.x1, c.y1, c.x, c.y];
      case "C":
        return ["C", c.x1, c.y1, c.x2, c.y2, c.x, c.y];
      case "Z":
        return ["Z"];
    }
  });
}
