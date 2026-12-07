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
import type { FontName, Spec } from "../src/spec.ts";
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

const examples: [string, Spec][] = [];
for (const [event, gender] of [["eights", "men"], ["eights", "women"], ["torpids", "men"]] as const) {
  for (const font of ["noto-sans", "noto-serif"] as const) {
    examples.push([
      `mockup-${event}-${gender}-2000-2009-divs-1-4-A3-${font === "noto-sans" ? "sans" : "serif"}`,
      {
        version: 1,
        chart: { event, gender, years: [2000, 2009], divisions: [1, 4] },
        highlight: { lina: [1], lady: [1], trin: [1] },
        colours: {},
        page: { size: "A3", orientation: "landscape", title: null, font, textAndLines: "standard", verticalGridlines: font === "noto-serif", horizontalGridlines: false, placeShading: false, yearLinks: true },
      },
    ]);
  }
}
// A highlighted crew leaving and re-entering the divisions shown: Balliol II
// crosses the foot of Division IV eight times in the decade.
examples.push([
  "mockup-eights-men-2000-2009-divs-1-4-A3-balliol-ii",
  {
    version: 1,
    chart: { event: "eights", gender: "men", years: [2000, 2009], divisions: [1, 4] },
    highlight: { ball: [2] },
    colours: {},
    page: { size: "A3", orientation: "landscape", title: null, font: "noto-sans", textAndLines: "standard", verticalGridlines: false, horizontalGridlines: false, placeShading: false, yearLinks: true },
  },
]);

// The size of text and lines, on a crowded chart (every division) and a
// sparse one (Divisions I and II).
for (const textAndLines of ["smaller", "larger"] as const) {
  for (const [gender, divisions, divs] of [["men", "all", "all"], ["women", [1, 2], "divs-1-2"]] as const) {
    examples.push([
      `mockup-eights-${gender}-2000-2009-${divs}-A3-${textAndLines}`,
      {
        version: 1,
        chart: { event: "eights", gender, years: [2000, 2009], divisions: divisions === "all" ? "all" : [...divisions] },
        highlight: { lina: [1], lady: [1], trin: [1] },
        colours: {},
        page: { size: "A3", orientation: "landscape", title: null, font: "noto-sans", textAndLines, verticalGridlines: false, horizontalGridlines: false, placeShading: false, yearLinks: true },
      },
    ]);
  }
}
// On A4, where the finest lines are kept as wide as on A3.
examples.push([
  "mockup-eights-men-2000-2009-divs-1-4-A4-sans",
  { ...examples[0][1], page: { ...examples[0][1].page, size: "A4" } },
]);

const srgb =new Uint8Array(readFileSync(join(root, "docs/assets/colour/sRGB2014.icc")));
for (const [name, s] of examples) {
  const drawing = chart(series(`${s.chart.event}-${s.chart.gender}`), clubs, s, FONTS[s.page.font], Object.values(FONTS));
  const svg = toSvg(drawing);
  writeFileSync(join(out, `${name}.svg`), svg);
  const pdf = await toPdf(drawing, { srgb });
  writeFileSync(join(out, `${name}.pdf`), pdf);
  console.log(`${name}: SVG ${(svg.length / 1024).toFixed(0)} kB, PDF ${(pdf.length / 1024).toFixed(0)} kB`);
}
