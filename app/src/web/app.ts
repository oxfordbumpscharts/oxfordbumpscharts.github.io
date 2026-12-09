// The chart maker's page: a workspace, with the chart (stage.ts) on the left
// and the settings in a sidebar on the right, in three sections: "What to
// chart" (event, crews, years, divisions), "How it looks" (paper, sizes,
// font, title, lines) and "Clubs to highlight" (each club ticked shows its
// crews and colours under it); the buttons at the sidebar's foot. The
// settings (spec) are the only state. Every change is
// made to a copy, checked by readSpec(), the same check a settings file
// gets, and only then drawn, so the app never holds settings it can't use.
//
// Most controls change the settings once, on `change`. The colour pickers,
// the size sliders and the title also redraw the chart as they move (on
// `input`) from a checked copy, without changing the settings; letting go
// (`change`) makes it one change, written into the page's address as a link
// after the "#", which browsers never send anywhere. Everything happens in
// the browser: nothing about the charts people make is sent anywhere.

import { isPale } from "../colour.ts";
import { type Clubs, type Event, type Gender, type RacedYear, type Series, raced } from "../data.ts";
import { toPdf } from "../pdf.ts";
import { chart } from "../render.ts";
import type { Scene } from "../scene.ts";
import {
  type ChartEvent, EVENTS, FONT_NAMES, type FontName, ORIENTATIONS, PAPER_SIZES, type PaperSize, SCALE, type Spec, SpecError,
  type SpecColours, clubColours, defaultTitle, fullColours, parseSpec, readLink, readSpec, sameColours, specFile, specLink,
} from "../spec.ts";
import { toSvg } from "../svg.ts";
import type { FontPair } from "../text.ts";
import { h, keepingFocus, uid } from "./dom.ts";
import { type HelpTopic, infoButton } from "./help.ts";
import { icon } from "./icons.ts";
import { makeStage } from "./stage.ts";

export interface Resources {
  clubs: Clubs;
  fonts: Record<FontName, FontPair>;
  series(event: Event, gender: Gender): Promise<Series>;
  /** The sRGB colour profile, for PDFs (loaded when first needed). */
  srgb(): Promise<Uint8Array>;
}

const EVENT_NAMES: Record<Event, string> = { eights: "Summer Eights", torpids: "Torpids" };
const GENDER_NAMES: Record<Gender, string> = { women: "Women", men: "Men" };
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const PARTS = [["edge1", "Edge 1"], ["middle", "Middle"], ["edge2", "Edge 2"]] as const;

function ordinal(n: number): string {
  const suffix = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `${n}${suffix}`;
}

/** The chart event from an event and crews. */
function chartEvent(event: Event, gender: Gender): ChartEvent {
  return `${event}-${gender}`;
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

export interface Start {
  /** Whether the settings came from a link in the page's address (which is then rewritten in its one form). */
  fromLink: boolean;
  /** Why the link in the page's address can't be used, if it can't. */
  linkError: string | null;
}

export function startApp(root: HTMLElement, res: Resources, initial: Spec, firstSeries: Series, start: Start): void {
  /** The settings: always checked. */
  let spec: Spec = readSpec(initial, res.clubs);
  /** What the chart shows: the settings, or a checked copy while a picker, slider or the title is moving. */
  let live: Spec = spec;
  let series = firstSeries;
  /** For each club whose colours were just reset to its current ones, its colours before: for Undo. */
  const undo = new Map<string, SpecColours>();

  const clubName = (code: string) => res.clubs[code]?.name ?? code;

  // The site's bar (overrides/partials/header.html): on a phone, out of sight
  // until the chart's menu button opens it. Its menu button opens the site's
  // navigation, which the open bar would cover: so it closes first.
  const bar = document.getElementById("obc-bar");
  document.getElementById("__drawer")?.addEventListener("change", (e) => {
    if ((e.target as HTMLInputElement).checked && bar?.matches(":popover-open")) bar.hidePopover();
  });

  // The chart, and the sidebar's three sections of settings, its buttons and messages.
  const stage = makeStage(bar);
  const what = h("div", { class: "obc-section-body" });
  const look = h("div", { class: "obc-section-body" });
  const status = h("p", { class: "obc-status", role: "status" });
  const announcer = h("p", { class: "obc-announce", role: "status" });
  const error = h("p", { class: "obc-error", role: "alert" });

  // --- Changing the settings ---------------------------------------------

  /**
   * The settings with a change made, checked; or null, with the reason shown
   * (in `shownIn`, or the error under the buttons), if they can't be used.
   */
  function checked(edit: (s: Spec) => void, shownIn: HTMLElement = error): Spec | null {
    const candidate = structuredClone(spec);
    edit(candidate);
    try {
      const ok = readSpec(candidate, res.clubs);
      shownIn.textContent = "";
      return ok;
    } catch (e) {
      shownIn.textContent = e instanceof SpecError ? e.message : String(e);
      return null;
    }
  }

  /** Make a change: check it, and if it can be used, keep it and redraw. Returns whether it was kept. */
  function change(edit: (s: Spec) => void, shownIn?: HTMLElement): boolean {
    const next = checked(edit, shownIn);
    if (!next) {
      // Show the settings as they are, not whatever was being tried.
      if (live !== spec) {
        live = spec;
        update();
      }
      return false;
    }
    spec = live = next;
    update();
    writeAddress();
    return true;
  }

  // --- The page's address ------------------------------------------------
  //
  // After the "#": the settings, as a link, rewritten on every change (never
  // on a change still being made), without adding to the browser's history,
  // so Back leaves the page. A link pasted into the address bar of this page
  // (or Back and Forward between such links) loads its settings.

  /** The link last written, so the address is only written when it changes. */
  let written = "";

  function writeAddress() {
    const link = specLink(spec);
    linkBox.hidden = true;
    if (link === written) return;
    written = link;
    history.replaceState(history.state, "", `#${link}`);
  }

  /** What to say when a link can't be used. */
  const linkProblem = (reason: string) => `This link's settings can't be used: ${reason}. The chart is as it was.`;

  window.addEventListener("hashchange", async () => {
    let loaded: Spec | null;
    try {
      loaded = readLink(location.hash, res.clubs);
    } catch (e) {
      if (!(e instanceof SpecError)) throw e;
      error.textContent = linkProblem(e.reason);
      return;
    }
    // Not settings: an ordinary anchor, for the browser.
    if (!loaded) return;
    error.textContent = "";
    if (await load(loaded)) status.textContent = "Settings loaded from the link.";
  });

  /** Show a change while it's being made (a picker or slider moving, the title being typed), without keeping it. */
  function preview(edit: (s: Spec) => void, shownIn?: HTMLElement): void {
    const next = checked(edit, shownIn);
    if (next) {
      live = next;
      update();
    }
  }

  // --- What to chart -----------------------------------------------------

  // A setting's "i" button, opening more about it beside the sidebar; and a
  // label with its button (beside it: a button in a label would work the
  // label's control).
  const info = (topic: HelpTopic) => infoButton(topic, () => root.querySelector<HTMLElement>(".obc-sidebar")!);
  const labelled = (label: HTMLElement, topic: HelpTopic) => h("span", { class: "obc-label" }, label, info(topic));

  const radios = <T extends string>(legend: string, name: string, options: Record<T, string>, get: () => T, set: (v: T) => void, topic: HelpTopic) => {
    const choices = h("div", { class: "obc-options" });
    for (const [value, label] of Object.entries(options) as [T, string][]) {
      const id = `obc-${name}-${value}`;
      const input = h("input", { type: "radio", id, name: `obc-${name}`, value, onchange: () => set(value) });
      choices.append(h("div", { class: "obc-option" }, input, h("label", { for: id }, label)));
      input.checked = get() === value;
    }
    return h("fieldset", { class: "obc-choice" }, h("legend", {}, legend, info(topic)), choices);
  };

  // `name`, if given, is what screen readers hear, where the label shown is
  // short (and starts it): "From" shown, "From division" heard.
  const select = <T extends string | number>(key: string, label: string, options: [T, string][], value: T, onChange: (v: T) => void,
    { topic, name }: { topic?: HelpTopic; name?: string } = {}) => {
    const id = `obc-${key}`;
    const el = h("select", { id, "aria-label": name, onchange: () => onChange(options[el.selectedIndex][0]) });
    for (const [v, text] of options) el.append(h("option", { value: String(v) }, text));
    el.selectedIndex = Math.max(0, options.findIndex(([v]) => v === value));
    const shown = h("label", { for: id }, label);
    return { field: h("div", { class: "obc-field" }, topic ? labelled(shown, topic) : shown, el), el };
  };

  const eventChoice = radios("Event", "event", EVENT_NAMES, () => EVENTS[spec.event].event,
    (v) => changeEvent(chartEvent(v, EVENTS[spec.event].gender)), "event");
  const genderChoice = radios("Crews", "gender", GENDER_NAMES, () => EVENTS[spec.event].gender,
    (v) => changeEvent(chartEvent(EVENTS[spec.event].event, v)), "crews");
  const yearsBox = h("div", { class: "obc-pair" });
  const divisionsBox = h("div", { class: "obc-divisions" });
  const filterId = uid("filter");
  const filter = h("input", { type: "search", id: filterId, autocomplete: "off", oninput: () => applyFilter() });
  const clubList = h("ul", { class: "obc-clubs" });
  // How many clubs are highlighted, and a button to highlight none.
  const highlighted = h("p", { class: "obc-hint", role: "status" });
  const clearClubs = h("button", { type: "button", id: "obc-clear-clubs", class: "md-button obc-small-button",
    "aria-label": "Clear the highlighted clubs", onclick: () => {
      if (!change((s) => { s.highlight = {}; s.colours = {}; })) return;
      undo.clear();
      clubsControls();
      // The button is now disabled: carry on from the search.
      filter.focus();
    } }, "Clear");
  const clubs = h("div", { class: "obc-section-body" },
    h("div", { class: "obc-field" }, h("label", { for: filterId }, "Find a club"), filter),
    h("div", { class: "obc-clubs-head" }, h("span", { class: "obc-label" }, highlighted, info("clubs")), clearClubs),
    clubList,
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
      if (change((s) => { s.years = ordered(opts[from.el.selectedIndex][0], opts[to.el.selectedIndex][0]); })) rangeChanged();
    };
    const from = select("from", "From", opts, spec.years[0], changed);
    const to = select("to", "To", opts, spec.years[1], changed);
    keepingFocus(() => yearsBox.replaceChildren(h("fieldset", { class: "obc-choice" }, h("legend", {}, "Years", info("years")), h("div", { class: "obc-row" }, from.field, to.field))));
  }

  function divisionsControls() {
    keepingFocus(buildDivisions);
  }

  function buildDivisions() {
    const most = Math.max(1, ...racedIn(series, spec.years).map((y) => y.divisions?.length ?? 1));
    const opts = Array.from({ length: most }, (_, i): [number, string] => [i + 1, NUMERALS[i] ?? String(i + 1)]);
    const range = spec.divisions === "all" ? [1, most] : spec.divisions;
    const allId = "obc-all-divisions";
    const all = h("input", { type: "checkbox", id: allId, onchange: () => {
      change((s) => { s.divisions = all.checked ? "all" : [1, most]; });
      divisionsControls();
    } });
    all.checked = spec.divisions === "all";
    const changed = () => change((s) => { s.divisions = ordered(first.el.selectedIndex + 1, last.el.selectedIndex + 1); });
    const first = select("from-division", "From", opts, range[0], changed, { name: "From division" });
    const last = select("to-division", "To", opts, Math.min(range[1], most), changed, { name: "To division" });
    first.el.disabled = last.el.disabled = all.checked;
    divisionsBox.replaceChildren(h("fieldset", { class: "obc-choice" },
      h("legend", {}, "Divisions", info("divisions")),
      h("div", { class: "obc-option" }, all, h("label", { for: allId }, "All divisions")),
      h("div", { class: "obc-row" }, first.field, last.field),
    ));
  }

  function clubsControls() {
    keepingFocus(buildClubs);
  }

  function buildClubs() {
    const available = clubsIn(series, spec.years);
    const codes = [...available.keys()].sort((a, b) => clubName(a).localeCompare(clubName(b)));
    const count = Object.keys(spec.highlight).length;
    highlighted.textContent = count === 0 ? "No clubs highlighted." : count === 1 ? "1 club highlighted." : `${count} clubs highlighted.`;
    clearClubs.disabled = count === 0;
    clubList.replaceChildren();
    for (const code of codes) {
      const numbers = available.get(code)!;
      const chosen = spec.highlight[code];
      const id = `obc-club-${code}`;
      const box = h("input", { type: "checkbox", id, onchange: () => {
        // A club highlighted gets its current colours; one no longer highlighted loses them.
        change((s) => {
          if (box.checked) s.highlight[code] = [numbers.includes(1) ? 1 : numbers[0]];
          else delete s.highlight[code];
        });
        undo.delete(code);
        clubsControls();
      } });
      box.checked = chosen !== undefined;
      const item = h("li", { "data-name": clubName(code).toLowerCase() }, h("div", { class: "obc-option" }, box, h("label", { for: id }, clubName(code))));
      if (chosen) {
        const crews = h("fieldset", { class: "obc-crews" }, h("legend", {}, `${clubName(code)}'s crews`));
        for (const n of numbers) {
          const cid = `obc-crew-${code}-${n}`;
          const c = h("input", { type: "checkbox", id: cid, onchange: () => {
            change((s) => {
              const set = new Set(s.highlight[code]);
              if (c.checked) set.add(n);
              else set.delete(n);
              s.highlight[code] = [...set];
            });
            // With none of its crews left, the club isn't highlighted: carry on from it.
            if (!spec.highlight[code]) {
              undo.delete(code);
              clubsControls();
              document.getElementById(id)?.focus();
            }
          } });
          c.checked = chosen.includes(n);
          crews.append(h("div", { class: "obc-option" }, c, h("label", { for: cid }, ordinal(n))));
        }
        // A club highlighted: its crews, then its colours, joined to it by a line.
        item.append(h("div", { class: "obc-club-detail" }, crews, coloursFor(code)));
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

  // --- How it looks ------------------------------------------------------

  const paperBox = h("div");
  const sizesBox = h("div");
  const fontBox = h("div");
  const titleId = uid("title");
  const titleError = h("p", { id: uid("error"), class: "obc-error", role: "alert" });
  const setTitle = (s: Spec) => { s.title = title.value; };
  const title = h("input", {
    type: "text", id: titleId, "aria-describedby": titleError.id,
    oninput: () => preview(setTitle, titleError),
    // On leaving the field or pressing Enter: tidied (trimmed), or refused.
    onchange: () => {
      if (change(setTitle, titleError)) title.value = spec.title ?? "";
    },
  });
  const option = (key: "yearGaps" | "verticalGridlines" | "horizontalGridlines" | "shadePlaces", label: string) => {
    const id = uid(key);
    const box = h("input", { type: "checkbox", id, onchange: () => change((s) => { s[key] = box.checked; }) });
    const field = h("div", {}, h("div", { class: "obc-option" }, box, h("label", { for: id }, label), info(key)));
    return { key, box, field };
  };
  const options = [
    option("yearGaps", "Gap between years"),
    option("verticalGridlines", "Show vertical gridlines"),
    option("horizontalGridlines", "Show horizontal gridlines"),
    option("shadePlaces", "Shade alternate places"),
  ];
  look.append(
    paperBox,
    sizesBox,
    fontBox,
    h("div", { class: "obc-field" }, labelled(h("label", { for: titleId }, "Title"), "title"), title, titleError),
    ...options.map((o) => o.field),
  );

  /** A slider for one of the two sizes, showing its value, with a button back to normal. */
  function scaleControl(key: "textScale" | "lineScale", label: string) {
    const id = `obc-${key}`;
    const shown = h("output", { for: id, class: "obc-scale-value" });
    const percent = (v: number) => `${Math.round(v * 100)}%`;
    const set = (s: Spec) => { s[key] = Number(slider.value); };
    const slider = h("input", {
      type: "range", id, min: SCALE.min, max: SCALE.max, step: SCALE.step, value: spec[key],
      oninput: () => {
        shown.textContent = percent(Number(slider.value));
        slider.setAttribute("aria-valuetext", shown.textContent);
        preview(set);
      },
      onchange: () => change(set),
    });
    slider.setAttribute("aria-valuetext", percent(spec[key]));
    shown.textContent = percent(spec[key]);
    // "Reset" on screen, the same width for both, so the sliders line up.
    const reset = h("button", { type: "button", id: `${id}-normal`, class: "md-button obc-small-button",
      "aria-label": `Reset ${label.toLowerCase()}`, onclick: () => {
        change((s) => { s[key] = 1; });
        lookControls();
      } }, "Reset");
    return h("div", { class: "obc-field" },
      labelled(h("label", { for: id }, label), key),
      h("div", { class: "obc-scale" }, slider, shown, reset));
  }

  function lookControls() {
    keepingFocus(buildLook);
  }

  function buildLook() {
    const size = select("paper", "Paper size", PAPER_SIZES.map((s): [PaperSize, string] => [s, s]), spec.paper,
      (v) => change((s) => { s.paper = v; }), { topic: "paper" });
    const orientation = radios("Orientation", "orientation",
      Object.fromEntries(ORIENTATIONS.map((o) => [o, o[0].toUpperCase() + o.slice(1)])) as Record<Spec["orientation"], string>,
      () => spec.orientation, (v) => change((s) => { s.orientation = v; }), "orientation");
    paperBox.replaceChildren(size.field, orientation);
    sizesBox.replaceChildren(scaleControl("textScale", "Text size"), scaleControl("lineScale", "Line width"));
    const font = select("font", "Font", Object.entries(FONT_NAMES) as [FontName, string][], spec.font, (v) => change((s) => { s.font = v; }),
      { topic: "font" });
    fontBox.replaceChildren(font.field);
    title.value = spec.title ?? "";
    title.placeholder = defaultTitle(spec);
    titleError.textContent = "";
    for (const o of options) o.box.checked = spec[o.key];
  }

  /** A highlighted club's colours, under its crews in the list of clubs. */
  function coloursFor(code: string): HTMLElement {
    {
      const c = fullColours(spec.colours[code]);
      const set = h("fieldset", { class: "obc-club-colours" }, h("legend", {}, `${clubName(code)}'s colours`));
      const row = h("div", { class: "obc-row" });
      const note = h("p", { class: "obc-hint" });
      const paleNote = () => {
        note.textContent = isPale(`#${fullColours(live.colours[code] ?? c).middle}`)
          ? "The middle colour is pale, so on white paper the line shows mostly by its edges."
          : "";
      };
      for (const [part, label] of PARTS) {
        const id = `obc-colour-${code}-${part}`;
        const setPart = (s: Spec) => { s.colours[code] = { ...fullColours(s.colours[code]), [part]: input.value.slice(1).toUpperCase() }; };
        const input = h("input", { type: "color", id, value: `#${c[part]}`.toLowerCase(),
          oninput: () => { preview(setPart); paleNote(); },
          // Letting go of the picker: one change, which ends any Undo for the club.
          onchange: () => {
            change(setPart);
            undo.delete(code);
            clubsControls();
          },
        });
        row.append(h("div", { class: "obc-colour" }, h("label", { for: id }, label), input));
      }
      paleNote();
      set.append(row, note);
      // Beside the pickers: "Reset" to the club's current colours where they
      // differ, then "Undo" to take that back. Screen readers hear which club's.
      const current = clubColours(res.clubs, code);
      const before = undo.get(code);
      const button = (id: string, text: string, label: string, onclick: () => void) =>
        row.append(h("button", { type: "button", id, class: "md-button obc-small-button", "aria-label": label, onclick }, text));
      if (before) {
        button(`obc-undo-${code}`, "Undo", `Undo resetting ${clubName(code)}'s colours`, () => {
          change((s) => { s.colours[code] = before; });
          undo.delete(code);
          clubsControls();
          document.getElementById(`obc-current-${code}`)?.focus();
          status.textContent = `${clubName(code)}'s colours are back as they were.`;
        });
      } else if (!sameColours(c, current)) {
        button(`obc-current-${code}`, "Reset", `Reset ${clubName(code)}'s colours`, () => {
          const was = spec.colours[code];
          if (!change((s) => { s.colours[code] = current; })) return;
          undo.set(code, was);
          clubsControls();
          document.getElementById(`obc-undo-${code}`)?.focus();
          status.textContent = `${clubName(code)}'s colours reset to its current colours.`;
        });
      }
      return set;
    }
  }

  // --- Files -------------------------------------------------------------

  const fileId = uid("settings-file");
  const fileInput = h("input", { type: "file", id: fileId, accept: ".json,application/json", class: "obc-file", onchange: async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    try {
      const loaded = parseSpec(await file.text(), res.clubs);
      error.textContent = "";
      if (await load(loaded)) status.textContent = `Settings loaded from ${file.name}.`;
    } catch (e) {
      error.textContent = e instanceof SpecError ? e.message : `${file.name} couldn't be read.`;
    }
  } });
  const name = () => fileName(spec.title ?? defaultTitle(spec));
  // The downloads are drawn from the settings when pressed, never from a
  // change still being made (pressing a button ends one: leaving the title
  // field or letting go of a slider comes first).
  const drawn = (): Scene | null => {
    try {
      return chart(series, res.clubs, spec, res.fonts[spec.font], Object.values(res.fonts));
    } catch {
      return null;
    }
  };
  // The PDF is for printing (and what most people want); the SVG is the same
  // drawing, for editing or for the web.
  const downloadPdf = h("button", { type: "button", class: "md-button", onclick: async () => {
    const [made, file] = [drawn(), name()];
    if (!made) return;
    try {
      error.textContent = "";
      download(`${file}.pdf`, "application/pdf", await toPdf(made, { srgb: await res.srgb() }));
    } catch (e) {
      error.textContent = `The PDF couldn't be made (${e instanceof Error ? e.message : e}). Please try again, or download the SVG.`;
    }
  } }, icon("pdf"), "Download PDF");
  const downloadSvg = h("button", { type: "button", class: "md-button", onclick: () => {
    const made = drawn();
    if (made) download(`${name()}.svg`, "image/svg+xml", toSvg(made));
  } }, icon("image"), "Download SVG");
  // A link to the chart, made from the settings (not read from the address
  // bar, so always right). Where the clipboard can't be written to, the link
  // is shown, selected, to copy by hand.
  const linkId = uid("link");
  const linkField = h("input", { type: "text", id: linkId, readonly: true, class: "obc-link-field" });
  const linkBox = h("div", { class: "obc-field obc-link", hidden: true }, h("label", { for: linkId }, "Link to this chart"), linkField);
  const copyLink = h("button", { type: "button", class: "md-button", onclick: async () => {
    const url = `${location.origin}${location.pathname}#${specLink(spec)}`;
    try {
      await navigator.clipboard.writeText(url);
      linkBox.hidden = true;
      status.textContent = "Link copied.";
    } catch {
      linkField.value = url;
      linkBox.hidden = false;
      linkField.focus();
      linkField.select();
      status.textContent = "The link couldn't be copied for you: it is selected, to copy.";
    }
  } }, icon("link"), "Copy link");
  // The chart on one line, its settings on the next.
  const actions = h("div", { class: "obc-actions" },
    h("div", { class: "obc-actions-row" }, downloadPdf, downloadSvg),
    h("div", { class: "obc-actions-row" },
      copyLink,
      h("button", { type: "button", class: "md-button", onclick: () => {
        download(`${name()}.json`, "application/json", specFile(spec));
      } }, icon("download"), "Save settings"),
      h("label", { for: fileId, class: "md-button obc-file-label" }, icon("upload"), "Load settings"), fileInput,
    ),
    linkBox,
    error,
  );

  // --- Preview -----------------------------------------------------------

  let pending = 0;
  function update() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(draw);
  }

  let announce = 0;
  function draw() {
    const shown = live;
    title.placeholder = defaultTitle(shown);
    const chartName = shown.title ?? defaultTitle(shown);
    let drew = false;
    try {
      const made = chart(series, res.clubs, shown, res.fonts[shown.font], Object.values(res.fonts));
      const holder = document.createElement("div");
      holder.innerHTML = toSvg(made);
      // Shown in the units it was laid out in, whatever the paper: the stage scales it.
      stage.show(holder.firstElementChild as SVGSVGElement, made.width, made.height);
      drew = true;
      downloadPdf.disabled = downloadSvg.disabled = false;
    } catch {
      stage.empty(`There are no results between ${shown.years[0]} and ${shown.years[1]}: choose other years.`);
      downloadPdf.disabled = downloadSvg.disabled = true;
    }
    // Announce the result once the changes stop, not on every keystroke.
    clearTimeout(announce);
    // Heard, not shown (the chart shows it); a message about the last thing
    // done (such as "Link copied.") goes once the chart changes.
    announce = window.setTimeout(() => {
      status.textContent = "";
      announcer.textContent = drew ? `Chart updated: ${chartName}.` : "No chart: no results in those years.";
    }, 800);
  }

  // --- Putting it together -----------------------------------------------

  // Results load as they're needed, so two loads can overlap: only the latest counts.
  let loading = 0;
  async function seriesFor(event: ChartEvent): Promise<Series | null> {
    const ticket = ++loading;
    const { event: e, gender } = EVENTS[event];
    const got = await res.series(e, gender);
    return ticket === loading ? got : null;
  }

  async function changeEvent(event: ChartEvent) {
    const next = await seriesFor(event);
    if (!next) return;
    const all = next.years.map((y) => y.year);
    const [lo, hi] = [Math.min(...all), Math.max(...all)];
    const clamp = (y: number) => Math.min(Math.max(y, lo), hi);
    const was = series;
    series = next;
    if (!change((s) => { s.event = event; s.years = [clamp(s.years[0]), clamp(s.years[1])]; })) {
      series = was;
      rebuild();
      return;
    }
    rangeChanged();
    yearsControls();
  }

  /**
   * Settings from a file or a link (checked already): their results, then
   * everything shown afresh, and the address in its one form. Returns
   * whether they were loaded (not overtaken by a later load).
   */
  async function load(loaded: Spec): Promise<boolean> {
    const next = await seriesFor(loaded.event);
    if (!next) return false;
    series = next;
    spec = live = loaded;
    undo.clear();
    rebuild();
    writeAddress();
    return true;
  }

  function rangeChanged() {
    divisionsControls();
    clubsControls();
  }

  function rebuild() {
    eventChoice.querySelectorAll("input").forEach((i) => { i.checked = i.value === EVENTS[spec.event].event; });
    genderChoice.querySelectorAll("input").forEach((i) => { i.checked = i.value === EVENTS[spec.event].gender; });
    yearsControls();
    lookControls();
    rangeChanged();
    update();
  }

  // The workspace: the chart, and beside it the settings, in sections that
  // open and close, over the buttons. One section is open at a time
  // (opening one closes the other: details elements sharing a name), and
  // "What to chart" to start.
  const section = (heading: string, open: boolean, body: HTMLElement) =>
    h("details", { class: "obc-section", name: "obc-section", open }, h("summary", {}, heading), body);
  root.replaceChildren(
    h("div", { class: "obc-workspace" },
      stage.element,
      h("aside", { class: "obc-sidebar", "aria-label": "Settings" },
        h("div", { class: "obc-sections" },
          section("What to chart", true, what),
          section("How it looks", false, look),
          section("Clubs to highlight", false, clubs),
        ),
        h("div", { class: "obc-sidebar-foot" }, actions, status, announcer),
      ),
    ),
  );
  rebuild();
  // A link opened: the address in its one form. A broken one: why, over the
  // starting chart, with the address left as it is so it can be put right.
  if (start.fromLink) writeAddress();
  if (start.linkError) error.textContent = `This link's settings can't be used: ${start.linkError}. This is the starting chart instead.`;
}
