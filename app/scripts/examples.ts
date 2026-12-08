// Render example charts to SVG and PDF files, for judging the design on
// screen and in print:
//
//     node app/scripts/examples.ts [OUTDIR]
//
// writes mockup-*.svg and mockup-*.pdf into OUTDIR (default: the current
// directory).

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import opentype from "opentype.js";
import type { Clubs, Series } from "../src/data.ts";
import { toPdf } from "../src/pdf.ts";
import { chart } from "../src/render.ts";
import { toSvg } from "../src/svg.ts";
import { type FontName, type Spec, readSpec } from "../src/spec.ts";
import type { FontPair } from "../src/text.ts";

const root = new URL("../../", import.meta.url).pathname;
const out = process.argv[2] ?? ".";

function font(file: string) {
  const buf = readFileSync(join(root, "docs/assets/chart-fonts", file));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

const FONTS: Record<FontName, FontPair> = {
  "noto-sans": { regular: font("NotoSans-Regular.ttf"), bold: font("NotoSans-Bold.ttf") },
  "noto-serif": { regular: font("NotoSerif-Regular.ttf"), bold: font("NotoSerif-Bold.ttf") },
};

const clubs: Clubs = JSON.parse(readFileSync(join(root, "docs/data/clubs.json"), "utf8"));
const series = (name: string): Series => JSON.parse(readFileSync(join(root, "docs/data", `${name}.json`), "utf8"));

// Each example's settings as a file or link would give them: what isn't
// written is the default, and highlighted clubs get their colours now.
const examples: [string, Spec][] = [];
const add = (name: string, settings: object) => examples.push([name, readSpec({ ...settings, version: 1 }, clubs)]);
const decade = { years: [2000, 2009], highlight: { lina: [1], lady: [1], trin: [1] } };

for (const event of ["eights-men", "eights-women", "torpids-men"]) {
  for (const font of ["noto-sans", "noto-serif"]) {
    add(`mockup-${event}-2000-2009-divs-1-4-A3-${font === "noto-sans" ? "sans" : "serif"}`,
      { event, ...decade, divisions: [1, 4], font, verticalGridlines: font === "noto-serif" });
  }
}
// A highlighted crew leaving and re-entering the divisions shown: Balliol II
// crosses the foot of Division IV eight times in the decade.
add("mockup-eights-men-2000-2009-divs-1-4-A3-balliol-ii",
  { event: "eights-men", years: [2000, 2009], divisions: [1, 4], highlight: { ball: [2] } });

// The size of text and lines, on a crowded chart (every division) and a
// sparse one (Divisions I and II).
for (const [size, scale] of [["smaller", 0.8], ["larger", 1.25]] as const) {
  for (const [event, divisions, divs] of [["eights-men", "all", "all"], ["eights-women", [1, 2], "divs-1-2"]] as const) {
    add(`mockup-${event}-2000-2009-${divs}-A3-${size}`, { event, ...decade, divisions, textScale: scale, lineScale: scale });
  }
}
// On A4: the A3 chart, scaled down.
add("mockup-eights-men-2000-2009-divs-1-4-A4-sans", { event: "eights-men", ...decade, divisions: [1, 4], paper: "A4" });
// Large text with fine lines, and the reverse.
add("mockup-eights-men-2000-2009-divs-1-4-A3-big-text", { event: "eights-men", ...decade, divisions: [1, 4], textScale: 1.5, lineScale: 0.7 });
add("mockup-eights-men-2000-2009-divs-1-4-A3-thick-lines", { event: "eights-men", ...decade, divisions: [1, 4], textScale: 0.8, lineScale: 1.6 });

const srgb = new Uint8Array(readFileSync(join(root, "docs/assets/colour/sRGB2014.icc")));
for (const [name, s] of examples) {
  const drawing = chart(series(s.event), clubs, s, FONTS[s.font], Object.values(FONTS));
  const svg = toSvg(drawing);
  writeFileSync(join(out, `${name}.svg`), svg);
  const pdf = await toPdf(drawing, { srgb });
  writeFileSync(join(out, `${name}.pdf`), pdf);
  console.log(`${name}: SVG ${(svg.length / 1024).toFixed(0)} kB, PDF ${(pdf.length / 1024).toFixed(0)} kB`);
}
