// More about each setting: a small "i" button beside it opens a panel with
// what the setting does, beside the sidebar, over the chart (on a phone,
// across the screen by the button). The panel is a
// popover (the browser's own): Escape, or a click anywhere else, closes it,
// and the button tells screen readers whether it's open. Its text isn't
// needed to use the setting, so it isn't read out with it; it's there for
// whoever wants it.

import { h, uid } from "./dom.ts";

/** What each setting does: a title and its paragraphs. */
export const HELP = {
  event: ["Event", [
    "Summer Eights is raced in Trinity term, Torpids in Hilary. " +
    "The results here go back to 1815 for Eights and 1838 for Torpids.",
  ]],
  crews: ["Crews", [
    "Men's and women's crews race in their own divisions, so each gets its own chart. " +
    "The women's charts start in the 1970s, when their races did.",
  ]],
  years: ["Years", [
    "Any run of years you like. Years with no racing, like 2020 and 2021, still get their column, " +
    "so one decade's chart lines up with the next.",
  ]],
  divisions: ["Divisions", [
    "Untick All divisions to chart just some of them: Division I on its own, say, " +
    "to follow the race for Head of the River.",
  ]],
  paper: ["Paper size", [
    "The chart is the same on any paper, just bigger or smaller, and the PDF comes out at that size, ready to print. " +
    "For a long run of years, go up a size or two.",
  ]],
  orientation: ["Orientation", [
    "Landscape gives each year more room; portrait gives each crew more.",
  ]],
  textScale: ["Text size", [
    "Makes all the chart's text bigger or smaller, from half to double. " +
    "It's relative to the chart, so 120% looks the same on A4 as on A1.",
  ]],
  lineScale: ["Line width", [
    "Makes all the chart's lines thicker or thinner, from half to double. " +
    "Thinner lines help on a long run of years, where a chart gets crowded.",
  ]],
  font: ["Font", [
    "The chart is laid out to fit both, so switching moves nothing.",
  ]],
  title: ["Title", [
    "Leave it empty and the chart is titled with its event, crews and years. " +
    "Anything you type replaces that, though it can't contain # or %.",
  ]],
  yearGaps: ["Gap between years", [
    "Puts a narrow gap between years, and draws every crew's line across it to its new place.",
    "Without it, lines break wherever the order changes between years: " +
    "when a crew above drops out, say, or a new one is put in above. " +
    "With it, a line only stops when its crew does, and ends in a dot.",
  ]],
  verticalGridlines: ["Vertical gridlines", [
    "A line at the end of each day's racing, so you can tell which day a bump happened.",
  ]],
  horizontalGridlines: ["Horizontal gridlines", [
    "A line between every place, to help read a crew's position across the chart. " +
    "Divisions are always marked.",
  ]],
  shadePlaces: ["Shade alternate places", [
    "Shades every other place: a lighter way than gridlines to follow a row across the chart.",
  ]],
  clubs: ["Clubs to highlight", [
    "Tick a club to draw its crews in its colours; its top crew is ticked for you.",
    "Each line has three stripes: Edge 1 on top, then the middle, then Edge 2. " +
    "Change them with the colour boxes, and Reset brings back the club's own.",
    "A link or saved settings keep your colours, even if the club's colours here change later.",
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
  // button, and kept inside the window. Where there's no room beside the
  // sidebar (on a phone, the chart is above it), across the window under the
  // button, or over it if there's no room under it, without the arrow.
  panel.addEventListener("toggle", (e) => {
    if ((e as ToggleEvent).newState !== "open") return;
    const b = button.getBoundingClientRect();
    const side = near().getBoundingClientRect();
    panel.classList.remove("obc-help-across");
    panel.style.left = "";
    if (side.left - 2 * GAP < panel.offsetWidth) {
      panel.classList.add("obc-help-across");
      panel.style.left = panel.style.right = `${GAP}px`;
      const height = panel.offsetHeight;
      const under = b.bottom + GAP;
      panel.style.top = `${under + height <= innerHeight - GAP ? under : Math.max(GAP, b.top - GAP - height)}px`;
      return;
    }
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
