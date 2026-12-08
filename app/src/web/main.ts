// The chart maker's entry point, bundled into docs/assets/app.js: loads the
// fonts and data (from this site only), reads any settings in the page's
// address, then starts the app in #obc-app with them.

import { parse } from "opentype.js";
import type { Clubs, Event, Gender, Series } from "../data.ts";
import { type ChartEvent, EVENTS, type Spec, SpecError, defaultSpec, readLink } from "../spec.ts";
import type { FontPair } from "../text.ts";
import { keepAnchorsInPage } from "./anchors.ts";
import { startApp } from "./app.ts";

// Files are found relative to this script (assets/app.js).
const asset = (path: string) => new URL(path, import.meta.url);

async function font(file: string) {
  const res = await fetch(asset(`chart-fonts/${file}`));
  if (!res.ok) throw new Error(`couldn't load ${file}`);
  return parse(await res.arrayBuffer());
}

async function json<T>(path: string): Promise<T> {
  const res = await fetch(asset(path));
  if (!res.ok) throw new Error(`couldn't load ${path}`);
  return res.json() as Promise<T>;
}

const seriesCache = new Map<string, Promise<Series>>();
function series(event: Event, gender: Gender): Promise<Series> {
  const key = `${event}-${gender}`;
  if (!seriesCache.has(key)) seriesCache.set(key, json<Series>(`../data/${key}.json`));
  return seriesCache.get(key)!;
}

/**
 * The event a link names, read without the clubs, so its results can be
 * fetched while they load; the starting event if there's no link (or it
 * doesn't name a known event, when it will be refused once read).
 */
function linkedEvent(hash: string): ChartEvent {
  let text = hash;
  try {
    while (/%[0-9A-Fa-f]{2}/.test(text)) text = decodeURIComponent(text);
  } catch {
    // Read what there is: a link that can't be decoded is reported once the clubs are in.
  }
  const m = /(?:^#?|,)event:([a-z-]+)/.exec(text);
  return m && m[1] in EVENTS ? (m[1] as ChartEvent) : "eights-women";
}

let srgbLoad: Promise<Uint8Array> | null = null;
function srgb(): Promise<Uint8Array> {
  srgbLoad ??= fetch(asset("colour/sRGB2014.icc")).then(async (res) => {
    if (!res.ok) throw new Error("couldn't load the colour profile");
    return new Uint8Array(await res.arrayBuffer());
  });
  // Let a failed load be tried again.
  srgbLoad.catch(() => { srgbLoad = null; });
  return srgbLoad;
}

async function main() {
  const root = document.getElementById("obc-app");
  if (!root) return;
  keepAnchorsInPage();
  try {
    // The results for the event a link names, fetched alongside the clubs and
    // fonts (the link can only be checked once the clubs are in); with no
    // link, the starting event's.
    const named = linkedEvent(location.hash);
    const first = series(EVENTS[named].event, EVENTS[named].gender);
    const [clubs, sansR, sansB, serifR, serifB] = await Promise.all([
      json<Clubs>("../data/clubs.json"),
      font("NotoSans-Regular.ttf"), font("NotoSans-Bold.ttf"),
      font("NotoSerif-Regular.ttf"), font("NotoSerif-Bold.ttf"),
    ]);
    const fonts: Record<string, FontPair> = {
      "noto-sans": { regular: sansR, bold: sansB },
      "noto-serif": { regular: serifR, bold: serifB },
    };
    let linked: Spec | null = null;
    let linkError: string | null = null;
    try {
      linked = readLink(location.hash, clubs);
    } catch (e) {
      if (!(e instanceof SpecError)) throw e;
      linkError = e.reason;
    }
    if (linked) {
      const { event, gender } = EVENTS[linked.event];
      startApp(root, { clubs, fonts, series, srgb }, linked, await series(event, gender), { fromLink: true, linkError });
    } else {
      // The starting chart: the last ten years of women's Eights.
      const women = await series("eights", "women");
      const last = Math.max(...women.years.filter((y) => "crews" in y).map((y) => y.year));
      startApp(root, { clubs, fonts, series, srgb }, defaultSpec(last), women, { fromLink: false, linkError });
    }
    first.catch(() => {});
  } catch (e) {
    root.textContent = `The chart maker couldn't start (${e instanceof Error ? e.message : e}). Please reload the page.`;
  }
}

main();
