// render(series, clubs, spec, font, allFonts): a chart, as SVG, drawn in
// `font`, with space for text measured in all the fonts the app offers, so
// its lines fall in the same places whichever font is chosen. chart() gives
// the same drawing as shapes, for the PDF (pdf.ts).

import type { Clubs, Series } from "./data.ts";
import { scene } from "./draw.ts";
import { layout } from "./layout.ts";
import type { Scene } from "./scene.ts";
import type { Spec } from "./spec.ts";
import { toSvg } from "./svg.ts";
import type { FontPair } from "./text.ts";

export function chart(series: Series, clubs: Clubs, spec: Spec, font: FontPair, allFonts: FontPair[]): Scene {
  return scene(layout(series, clubs, spec, allFonts), font);
}

export function render(series: Series, clubs: Clubs, spec: Spec, font: FontPair, allFonts: FontPair[]): string {
  return toSvg(chart(series, clubs, spec, font, allFonts));
}
