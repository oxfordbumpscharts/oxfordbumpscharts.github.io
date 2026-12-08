import { describe, expect, it } from "vitest";
import { SpecError, defaultSpec, parseSpec } from "../src/spec.ts";
import { fileName } from "../src/web/app.ts";

describe("parseSpec", () => {
  it("reads back a spec as the app saves it", () => {
    const spec = defaultSpec(2026);
    spec.highlight = { lady: [1, 2], trin: [1] };
    spec.colours = { lina: { main: "#F2BF05" } };
    expect(parseSpec(JSON.stringify(spec))).toEqual(spec);
  });

  it("fills in page settings left out", () => {
    const spec = parseSpec(JSON.stringify({
      version: 1, chart: { event: "torpids", gender: "men", years: [2000, 2009], divisions: [1, 4] },
    }));
    expect(spec.page).toEqual({ size: "A3", orientation: "landscape", title: null, font: "noto-sans", textAndLines: "standard", verticalGridlines: false, horizontalGridlines: false, placeShading: false, yearLinks: true });
    expect(spec.highlight).toEqual({});
  });

  it("sorts crew numbers and drops repeats", () => {
    const spec = parseSpec(JSON.stringify({ ...defaultSpec(2026), highlight: { lady: [3, 1, 3] } }));
    expect(spec.highlight.lady).toEqual([1, 3]);
  });

  it.each([
    ["not JSON", "{", /isn't JSON/],
    ["another version", JSON.stringify({ ...defaultSpec(2026), version: 2 }), /version 2/],
    ["an unknown event", JSON.stringify({ ...defaultSpec(2026), chart: { ...defaultSpec(2026).chart, event: "regatta" } }), /event/],
    ["years the wrong way round", JSON.stringify({ ...defaultSpec(2026), chart: { ...defaultSpec(2026).chart, years: [2020, 2010] } }), /years/],
    ["a colour that isn't one", JSON.stringify({ ...defaultSpec(2026), colours: { lady: { main: "blue" } } }), /colour for lady/],
    ["an unknown size of text and lines", JSON.stringify({ ...defaultSpec(2026), page: { ...defaultSpec(2026).page, textAndLines: "huge" } }), /text and lines/],
    ["an unknown font", JSON.stringify({ ...defaultSpec(2026), page: { ...defaultSpec(2026).page, font: "comic" } }), /font/],
  ])("refuses %s, saying why", (_, text, message) => {
    expect(() => parseSpec(text)).toThrow(SpecError);
    expect(() => parseSpec(text)).toThrow(message);
  });
});

describe("fileName", () => {
  it("makes a file name from a chart's title", () => {
    expect(fileName("Summer Eights, Women, 2017 to 2026")).toBe("summer-eights-women-2017-to-2026");
    expect(fileName("St Hilda's: 1990s!")).toBe("st-hilda-s-1990s");
    expect(fileName("!!!")).toBe("bumps-chart");
  });
});
