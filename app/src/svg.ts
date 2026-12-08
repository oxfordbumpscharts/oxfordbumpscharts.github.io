// toSvg(scene): a chart's shapes (scene.ts) as an SVG file, sized in mm to
// the paper.

import type { Layer, Path, Scene } from "./scene.ts";

const f = (n: number) => Number(n.toFixed(3)).toString();

function escape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** SVG path data ("d"). */
export function pathData(path: Path): string {
  return path.map(([op, ...xy]) => op + xy.map(f).join(" ")).join("");
}

function attributes(l: Layer): string {
  const a: string[] = [];
  a.push(`fill="${l.fill ?? "none"}"`);  if (l.stroke) {
    a.push(`stroke="${l.stroke}"`, `stroke-width="${f(l.width ?? 1)}"`);
    // SVG's defaults are butt caps and mitred joins, with a mitre limit of 4.
    if (l.cap === "round") a.push(`stroke-linecap="round"`);
    if (l.join === "round") a.push(`stroke-linejoin="round"`);
  }
  return a.join(" ");
}

/**
 * The SVG, as big as the paper, with the drawing in the units it was laid out
 * in (the viewBox), which SVG scales to fit and centres (see placement()).
 */
export function toSvg(scene: Scene): string {
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${f(scene.paper[0])}mm" height="${f(scene.paper[1])}mm" ` +
      `viewBox="0 0 ${f(scene.width)} ${f(scene.height)}">`,
    `<title>${escape(scene.title)}</title>`,
    `<desc>${escape(scene.description)}</desc>`,
  ];
  for (const l of scene.layers) {
    const paths = l.paths.filter((p) => p.length);
    if (paths.length === 0) continue;
    if (paths.length === 1) out.push(`<path d="${pathData(paths[0])}" ${attributes(l)}/>`);
    else {
      out.push(`<g ${attributes(l)}>`);
      for (const p of paths) out.push(`<path d="${pathData(p)}"/>`);
      out.push("</g>");
    }
  }
  out.push("</svg>");
  return out.join("\n") + "\n";
}
