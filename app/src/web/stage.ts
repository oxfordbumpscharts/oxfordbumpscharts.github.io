// The chart's stage: the paper on a grey canvas, zoomed and panned like the
// Tamesis Regatta course map (with d3-zoom): wheel or trackpad to zoom, drag
// to pan, pinch on touch, double-click to zoom in; buttons to zoom in, out and
// back to the whole page; and the keys + - 0 and the arrows.
//
// The zoom is a transform on the drawing itself, so text and lines stay sharp
// at any size and zooming never redraws the chart. A new drawing keeps the
// view, unless its shape differs (another orientation), when the whole page is
// shown again; so is it when the window changes size, if the whole page was
// shown.
//
// In its top corner, on a phone, a menu button can open a popover: the site's
// bar, out of sight there (extra.css).

import { select } from "d3-selection";
import { type D3ZoomEvent, type ZoomBehavior, type ZoomTransform, zoom, zoomIdentity, zoomTransform } from "d3-zoom";
import { h } from "./dom.ts";

const SVG = "http://www.w3.org/2000/svg";
/** The zoom per button press or key. */
const STEP = 1.5;
/** How far an arrow key pans, as a share of the view. */
const PAN_STEP = 0.15;
/** Space round the page when the whole page is shown, in px. */
const MARGIN = 24;
/** How far out and in it zooms, relative to the whole page shown. */
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 16;

const ICONS = {
  // Material Design Icons (Apache License 2.0), as Material for MkDocs ships
  // them: plus, minus, fit-to-page-outline, dots-vertical.
  in: "M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z",
  out: "M19 13H5v-2h14z",
  fit: "M20 2H4c-1.11 0-2 .89-2 2v16c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V4c0-1.11-.89-2-2-2m0 18H4V4h16m-7 4v2h-2V8H9l3-3 3 3m1 7v-2h-2v-2h2V9l3 3m-9 1H8v2l-3-3 3-3v2h2m5 5-3 3-3-3h2v-2h2v2",
  menu: "M12 16a2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2 2 2 0 0 1 2-2m0-6a2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2 2 2 0 0 1 2-2m0-6a2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2 2 2 0 0 1 2-2",
};

export interface Stage {
  element: HTMLElement;
  /** Show a drawing ("width" by "height" in its own units). */
  show(drawing: SVGSVGElement, width: number, height: number): void;
  /** Show a message instead of a chart. */
  empty(message: string): void;
}

/** `menu`, if given, is a popover (with an id) that the menu button opens. */
export function makeStage(menu?: HTMLElement | null): Stage {
  const view = document.createElementNS(SVG, "svg");
  view.setAttribute("class", "obc-view");
  const zoomed = document.createElementNS(SVG, "g");
  zoomed.setAttribute("class", "obc-paper");
  const sheet = document.createElementNS(SVG, "rect");
  sheet.setAttribute("class", "obc-sheet");
  zoomed.append(sheet);
  view.append(zoomed);

  const message = h("p", { class: "obc-empty", hidden: true });
  const canvas = h("div", {
    class: "obc-canvas", tabindex: 0, role: "group",
    "aria-label": "The chart. Plus and minus zoom, the arrow keys move it, and 0 shows the whole page.",
  });
  canvas.append(view, message);

  const button = (kind: keyof typeof ICONS, label: string, action: { onclick: () => void } | { popovertarget: string }) => {
    const b = h("button", { type: "button", class: "obc-zoom-button", "aria-label": label, title: label, ...action });
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", ICONS[kind]);
    svg.append(path);
    b.append(svg);
    return b;
  };

  const element = h("section", { class: "obc-stage", "aria-label": "Chart" },
    canvas,
    h("div", { class: "obc-zoom-buttons" },
      button("in", "Zoom in", { onclick: () => zoomBy(STEP) }),
      button("out", "Zoom out", { onclick: () => zoomBy(1 / STEP) }),
      button("fit", "Show the whole page", { onclick: () => fit() }),
    ),
    menu && h("div", { class: "obc-zoom-buttons obc-menu" }, button("menu", "Menu", { popovertarget: menu.id })),
  );

  // The drawing's size, in its own units; null until the first.
  let size: [number, number] | null = null;
  // Whether the whole page is shown (so a change of window size shows it again).
  let fitted = true;

  const behaviour: ZoomBehavior<SVGSVGElement, unknown> = zoom<SVGSVGElement, unknown>()
    .on("zoom", (e: D3ZoomEvent<SVGSVGElement, unknown>) => {
      zoomed.setAttribute("transform", e.transform.toString());
      // Moved by hand, not by fit().
      if (e.sourceEvent) fitted = false;
    });
  const d3view = select(view).call(behaviour);

  /** The transform that shows the whole page, centred. */
  function whole(): ZoomTransform {
    if (!size) return zoomIdentity;
    const [w, h] = [view.clientWidth, view.clientHeight];
    const k = Math.max(0.01, Math.min((w - 2 * MARGIN) / size[0], (h - 2 * MARGIN) / size[1]));
    return zoomIdentity.translate((w - size[0] * k) / 2, (h - size[1] * k) / 2).scale(k);
  }

  /** The limits of zoom and pan, from the whole page shown: the page can't be lost off the canvas. */
  function limits() {
    if (!size) return;
    const k = whole().k;
    const [w, h] = size;
    behaviour.scaleExtent([k * MIN_ZOOM, k * MAX_ZOOM]).translateExtent([[-w, -h], [2 * w, 2 * h]]);
  }

  function fit() {
    limits();
    d3view.call(behaviour.transform, whole());
    fitted = true;
  }

  function zoomBy(factor: number) {
    d3view.call(behaviour.scaleBy, factor);
    fitted = false;
  }

  canvas.addEventListener("keydown", (e) => {
    if (e.target !== canvas || e.ctrlKey || e.metaKey || e.altKey) return;
    const [w, h] = [view.clientWidth, view.clientHeight];
    const k = zoomTransform(view).k;
    const pan = (dx: number, dy: number) => {
      d3view.call(behaviour.translateBy, (dx * w * PAN_STEP) / k, (dy * h * PAN_STEP) / k);
      fitted = false;
    };
    const keys: Record<string, () => void> = {
      "+": () => zoomBy(STEP), "=": () => zoomBy(STEP), "-": () => zoomBy(1 / STEP), "_": () => zoomBy(1 / STEP),
      "0": () => fit(),
      ArrowLeft: () => pan(1, 0), ArrowRight: () => pan(-1, 0), ArrowUp: () => pan(0, 1), ArrowDown: () => pan(0, -1),
    };
    const act = keys[e.key];
    if (!act) return;
    e.preventDefault();
    act();
  });

  new ResizeObserver(() => {
    if (!size) return;
    if (fitted) fit();
    else limits();
  }).observe(canvas);

  return {
    element,
    show(drawing, width, height) {
      message.hidden = true;
      view.style.display = "";
      // Its size in its own units (in the style too, which the page's own
      // styles for SVG would otherwise override).
      drawing.setAttribute("width", String(width));
      drawing.setAttribute("height", String(height));
      drawing.style.width = `${width}px`;
      drawing.style.height = `${height}px`;
      drawing.style.maxWidth = "none";
      drawing.removeAttribute("x");
      drawing.removeAttribute("y");
      sheet.setAttribute("width", String(width));
      sheet.setAttribute("height", String(height));
      zoomed.querySelector(":scope > svg")?.remove();
      zoomed.append(drawing);
      const reshaped = !size || size[0] !== width || size[1] !== height;
      size = [width, height];
      if (reshaped) fit();
    },
    empty(text) {
      message.textContent = text;
      message.hidden = false;
      view.style.display = "none";
    },
  };
}
