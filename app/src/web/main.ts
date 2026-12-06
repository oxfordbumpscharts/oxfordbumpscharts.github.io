// The chart maker's entry point, bundled into docs/assets/app.js: loads the
// fonts and data (from this site only), then starts the app in #obc-app.

import { parse } from "opentype.js";
import type { Clubs, Event, Gender, Series } from "../data.ts";
import { defaultSpec } from "../spec.ts";
import type { FontPair } from "../text.ts";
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
  try {
    const [clubs, sansR, sansB, serifR, serifB, women] = await Promise.all([
      json<Clubs>("../data/clubs.json"),
      font("NotoSans-Regular.ttf"), font("NotoSans-Bold.ttf"),
      font("NotoSerif-Regular.ttf"), font("NotoSerif-Bold.ttf"),
      series("eights", "women"),
    ]);
    const fonts: Record<string, FontPair> = {
      "noto-sans": { regular: sansR, bold: sansB },
      "noto-serif": { regular: serifR, bold: serifB },
    };
    const last = Math.max(...women.years.filter((y) => "crews" in y).map((y) => y.year));
    startApp(root, { clubs, fonts, series, srgb }, defaultSpec(last), women);
  } catch (e) {
    root.textContent = `The chart maker couldn't start (${e instanceof Error ? e.message : e}). Please reload the page.`;
  }
}

main();
