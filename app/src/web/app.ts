// The chart maker's page: the settings, then the buttons, then the chart.
//
// "What to chart" (event, crews, years, divisions, clubs and their crews to
// highlight) is kept apart from "How it looks" (paper, font, title, day
// lines, colours). Every change updates the spec, which is the only state,
// and redraws the preview. Everything happens in the browser: nothing about
// the charts people make is sent anywhere.

import { isPale } from "../colour.ts";
import { type Clubs, type Colours, type Event, type Gender, type RacedYear, type Series, places, raced } from "../data.ts";
import { toPdf } from "../pdf.ts";
import { chart } from "../render.ts";
import type { Scene } from "../scene.ts";
import {
  FONT_NAMES, type FontName, PAPER_SIZES, type PaperSize, type Spec, SpecError, TEXT_AND_LINES, type TextAndLines,
  crewColours, defaultTitle, parseSpec,
} from "../spec.ts";
import { toSvg } from "../svg.ts";
import type { FontPair } from "../text.ts";
import { h, keepingFocus, uid } from "./dom.ts";

export interface Resources {
  clubs: Clubs;
  fonts: Record<FontName, FontPair>;
  series(event: Event, gender: Gender): Promise<Series>;
  /** The sRGB colour profile, for PDFs (loaded when first needed). */
  srgb(): Promise<Uint8Array>;
}

const EVENTS: Record<Event, string> = { eights: "Summer Eights", torpids: "Torpids" };
const GENDERS: Record<Gender, string> = { women: "Women", men: "Men" };
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

function ordinal(n: number): string {
  const suffix = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `${n}${suffix}`;
}

/** A file name from a chart's title: "Summer Eights, Women, 2017 to 2026" -> "summer-eights-women-2017-to-2026". */
export function fileName(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "bumps-chart";
}

function download(name: string, type: string, content: string | Uint8Array<ArrayBuffer>): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The years with results in a range. */
function racedIn(series: Series, [from, to]: [number, number]): RacedYear[] {
  return series.years.filter((y): y is RacedYear => raced(y) && y.year >= from && y.year <= to);
}

/** Each club with crews in the years shown, and the crew numbers it had. */
function clubsIn(series: Series, years: [number, number]): Map<string, number[]> {
  const out = new Map<string, Set<number>>();
  for (const y of racedIn(series, years)) {
    for (const c of y.crews) {
      if (!out.has(c.club)) out.set(c.club, new Set());
      out.get(c.club)!.add(c.number);
    }
  }
  return new Map([...out].map(([club, ns]) => [club, [...ns].sort((a, b) => a - b)]));
}

export function startApp(root: HTMLElement, res: Resources, initial: Spec, firstSeries: Series): void {
  let spec: Spec = structuredClone(initial);
  let series = firstSeries;
  let svg = "";
  let drawing: Scene | null = null;

  const clubName = (code: string) => res.clubs[code]?.name ?? code;

  // The two groups of settings, the buttons, and the preview.
  const what = h("fieldset", { class: "obc-group" }, h("legend", {}, "What to chart"));
  const look = h("fieldset", { class: "obc-group" }, h("legend", {}, "How it looks"));
  const status = h("p", { class: "obc-status", role: "status" });
  const uploadError = h("p", { class: "obc-error", role: "alert" });
  const paper = h("div", { class: "obc-paper" });
  const summary = h("p", { class: "obc-preview-note" });

  // --- What to chart ---------------------------------------------------

  const radios = <T extends string>(legend: string, name: string, options: Record<T, string>, get: () => T, set: (v: T) => void) => {
    const group = h("fieldset", { class: "obc-choice" }, h("legend", {}, legend));
    for (const [value, label] of Object.entries(options) as [T, string][]) {
      const id = `obc-${name}-${value}`;
      const input = h("input", { type: "radio", id, name: `obc-${name}`, value, onchange: () => set(value) });
      group.append(h("div", { class: "obc-option" }, input, h("label", { for: id }, label)));
      input.checked = get() === value;
    }
    return group;
  };

  const select = <T extends string | number>(key: string, label: string, options: [T, string][], value: T, onChange: (v: T) => void, hint?: string) => {
    const id = `obc-${key}`;
    const hintId = hint ? uid("hint") : null;
    const el = h("select", { id, "aria-describedby": hintId, onchange: () => onChange(options[el.selectedIndex][0]) });
    for (const [v, text] of options) el.append(h("option", { value: String(v) }, text));
    el.selectedIndex = Math.max(0, options.findIndex(([v]) => v === value));
    return { field: h("div", { class: "obc-field" }, h("label", { for: id }, label), hint ? h("p", { id: hintId!, class: "obc-hint" }, hint) : null, el), el };
  };

  const eventChoice = radios("Event", "event", EVENTS, () => spec.chart.event, (v) => { spec.chart.event = v; changeSeries(); });
  const genderChoice = radios("Crews", "gender", GENDERS, () => spec.chart.gender, (v) => { spec.chart.gender = v; changeSeries(); });
  const yearsBox = h("div", { class: "obc-pair" });
  const divisionsBox = h("div", { class: "obc-divisions" });
  const filterId = uid("filter");
  const filter = h("input", { type: "search", id: filterId, autocomplete: "off", oninput: () => applyFilter() });
  const clubList = h("ul", { class: "obc-clubs" });
  const clubsGroup = h("fieldset", { class: "obc-group" },
    h("legend", {}, "Clubs to highlight"),
    h("div", { class: "obc-box" },
      h("div", { class: "obc-field" }, h("label", { for: filterId }, "Find a club"), filter),
      clubList,
    ),
  );
  what.append(eventChoice, genderChoice, yearsBox, divisionsBox);

  // A range from two selects. Each select keeps its own value, and the range
  // runs from the smaller to the larger: changing one never moves the other,
  // so typing a year (which passes through others on the way) is safe.
  const ordered = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];

  function yearsControls() {
    const all = series.years.map((y) => y.year);
    const opts = all.map((y): [number, string] => [y, String(y)]);
    const changed = () => {
      spec.chart.years = ordered(opts[from.el.selectedIndex][0], opts[to.el.selectedIndex][0]);
      rangeChanged();
    };
    const from = select("from", "From", opts, spec.chart.years[0], changed);
    const to = select("to", "To", opts, spec.chart.years[1], changed);
    keepingFocus(() => yearsBox.replaceChildren(h("fieldset", { class: "obc-choice" }, h("legend", {}, "Years"), h("div", { class: "obc-row" }, from.field, to.field))));
  }

  function divisionsControls() {
    keepingFocus(buildDivisions);
  }

  function buildDivisions() {
    const most = Math.max(1, ...racedIn(series, spec.chart.years).map((y) => y.divisions?.length ?? 1));
    const opts = Array.from({ length: most }, (_, i): [number, string] => [i + 1, NUMERALS[i] ?? String(i + 1)]);
    const range = spec.chart.divisions === "all" ? [1, most] : spec.chart.divisions;
    const allId = "obc-all-divisions";
    const all = h("input", { type: "checkbox", id: allId, onchange: () => {
      spec.chart.divisions = all.checked ? "all" : [1, most];
      divisionsControls();
      update();
    } });
    all.checked = spec.chart.divisions === "all";
    const changed = () => {
      spec.chart.divisions = ordered(first.el.selectedIndex + 1, last.el.selectedIndex + 1);
      update();
    };
    const first = select("from-division", "From division", opts, range[0], changed);
    const last = select("to-division", "To division", opts, Math.min(range[1], most), changed);
    first.el.disabled = last.el.disabled = all.checked;
    divisionsBox.replaceChildren(h("fieldset", { class: "obc-choice" },
      h("legend", {}, "Divisions"),
      h("div", { class: "obc-option" }, all, h("label", { for: allId }, "All divisions")),
      h("div", { class: "obc-row" }, first.field, last.field),
    ));
  }

  function clubsControls() {
    keepingFocus(buildClubs);
  }

  function buildClubs() {
    const available = clubsIn(series, spec.chart.years);
    const codes = [...available.keys()].sort((a, b) => clubName(a).localeCompare(clubName(b)));
    clubList.replaceChildren();
    for (const code of codes) {
      const numbers = available.get(code)!;
      const chosen = spec.highlight[code];
      const id = `obc-club-${code}`;
      const box = h("input", { type: "checkbox", id, onchange: () => {
        if (box.checked) spec.highlight[code] = [numbers.includes(1) ? 1 : numbers[0]];
        else delete spec.highlight[code];
        clubsControls();
        coloursControls();
        update();
      } });
      box.checked = chosen !== undefined;
      const item = h("li", { "data-name": clubName(code).toLowerCase() }, h("div", { class: "obc-option" }, box, h("label", { for: id }, clubName(code))));
      if (chosen) {
        const crews = h("fieldset", { class: "obc-crews" }, h("legend", {}, `${clubName(code)}'s crews`));
        for (const n of numbers) {
          const cid = `obc-crew-${code}-${n}`;
          const c = h("input", { type: "checkbox", id: cid, onchange: () => {
            const set = new Set(spec.highlight[code]);
            if (c.checked) set.add(n);
            else set.delete(n);
            spec.highlight[code] = [...set].sort((a, b) => a - b);
            update();
          } });
          c.checked = chosen.includes(n);
          crews.append(h("div", { class: "obc-option" }, c, h("label", { for: cid }, ordinal(n))));
        }
        item.append(crews);
      }
      clubList.append(item);
    }
    applyFilter();
  }

  function applyFilter() {
    const q = filter.value.trim().toLowerCase();
    for (const li of clubList.children as HTMLCollectionOf<HTMLElement>) {
      const name = li.dataset.name ?? "";
      li.hidden = q !== "" && !name.includes(q) && !li.querySelector("input:checked");
    }
  }

  // --- How it looks ----------------------------------------------------

  const paperBox = h("div", { class: "obc-row" });
  const fontBox = h("div");
  const titleId = uid("title");
  const titleHint = uid("hint");
  const title = h("input", { type: "text", id: titleId, "aria-describedby": titleHint, oninput: () => {
    spec.page.title = title.value.trim() === "" ? null : title.value;
    update();
  } });
  const verticalGridlinesId = uid("vertical-gridlines");
  const verticalGridlines = h("input", { type: "checkbox", id: verticalGridlinesId, onchange: () => { spec.page.verticalGridlines = verticalGridlines.checked; update(); } });
  const horizontalGridlinesId = uid("horizontal-gridlines");
  const horizontalGridlines = h("input", { type: "checkbox", id: horizontalGridlinesId, onchange: () => { spec.page.horizontalGridlines = horizontalGridlines.checked; update(); } });
  const placeShadingId = uid("place-shading");
  const placeShading = h("input", { type: "checkbox", id: placeShadingId, onchange: () => { spec.page.placeShading = placeShading.checked; update(); } });
  const yearLinksId = uid("year-links");
  const yearLinks = h("input", { type: "checkbox", id: yearLinksId, onchange: () => { spec.page.yearLinks = yearLinks.checked; update(); } });
  const coloursBox = h("div", { class: "obc-box" });
  const coloursGroup = h("fieldset", { class: "obc-group" }, h("legend", {}, "Colours"), coloursBox);
  look.append(
    h("fieldset", { class: "obc-choice" },
      h("legend", {}, "Page"),
      paperBox,
      fontBox,
      h("div", { class: "obc-field" }, h("label", { for: titleId }, "Title"),
        h("p", { id: titleHint, class: "obc-hint" }, "Leave empty for the title shown."), title),
      h("div", { class: "obc-option" }, yearLinks, h("label", { for: yearLinksId }, "Join each crew across the change of year")),
      h("div", { class: "obc-option" }, verticalGridlines, h("label", { for: verticalGridlinesId }, "Show vertical gridlines")),
      h("div", { class: "obc-option" }, horizontalGridlines, h("label", { for: horizontalGridlinesId }, "Show horizontal gridlines")),
      h("div", { class: "obc-option" }, placeShading, h("label", { for: placeShadingId }, "Shade alternate places")),
    ),
  );

  function lookControls() {
    keepingFocus(buildLook);
  }

  function buildLook() {
    const size = select("paper", "Paper size", PAPER_SIZES.map((s): [PaperSize, string] => [s, s]), spec.page.size,
      (v) => { spec.page.size = v; update(); }, "How big it prints: the chart scales to fit.");
    const textAndLines = select("text-and-lines", "Text and lines",
      Object.entries(TEXT_AND_LINES).map(([v, { label }]): [TextAndLines, string] => [v as TextAndLines, label]),
      spec.page.textAndLines, (v) => { spec.page.textAndLines = v; update(); }, "How big they are drawn, on any paper.");
    const orientation = radios("Orientation", "orientation", { landscape: "Landscape", portrait: "Portrait" },
      () => spec.page.orientation, (v) => { spec.page.orientation = v; update(); });
    paperBox.replaceChildren(size.field, textAndLines.field, orientation);
    const font = select("font", "Font", Object.entries(FONT_NAMES) as [FontName, string][], spec.page.font, (v) => { spec.page.font = v; update(); });
    fontBox.replaceChildren(font.field);
    title.value = spec.page.title ?? "";
    title.placeholder = defaultTitle(spec);
    verticalGridlines.checked = spec.page.verticalGridlines;
    horizontalGridlines.checked = spec.page.horizontalGridlines;
    placeShading.checked = spec.page.placeShading;
    yearLinks.checked = spec.page.yearLinks;
  }

  function coloursControls() {
    keepingFocus(buildColours);
  }

  function buildColours() {
    const codes = Object.keys(spec.highlight).sort((a, b) => clubName(a).localeCompare(clubName(b)));
    if (codes.length === 0) {
      coloursBox.replaceChildren(h("p", { class: "obc-hint" }, "Choose clubs to highlight, and you can change their colours here."));
      return;
    }
    const group = h("div");
    for (const code of codes) {
      const c = crewColours(spec, res.clubs, code, 1);
      const set = h("fieldset", { class: "obc-club-colours" }, h("legend", {}, clubName(code)));
      const row = h("div", { class: "obc-row" });
      for (const [part, label] of [["accent", "Edge"], ["main", "Middle"], ["accent2", "Other edge"]] as [keyof Colours, string][]) {
        const id = `obc-colour-${code}-${part}`;
        const input = h("input", { type: "color", id, value: (c[part] ?? c.main).toLowerCase(), oninput: () => {
          spec.colours[code] = { ...spec.colours[code], [part]: input.value.toUpperCase() };
          paleNote();
          update();
        }, onchange: () => coloursControls() });
        row.append(h("div", { class: "obc-colour" }, h("label", { for: id }, label), input));
      }
      const note = h("p", { class: "obc-hint" });
      const paleNote = () => {
        note.textContent = isPale(crewColours(spec, res.clubs, code, 1).main)
          ? "The middle colour is pale, so on white paper the line shows mostly by its edges."
          : "";
      };
      paleNote();
      set.append(row, note);
      if (spec.colours[code]) {
        set.append(h("button", { type: "button", class: "md-button", onclick: () => {
          delete spec.colours[code];
          coloursControls();
          // The button has gone: carry on from the club's first colour.
          document.getElementById(`obc-colour-${code}-accent`)?.focus();
          update();
        } }, `Use ${clubName(code)}'s own colours`));
      }
      group.append(set);
    }
    coloursBox.replaceChildren(group);
  }

  // --- Files -----------------------------------------------------------

  const fileId = uid("settings-file");
  const fileInput = h("input", { type: "file", id: fileId, accept: ".json,application/json", class: "obc-file", onchange: async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    try {
      const loaded = parseSpec(await file.text());
      uploadError.textContent = "";
      spec = loaded;
      series = await res.series(spec.chart.event, spec.chart.gender);
      rebuild();
      status.textContent = `Settings loaded from ${file.name}.`;
    } catch (e) {
      uploadError.textContent = e instanceof SpecError ? e.message : `${file.name} couldn't be read.`;
    }
  } });
  // The PDF is for printing (and what most people want); the SVG is the same
  // drawing, for editing or for the web.
  const downloadPdf = h("button", { type: "button", class: "md-button md-button--primary", onclick: async () => {
    if (!drawing) return;
    const [made, name] = [drawing, fileName(spec.page.title ?? defaultTitle(spec))];
    try {
      uploadError.textContent = "";
      download(`${name}.pdf`, "application/pdf", await toPdf(made, { srgb: await res.srgb() }));
    } catch (e) {
      uploadError.textContent = `The PDF couldn't be made (${e instanceof Error ? e.message : e}). Please try again, or download the SVG.`;
    }
  } }, "Download the chart (PDF)");
  const downloadSvg = h("button", { type: "button", class: "md-button", onclick: () => {
    if (svg) download(`${fileName(spec.page.title ?? defaultTitle(spec))}.svg`, "image/svg+xml", svg);
  } }, "Download the chart (SVG)");
  const actions = h("div", { class: "obc-actions" },
    downloadPdf,
    downloadSvg,
    h("button", { type: "button", class: "md-button", onclick: () => {
      download(`${fileName(spec.page.title ?? defaultTitle(spec))}.json`, "application/json", JSON.stringify(spec, null, 2) + "\n");
    } }, "Save the settings"),
    h("label", { for: fileId, class: "md-button obc-file-label" }, "Load settings"), fileInput,
    uploadError,
  );

  // --- Preview ---------------------------------------------------------

  let pending = 0;
  function update() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(draw);
  }

  let announce = 0;
  function draw() {
    title.placeholder = defaultTitle(spec);
    const name = spec.page.title ?? defaultTitle(spec);
    try {
      drawing = chart(series, res.clubs, spec, res.fonts[spec.page.font], Object.values(res.fonts));
      svg = toSvg(drawing);
      paper.innerHTML = svg;
      downloadPdf.disabled = downloadSvg.disabled = false;
      const years = racedIn(series, spec.chart.years);
      const crews = new Set(years.flatMap((y) => y.crews.length ? [places(y)] : []));
      summary.textContent = `${name}: ${spec.page.size} ${spec.page.orientation}, ${years.length} years with results` +
        (crews.size ? `, up to ${Math.max(...crews)} crews.` : ".");
    } catch {
      svg = "";
      drawing = null;
      paper.replaceChildren(h("p", { class: "obc-empty" }, `There are no results between ${spec.chart.years[0]} and ${spec.chart.years[1]}: choose other years.`));
      downloadPdf.disabled = downloadSvg.disabled = true;
      summary.textContent = "";
    }
    // Announce the result once the changes stop, not on every keystroke.
    clearTimeout(announce);
    announce = window.setTimeout(() => { status.textContent = svg ? `Chart updated: ${name}.` : "No chart: no results in those years."; }, 800);
  }

  // --- Putting it together ---------------------------------------------

  async function changeSeries() {
    series = await res.series(spec.chart.event, spec.chart.gender);
    const all = series.years.map((y) => y.year);
    const [lo, hi] = [Math.min(...all), Math.max(...all)];
    const clamp = (y: number) => Math.min(Math.max(y, lo), hi);
    spec.chart.years = [clamp(spec.chart.years[0]), clamp(spec.chart.years[1])];
    rangeChanged();
    yearsControls();
  }

  function rangeChanged() {
    divisionsControls();
    clubsControls();
    coloursControls();
    update();
  }

  function rebuild() {
    eventChoice.querySelectorAll("input").forEach((i) => { i.checked = i.value === spec.chart.event; });
    genderChoice.querySelectorAll("input").forEach((i) => { i.checked = i.value === spec.chart.gender; });
    yearsControls();
    lookControls();
    rangeChanged();
  }

  root.replaceChildren(
    // In this order: two rows of two side by side where there's room (so a
    // club's colours sit beside the clubs), otherwise one after another.
    h("div", { class: "obc-settings" }, what, look, clubsGroup, coloursGroup),
    actions,
    status,
    h("figure", { class: "obc-preview" }, paper, h("figcaption", {}, summary)),
  );
  rebuild();
}
