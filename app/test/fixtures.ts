// The fonts and data the tests draw with: the app's own, from docs/.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import opentype from "opentype.js";
import type { Clubs, Event, Gender, Series } from "../src/data.ts";
import type { FontName, Spec } from "../src/spec.ts";
import type { FontPair } from "../src/text.ts";

const root = new URL("../../", import.meta.url).pathname;

function font(file: string) {
  const buf = readFileSync(join(root, "docs/assets/chart-fonts", file));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

export const FONTS: Record<FontName, FontPair> = {
  "noto-sans": { regular: font("NotoSans-Regular.ttf"), bold: font("NotoSans-Bold.ttf") },
  "noto-serif": { regular: font("NotoSerif-Regular.ttf"), bold: font("NotoSerif-Bold.ttf") },
};
export const ALL_FONTS = Object.values(FONTS);

export const clubs: Clubs = JSON.parse(readFileSync(join(root, "docs/data/clubs.json"), "utf8"));

export function series(event: Event, gender: Gender): Series {
  return JSON.parse(readFileSync(join(root, "docs/data", `${event}-${gender}.json`), "utf8"));
}

/** The highlight setting for crews written as "lady 1". */
export function crewsOf(crews: string[]): Spec["highlight"] {
  const out: Spec["highlight"] = {};
  for (const c of crews) {
    const [club, n] = c.split(" ");
    (out[club] ??= []).push(Number(n));
  }
  return out;
}

/** A spec for one decade of Divisions I to IV, as in the example charts. */
export function decade(event: Event, gender: Gender, from: number, crews: string[], font: FontName = "noto-sans"): Spec {
  return {
    version: 1,
    chart: { event, gender, years: [from, from + 9], divisions: [1, 4] },
    highlight: crewsOf(crews),
    colours: {},
    // Without the gutters between years, so years meet at a shared x-position;
    // tests turn them on where they need them.
    page: { size: "A3", orientation: "landscape", title: null, font, textAndLines: "standard", verticalGridlines: false, horizontalGridlines: false, placeShading: false, yearLinks: false },
  };
}
