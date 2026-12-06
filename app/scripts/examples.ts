// Render example charts to SVG files, for judging the design on screen and
// in print:
//
//     node app/scripts/examples.ts [OUTDIR]
//
// writes mockup-*.svg into OUTDIR (default: the current directory).

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import opentype from "opentype.js";
import type { Clubs, Series } from "../src/data.ts";
import { render } from "../src/render.ts";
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
        highlight: { clubs: [], crews: ["lina 1", "lady 1", "trin 1"] },
        colours: {},
        page: { size: "A3", orientation: "landscape", title: null, font, dayLines: font === "noto-serif" },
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
    highlight: { clubs: [], crews: ["ball 2"] },
    colours: {},
    page: { size: "A3", orientation: "landscape", title: null, font: "noto-sans" },
  },
]);

for (const [name, s] of examples) {
  const svg = render(series(`${s.chart.event}-${s.chart.gender}`), clubs, s, FONTS[s.page.font], Object.values(FONTS));
  writeFileSync(join(out, `${name}.svg`), svg);
  console.log(`${name}.svg ${(svg.length / 1024).toFixed(0)} kB`);
}
