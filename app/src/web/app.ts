// The chart maker's page: settings on one side, the chart on the other.
//
// "What to chart" (event, crews, years, divisions, clubs and their crews to
// highlight) is kept apart from "How it looks" (paper, font, title, day
// lines, colours). Every change updates the spec, which is the only state,
// and redraws the preview. Everything happens in the browser: nothing about
// the charts people make is sent anywhere.

import { isPale } from "../colour.ts";
import { type Clubs, type Colours, type Event, type Gender, type RacedYear, type Series, places, raced } from "../data.ts";
import { render } from "../render.ts";
import {
  FONT_NAMES, type FontName, PAPER_SIZES, type PaperSize, type Spec, SpecError,
  crewColours, defaultTitle, parseSpec,
} from "../spec.ts";
import type { FontPair } from "../text.ts";
import { h, uid } from "./dom.ts";

export interface Resources {
  clubs: Clubs;
  fonts: Record<FontName, FontPair>;
  series(event: Event, gender: Gender): Promise<Series>;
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

function download(name: string, type: string, content: string): void {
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

  const clubName = (code: string) => res.clubs[code]?.name ?? code;

  // The two groups of settings, the actions, the preview and the table.
  const what = h("fieldset", { class: "obc-group" }, h("legend", {}, "What to chart"));
  const look = h("fieldset", { class: "obc-group" }, h("legend", {}, "How it looks"));
  const status = h("p", { class: "obc-status", role: "status" });
  const uploadError = h("p", { class: "obc-error", role: "alert" });
  const paper = h("div", { class: "obc-paper" });
  const summary = h("p", { class: "obc-preview-note" });
  const table = h("div", { class: "obc-table" });

  // --- What to chart ---------------------------------------------------

  const radios = <T extends string>(legend: string, name: string, options: Record<T, string>, get: () => T, set: (v: T) => void) => {
    const group = h("fieldset", { class: "obc-choice" }, h("legend", {}, legend));
    for (const [value, label] of Object.entries(options) as [T, string][]) {
      const id = uid(name);
      const input = h("input", { type: "radio", id, name: `obc-${name}`, value, onchange: () => set(value) });
      group.append(h("div", { class: "obc-option" }, input, h("label", { for: id }, label)));
      input.checked = get() === value;
    }
    return group;
  };

  const select = <T extends string | number>(label: string, options: [T, string][], value: T, onChange: (v: T) => void, hint?: string) => {
    const id = uid("select");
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
  const clubsGroup = h("fieldset", { class: "obc-choice" },
    h("legend", {}, "Clubs to highlight"),
    h("div", { class: "obc-field" }, h("label", { for: filterId }, "Find a club"), filter),
    clubList,
  );
  what.append(eventChoice, genderChoice, yearsBox, divisionsBox, clubsGroup);

  function yearsControls() {
    const all = series.years.map((y) => y.year);
    const opts = all.map((y): [number, string] => [y, String(y)]);
    const from = select("From", opts, spec.chart.years[0], (v) => {
      spec.chart.years = [v, Math.max(v, spec.chart.years[1])];
      rangeChanged();
    });
    const to = select("To", opts, spec.chart.years[1], (v) => {
      spec.chart.years = [Math.min(v, spec.chart.years[0]), v];
      rangeChanged();
    });
    yearsBox.replaceChildren(h("fieldset", { class: "obc-choice" }, h("legend", {}, "Years"), h("div", { class: "obc-row" }, from.field, to.field)));
  }

  function divisionsControls() {
    const most = Math.max(1, ...racedIn(series, spec.chart.years).map((y) => y.divisions?.length ?? 1));
    const opts = Array.from({ length: most }, (_, i): [number, string] => [i + 1, NUMERALS[i] ?? String(i + 1)]);
    const range = spec.chart.divisions === "all" ? [1, most] : spec.chart.divisions;
    const allId = uid("all-divisions");
    const all = h("input", { type: "checkbox", id: allId, onchange: () => {
      spec.chart.divisions = all.checked ? "all" : [1, most];
      divisionsControls();
      update();
    } });
    all.checked = spec.chart.divisions === "all";
    const first = select("From division", opts, range[0], (v) => {
      spec.chart.divisions = [v, Math.max(v, (spec.chart.divisions as [number, number])[1])];
      divisionsControls();
      update();
    });
    const last = select("To division", opts, Math.min(range[1], most), (v) => {
      spec.chart.divisions = [Math.min(v, (spec.chart.divisions as [number, number])[0]), v];
      divisionsControls();
      update();
    });
    first.el.disabled = last.el.disabled = all.checked;
    divisionsBox.replaceChildren(h("fieldset", { class: "obc-choice" },
      h("legend", {}, "Divisions"),
      h("div", { class: "obc-option" }, all, h("label", { for: allId }, "All divisions")),
      h("div", { class: "obc-row" }, first.field, last.field),
    ));
  }

  function clubsControls() {
    const available = clubsIn(series, spec.chart.years);
    const codes = [...available.keys()].sort((a, b) => clubName(a).localeCompare(clubName(b)));
    clubList.replaceChildren();
    for (const code of codes) {
      const numbers = available.get(code)!;
      const chosen = spec.highlight[code];
      const id = uid("club");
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
          const cid = uid("crew");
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
  const dayLinesId = uid("day-lines");
  const dayLines = h("input", { type: "checkbox", id: dayLinesId, onchange: () => { spec.page.dayLines = dayLines.checked; update(); } });
  const coloursBox = h("div", { class: "obc-colours" });
  look.append(
    h("fieldset", { class: "obc-choice" },
      h("legend", {}, "Page"),
      paperBox,
      fontBox,
      h("div", { class: "obc-field" }, h("label", { for: titleId }, "Title"),
        h("p", { id: titleHint, class: "obc-hint" }, "Leave empty for the title shown."), title),
      h("div", { class: "obc-option" }, dayLines, h("label", { for: dayLinesId }, "A line for every day")),
    ),
    coloursBox,
  );

  function lookControls() {
    const size = select("Paper", PAPER_SIZES.map((s): [PaperSize, string] => [s, s]), spec.page.size, (v) => { spec.page.size = v; update(); });
    const orientation = radios("Orientation", "orientation", { landscape: "Landscape", portrait: "Portrait" },
      () => spec.page.orientation, (v) => { spec.page.orientation = v; update(); });
    paperBox.replaceChildren(size.field, orientation);
    const font = select("Font", Object.entries(FONT_NAMES) as [FontName, string][], spec.page.font, (v) => { spec.page.font = v; update(); });
    fontBox.replaceChildren(font.field);
    title.value = spec.page.title ?? "";
    title.placeholder = defaultTitle(spec);
    dayLines.checked = spec.page.dayLines;
  }

  function coloursControls() {
    const codes = Object.keys(spec.highlight).sort((a, b) => clubName(a).localeCompare(clubName(b)));
    if (codes.length === 0) {
      coloursBox.replaceChildren();
      return;
    }
    const group = h("fieldset", { class: "obc-choice" }, h("legend", {}, "Colours"));
    for (const code of codes) {
      const c = crewColours(spec, res.clubs, code, 1);
      const set = h("fieldset", { class: "obc-club-colours" }, h("legend", {}, clubName(code)));
      const row = h("div", { class: "obc-row" });
      for (const [part, label] of [["accent", "Edge"], ["main", "Middle"], ["accent2", "Other edge"]] as [keyof Colours, string][]) {
        const id = uid("colour");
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
  const downloadChart = h("button", { type: "button", class: "md-button md-button--primary", onclick: () => {
    if (svg) download(`${fileName(spec.page.title ?? defaultTitle(spec))}.svg`, "image/svg+xml", svg);
  } }, "Download the chart (SVG)");
  const actions = h("div", { class: "obc-actions" },
    downloadChart,
    h("button", { type: "button", class: "md-button", onclick: () => {
      download(`${fileName(spec.page.title ?? defaultTitle(spec))}.json`, "application/json", JSON.stringify(spec, null, 2) + "\n");
    } }, "Save the settings"),
    h("label", { for: fileId, class: "md-button obc-file-label" }, "Load settings"), fileInput,
    uploadError,
  );

  // --- Preview and table -----------------------------------------------

  function tableOf(): HTMLElement {
    const rows: HTMLTableRowElement[] = [];
    for (const y of racedIn(series, spec.chart.years)) {
      for (const c of y.crews) {
        if (!spec.highlight[c.club]?.includes(c.number)) continue;
        const start = c.positions[0];
        const end = c.positions[c.positions.length - 1];
        const change = start !== null && end !== null ? start - end : null;
        rows.push(h("tr", {},
          h("td", {}, String(y.year)), h("th", { scope: "row" }, c.name),
          h("td", {}, start === null ? "unknown" : String(start)),
          h("td", {}, end === null ? "unknown" : String(end)),
          h("td", {}, change === null ? "" : change > 0 ? `up ${change}` : change < 0 ? `down ${-change}` : "level"),
        ));
      }
    }
    if (rows.length === 0) return h("p", {}, "Choose clubs to highlight, and their crews' places each year are listed here.");
    return h("table", {},
      h("caption", {}, "Places of the highlighted crews at the start and end of each year"),
      h("thead", {}, h("tr", {}, ...["Year", "Crew", "Start", "Finish", "Change"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", {}, ...rows),
    );
  }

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
      svg = render(series, res.clubs, spec, res.fonts[spec.page.font], Object.values(res.fonts));
      paper.innerHTML = svg;
      downloadChart.disabled = false;
      const years = racedIn(series, spec.chart.years);
      const crews = new Set(years.flatMap((y) => y.crews.length ? [places(y)] : []));
      summary.textContent = `${name}: ${spec.page.size} ${spec.page.orientation}, ${years.length} years with results` +
        (crews.size ? `, up to ${Math.max(...crews)} crews.` : ".");
    } catch {
      svg = "";
      paper.replaceChildren(h("p", { class: "obc-empty" }, `There are no results between ${spec.chart.years[0]} and ${spec.chart.years[1]}: choose other years.`));
      downloadChart.disabled = true;
      summary.textContent = "";
    }
    table.replaceChildren(tableOf());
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
    h("div", { class: "obc-settings" }, what, look, actions, status),
    h("div", { class: "obc-output" },
      h("figure", { class: "obc-preview" }, paper, h("figcaption", {}, summary)),
      h("details", { class: "obc-details" }, h("summary", {}, "Places of the highlighted crews, as a table"), table),
    ),
  );
  rebuild();
}
