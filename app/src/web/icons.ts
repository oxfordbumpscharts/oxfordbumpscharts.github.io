// Icons for the chart maker's buttons, as Material for MkDocs ships them,
// each a single path:
//   - the PDF and image files: Font Awesome Free 7.1.0 (regular), by
//     Fonticons, Inc., https://fontawesome.com, CC BY 4.0
//     (https://creativecommons.org/licenses/by/4.0/);
//   - the link, and the download and upload trays: Material Design Icons,
//     https://pictogrammers.com/library/mdi/, Apache License 2.0.

/** An icon's height, in em: the same as .obc-icon's in extra.css. */
const ICON_HEIGHT = 1.3;

interface Icon {
  viewBox: string;
  d: string;
}

export const ICONS = {
  /** Font Awesome file-pdf (regular) */
  pdf: {
    viewBox: "0 0 576 512",
    d: "M208 48H96c-8.8 0-16 7.2-16 16v384c0 8.8 7.2 16 16 16h80v48H96c-35.3 0-64-28.7-64-64V64C32 28.7 60.7 0 96 0h133.5c17 0 33.3 6.7 45.3 18.7l122.5 122.6c12 12 18.7 28.3 18.7 45.3v149.5h-48v-128h-88c-39.8 0-72-32.2-72-72v-88zm140.1 112L256 67.9V136c0 13.3 10.7 24 24 24zM240 380h32c33.1 0 60 26.9 60 60s-26.9 60-60 60h-12v28c0 11-9 20-20 20s-20-9-20-20V400c0-11 9-20 20-20m32 80c11 0 20-9 20-20s-9-20-20-20h-12v40zm96-80h32c28.7 0 52 23.3 52 52v64c0 28.7-23.3 52-52 52h-32c-11 0-20-9-20-20V400c0-11 9-20 20-20m32 128c6.6 0 12-5.4 12-12v-64c0-6.6-5.4-12-12-12h-12v88zm76-108c0-11 9-20 20-20h48c11 0 20 9 20 20s-9 20-20 20h-28v24h28c11 0 20 9 20 20s-9 20-20 20h-28v44c0 11-9 20-20 20s-20-9-20-20z",
  },
  /** Font Awesome file-image (regular) */
  image: {
    viewBox: "0 0 384 512",
    d: "M176 48H64c-8.8 0-16 7.2-16 16v384c0 8.8 7.2 16 16 16h256c8.8 0 16-7.2 16-16V208h-88c-39.8 0-72-32.2-72-72zm140.1 112L224 67.9V136c0 13.3 10.7 24 24 24zM0 64C0 28.7 28.7 0 64 0h133.5c17 0 33.3 6.7 45.3 18.7l122.5 122.6c12 12 18.7 28.3 18.7 45.3V448c0 35.3-28.7 64-64 64H64c-35.3 0-64-28.7-64-64zm259.4 368H124.6c-15.8 0-28.6-12.8-28.6-28.6 0-6.4 2.1-12.5 6-17.6l67.6-86.9C175 292 183.3 288 192 288s17 4 22.4 10.9l67.6 87c3.9 5 6 11.2 6 17.6 0 15.8-12.8 28.6-28.6 28.6zM112 224a32 32 0 1 1 0 64 32 32 0 1 1 0-64",
  },
  /** Material Design Icons link-variant */
  link: {
    viewBox: "0 0 24 24",
    d: "M10.59 13.41c.41.39.41 1.03 0 1.42-.39.39-1.03.39-1.42 0a5.003 5.003 0 0 1 0-7.07l3.54-3.54a5.003 5.003 0 0 1 7.07 0 5.003 5.003 0 0 1 0 7.07l-1.49 1.49c.01-.82-.12-1.64-.4-2.42l.47-.48a2.98 2.98 0 0 0 0-4.24 2.98 2.98 0 0 0-4.24 0l-3.53 3.53a2.98 2.98 0 0 0 0 4.24m2.82-4.24c.39-.39 1.03-.39 1.42 0a5.003 5.003 0 0 1 0 7.07l-3.54 3.54a5.003 5.003 0 0 1-7.07 0 5.003 5.003 0 0 1 0-7.07l1.49-1.49c-.01.82.12 1.64.4 2.43l-.47.47a2.98 2.98 0 0 0 0 4.24 2.98 2.98 0 0 0 4.24 0l3.53-3.53a2.98 2.98 0 0 0 0-4.24.973.973 0 0 1 0-1.42",
  },
  /** Material Design Icons tray-arrow-down */
  download: {
    viewBox: "0 0 24 24",
    d: "M2 12h2v5h16v-5h2v5c0 1.11-.89 2-2 2H4a2 2 0 0 1-2-2zm10 3 5.55-5.46-1.42-1.41L13 11.25V2h-2v9.25L7.88 8.13 6.46 9.55z",
  },
  /** Material Design Icons tray-arrow-up */
  upload: {
    viewBox: "0 0 24 24",
    d: "M2 12h2v5h16v-5h2v5c0 1.11-.89 2-2 2H4a2 2 0 0 1-2-2zM12 2 6.46 7.46l1.42 1.42L11 5.75V15h2V5.75l3.13 3.13 1.42-1.43z",
  },
} as const satisfies Record<string, Icon>;

/**
 * An icon, as tall as the text beside it (and as wide as its shape), in the
 * text's colour, hidden from screen readers (the text says what the button does).
 */
export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", ICONS[name].viewBox);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "obc-icon");
  // As wide as its shape: an SVG's width doesn't follow its height on its own.
  const [, , w, h] = ICONS[name].viewBox.split(" ").map(Number);
  svg.style.width = `${(ICON_HEIGHT * w) / h}em`;
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name].d);
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  return svg;
}
