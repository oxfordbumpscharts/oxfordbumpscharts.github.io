// render(series, clubs, spec, font, allFonts): a chart, as SVG, drawn in
// `font`, with space for text measured in all the fonts the app offers, so
// its lines fall in the same places whichever font is chosen.

import type { Clubs, Series } from "./data.ts";
import { draw } from "./draw.ts";
import { layout } from "./layout.ts";
import type { Spec } from "./spec.ts";
import type { FontPair } from "./text.ts";

export function render(series: Series, clubs: Clubs, spec: Spec, font: FontPair, allFonts: FontPair[]): string {
  return draw(layout(series, clubs, spec, allFonts), font);
}
