// More about each setting: a small "i" button beside it opens a panel with
// what the setting does, beside the sidebar, over the chart. The panel is a
// popover (the browser's own): Escape, or a click anywhere else, closes it,
// and the button tells screen readers whether it's open. Its text isn't
// needed to use the setting, so it isn't read out with it; it's there for
// whoever wants it.

import { h, uid } from "./dom.ts";

/** What each setting does: a title and its paragraphs. */
export const HELP = {
  event: ["Event", [
    "Summer Eights, raced in Trinity term, and Torpids, raced in Hilary term, " +
    "Oxford's two bumping races between college boat clubs.",
  ]],
  crews: ["Crews", [
    "The men's or the women's races: each is its own set of divisions, charted on its own.",
  ]],
  years: ["Years", [
    "The first and last years on the chart. Years without racing, such as 2020 and 2021, " +
    "keep their place, shaded, with each crew holding its place across them, dotted, " +
    "so charts of the same event line up decade by decade.",
  ]],
  divisions: ["Divisions", [
    "Crews race in divisions of about a dozen boats. Chart them all, " +
    "or a run of divisions: only the first, say, to see the race for Head of the River.",
  ]],
  paper: ["Paper size", [
    "How big the chart prints. It's the same chart on any paper, only bigger or smaller: " +
    "A2 is twice the area of A3, A4 half.",
    "The PDF is the size of the paper, ready to print.",
  ]],
  orientation: ["Orientation", [
    "Landscape is wider than it is tall, and suits more years; portrait suits more crews.",
  ]],
  sizes: ["Text size and line width", [
    "How big the chart's text is, and how thick its lines, from half to twice normal. " +
    "They're relative to the chart, so they look the same on any paper.",
    "Larger text is easier to read from across a room; thicker lines are easier to follow, " +
    "but crowd a busy chart. Reset puts either back to normal.",
  ]],
  font: ["Font", [
    "The typeface for the chart's text: Noto Sans, or the more traditional Noto Serif. " +
    "The chart is laid out to fit either, so changing it moves nothing.",
  ]],
  title: ["Title", [
    "The title across the top of the chart. Left empty, it's the event, crews and years, as shown faintly in the box.",
    "It can't contain # or %.",
  ]],
  yearGaps: ["Gap between years", [
    "A narrow shaded gap at each change of year, which every crew's line crosses to its new place.",
    "Without it, a crew's line breaks where its place changes between years, " +
    "such as when a crew above it drops out, or a crew is put in above it.",
    "With it, a line only ends where its crew stops racing, marked with a dot.",
  ]],
  verticalGridlines: ["Vertical gridlines", [
    "A faint line at the end of each day of racing, to see which day a bump happened.",
  ]],
  horizontalGridlines: ["Horizontal gridlines", [
    "A faint line between each place, to read a crew's place across the chart. " +
    "The lines between divisions are always drawn.",
  ]],
  shadePlaces: ["Shade alternate places", [
    "Every other place shaded, as an alternative to horizontal gridlines, to follow a place across the chart.",
  ]],
  clubs: ["Clubs to highlight", [
    "Tick a club to pick its crews out in its colours. Its top crew is highlighted to start; tick any others.",
    "Each crew's line is drawn in three stripes: Edge 1 above, the middle colour, and Edge 2 below. " +
    "Change any of them with the colour boxes. Reset puts back the club's own colours; Undo takes that back.",
    "Links and saved settings keep the colours you chose, even if the club's colours here change later.",
  ]],
} as const satisfies Record<string, readonly [string, readonly string[]]>;

export type HelpTopic = keyof typeof HELP;

const SVG = "http://www.w3.org/2000/svg";
/** Material Design Icons information-outline (Apache License 2.0), as Material for MkDocs ships it. */
const INFO = "M11 9h2V7h-2m1 13c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8m0-18A10 10 0 0 0 2 12a10 10 0 0 0 10 10 10 10 0 0 0 10-10A10 10 0 0 0 12 2m-1 15h2v-6h-2z";
/** Space between the panel and the sidebar, and the window's edges, in px. */
const GAP = 10;

/**
 * The "i" button for a topic, with its panel. `near` is the sidebar: the
 * panel opens to its left, level with the button, its arrow pointing at it.
 */
export function infoButton(topic: HelpTopic, near: () => HTMLElement): HTMLElement {
  const [title, paragraphs] = HELP[topic];
  const panelId = uid("help");
  const titleId = uid("help-title");
  const panel = h("div", { id: panelId, popover: "auto", class: "obc-help", "aria-labelledby": titleId },
    h("p", { id: titleId, class: "obc-help-title" }, title),
    ...paragraphs.map((p) => h("p", {}, p)),
  );
  const button = h("button", {
    type: "button", class: "obc-info", popovertarget: panelId,
    "aria-label": `More about ${title.toLowerCase()}`, title: `More about ${title.toLowerCase()}`,
  });
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", INFO);
  svg.append(path);
  button.append(svg);

  // Placed as it opens: left of the sidebar, its arrow level with the
  // button, and kept inside the window.
  panel.addEventListener("toggle", (e) => {
    if ((e as ToggleEvent).newState !== "open") return;
    const b = button.getBoundingClientRect();
    const side = near().getBoundingClientRect();
    const middle = b.top + b.height / 2;
    const height = panel.offsetHeight;
    const top = Math.max(GAP, Math.min(middle - 22, innerHeight - height - GAP));
    panel.style.right = `${innerWidth - side.left + GAP}px`;
    panel.style.top = `${top}px`;
    panel.style.setProperty("--obc-arrow", `${middle - top}px`);
  });
  document.body.append(panel);
  return button;
}
