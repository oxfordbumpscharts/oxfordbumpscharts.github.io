import { describe, expect, it } from "vitest";
import {
  DEFAULTS, EVENTS, FONT_NAMES, KEYS, ORIENTATIONS, PAPER_SIZES, SCALE, type Spec, SpecError, VERSION,
  clubColours, defaultSpec, fullColours, parseSpec, readLink, readSpec, specFile, specLink, writeSpec,
} from "../src/spec.ts";
import { fileName } from "../src/web/app.ts";
import { clubs } from "./fixtures.ts";

/** Settings as a link or a file might give them: only the event and years, unless more are given. */
const given = (more: Record<string, unknown> = {}) => ({ event: "eights-women", years: [2017, 2026], version: 1, ...more });
const read = (more: Record<string, unknown> = {}) => readSpec(given(more), clubs);

describe("the settings format", () => {
  // Version 1, frozen: once the site launches, this never changes. If this
  // test fails, the format has changed: bump VERSION, add an upgrade step in
  // UPGRADES that carries version 1 settings forward (writing in any old
  // default they left out), and freeze the new version here alongside.
  const V1 = {
    keys: [
      "event", "years", "divisions", "highlight", "colours", "paper", "orientation", "title", "font",
      "textScale", "lineScale", "verticalGridlines", "horizontalGridlines", "shadePlaces", "yearGaps", "version",
    ],
    defaults: {
      divisions: "all", highlight: {}, colours: {}, paper: "A3", orientation: "landscape", title: null, font: "noto-sans",
      textScale: 1, lineScale: 1, verticalGridlines: false, horizontalGridlines: false, shadePlaces: false, yearGaps: true,
    },
    events: ["eights-women", "eights-men", "torpids-women", "torpids-men"],
    papers: ["A4", "A3", "A2", "A1", "A0"],
    orientations: ["landscape", "portrait"],
    fonts: ["noto-sans", "noto-serif"],
    scale: { min: 0.5, max: 2, step: 0.05 },
  };

  it("is still version 1's, so settings made by this site mean what they did", () => {
    expect(VERSION).toBe(1);
    expect([...KEYS]).toEqual(V1.keys);
    expect(DEFAULTS).toEqual(V1.defaults);
    expect(Object.keys(EVENTS).sort()).toEqual([...V1.events].sort());
    expect([...PAPER_SIZES].sort()).toEqual([...V1.papers].sort());
    expect([...ORIENTATIONS].sort()).toEqual([...V1.orientations].sort());
    expect(Object.keys(FONT_NAMES).sort()).toEqual([...V1.fonts].sort());
    expect(SCALE).toEqual(V1.scale);
  });

  it("fills in a colour's edges as version 1 does: edge 1 from the middle, edge 2 from edge 1", () => {
    expect(fullColours({ middle: "111111" })).toEqual({ middle: "111111", edge1: "111111", edge2: "111111" });
    expect(fullColours({ middle: "111111", edge1: "222222" })).toEqual({ middle: "111111", edge1: "222222", edge2: "222222" });
    expect(fullColours({ middle: "111111", edge2: "333333" })).toEqual({ middle: "111111", edge1: "111111", edge2: "333333" });
  });

  it("gives settings left out their defaults", () => {
    expect(read()).toEqual({ ...given(), ...DEFAULTS });
  });

  it("starts the app with the last ten years of women's Eights", () => {
    expect(readSpec(defaultSpec(2026), clubs)).toEqual(read());
  });
});

describe("files and links", () => {
  const chosen = read({
    highlight: { lady: [1, 2], lina: [1] },
    colours: { lina: { middle: "F2BF05", edge1: "000000" }, lady2: { middle: "FFFFFF" } },
    paper: "A1", title: "LMH: 1st & 2nd", textScale: 1.25,
  });

  it("writes every setting in a file, keys in order and version last, and every colour in full", () => {
    const file = JSON.parse(specFile(chosen));
    expect(Object.keys(file)).toEqual(KEYS);
    expect(file.colours).toEqual({
      lady: { middle: "002147", edge1: "FEF200", edge2: "FEF200" },
      lady2: { middle: "FFFFFF", edge1: "FFFFFF", edge2: "FFFFFF" },
      lina: { middle: "F2BF05", edge1: "000000", edge2: "000000" },
    });
    expect(specFile(chosen)).toMatch(/"version": 1\n}\n$/);
  });

  it("leaves defaults out of a link, but never the event, years or version, and shortens colours", () => {
    const link = writeSpec(chosen, "link");
    expect(Object.keys(link)).toEqual(["event", "years", "highlight", "colours", "paper", "title", "textScale", "version"]);
    expect(link.colours).toEqual({ lady: { middle: "002147", edge1: "FEF200" }, lady2: { middle: "FFFFFF" }, lina: { middle: "F2BF05", edge1: "000000" } });
    expect(Object.keys(writeSpec(read(), "link"))).toEqual(["event", "years", "version"]);
  });

  it("read back to the same settings, either way", () => {
    expect(parseSpec(specFile(chosen), clubs)).toEqual(chosen);
    expect(readSpec(writeSpec(chosen, "link"), clubs)).toEqual(chosen);
    expect(writeSpec(parseSpec(specFile(chosen), clubs), "link")).toEqual(writeSpec(chosen, "link"));
  });
});

describe("links", () => {
  const typical = read({ divisions: [1, 4], highlight: { lady: [1], lina: [1], trin: [1] } });

  it("read as the plan's example, and end with the version", () => {
    expect(specLink(typical)).toBe(
      "event:eights-women,years:!(2017,2026),divisions:!(1,4),highlight:(lady:!(1),lina:!(1),trin:!(1))," +
      "colours:(lady:(middle:'002147',edge1:FEF200),lina:(middle:F2BF05,edge1:'000000'),trin:(middle:'002147',edge1:FFFFFF)),version:1");
    expect(specLink(read())).toBe("event:eights-women,years:!(2017,2026),version:1");
  });

  it.each([
    ["the starting chart", read()],
    ["the typical chart", typical],
    ["every setting changed", read({
      event: "torpids-men", years: [1990, 1999], divisions: [2, 3], highlight: { "bras+chri": [1], lady: [1, 2] },
      colours: { lady: { middle: "123456", edge1: "ABCDEF", edge2: "000000" }, lady2: { middle: "FFFFFF" } },
      paper: "A0", orientation: "portrait", title: "Ours: 1st & 2nd (it's !great) - \"Ünïcödé\" <ok>", font: "noto-serif",
      textScale: 0.5, lineScale: 2, verticalGridlines: true, horizontalGridlines: true, shadePlaces: true, yearGaps: false,
    })],
  ])("round-trip %s", (_, s) => {
    const link = specLink(s);
    expect(readLink(link, clubs)).toEqual(s);
    expect(readLink(`#${link}`, clubs)).toEqual(s);
    // Only what an address can't hold is escaped.
    expect(link).toMatch(/^[A-Za-z0-9\-._~!$&'()*+,;=:@/?%]*$/);
  });

  it("read the same as a file for the same chart", () => {
    expect(readLink(specLink(typical), clubs)).toEqual(parseSpec(specFile(typical), clubs));
  });

  it("read when an app has escaped them once or twice", () => {
    const link = specLink(typical);
    const once = link.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/'/g, "%27");
    const twice = once.replace(/%/g, "%25");
    expect(readLink(once, clubs)).toEqual(typical);
    expect(readLink(twice, clubs)).toEqual(typical);
  });

  it("come out in one form, whatever order and defaults they were written in", () => {
    const messy = "version:1,highlight:(trin:!(1),lina:!(1),lady:!(1)),paper:A3,years:!(2017,2026),event:eights-women,divisions:!(1,4)";
    expect(specLink(readLink(messy, clubs)!)).toBe(specLink(typical));
  });

  it("leave ordinary anchors alone", () => {
    for (const anchor of ["", "#", "#make-a-chart", "make-a-chart", "#top", "#a:1", "#a:1,b:2"]) {
      expect(readLink(anchor, clubs)).toBeNull();
    }
  });

  it.each([
    ["cut short", "event:eights-women,years:!(2017,2026),highlight:(lady:!(1", /cut short/],
    ["a colour left unquoted", "event:eights-women,years:!(2017,2026),highlight:(lady:!(1)),colours:(lady:(middle:002147)),version:1", /needs quotes/],
    ["a colour read as a number", "event:eights-women,years:!(2017,2026),highlight:(lady:!(1)),colours:(lady:(middle:123456)),version:1", /needs quotes in a link/],
    ["a newer version", "event:eights-women,years:!(2017,2026),version:2", /newer version/],
    ["an unknown setting", "event:eights-women,years:!(2017,2026),colour:red,version:1", /colour/],
  ])("report a link %s as one that can't be used", (_, link, message) => {
    expect(() => readLink(link, clubs)).toThrow(SpecError);
    expect(() => readLink(link, clubs)).toThrow(message);
  });

  it("keep a + in a joined club's code (never read as a space)", () => {
    expect(readLink("event:eights-men,years:!(1940,1946),highlight:(trin+ball:!(1)),version:1", clubs)!.highlight).toEqual({ "trin+ball": [1] });
  });
});

describe("one form for each chart", () => {
  const plain = read({ highlight: { lady: [1, 3], trin: [1] }, title: "Our chart", textScale: 1.15 });

  it("whatever order, repeats, padding, case or arithmetic it was written with", () => {
    const messy = {
      version: 1, textScale: 1.1500000000000001, title: "  Our chart ", highlight: { trin: [1], lady: [3, 1, 3] },
      years: [2017, 2026], event: "eights-women", paper: "A3", yearGaps: true,
      colours: { trin: { middle: "002147", edge1: "ffffff" } },
    };
    expect(readSpec(messy, clubs)).toEqual(plain);
    expect(writeSpec(readSpec(messy, clubs), "link")).toEqual(writeSpec(plain, "link"));
    expect(JSON.stringify(readSpec(messy, clubs).textScale)).toBe("1.15");
  });

  it("drops a club with no crews, and an empty title", () => {
    expect(read({ highlight: { lady: [] }, title: "   " })).toEqual(read());
  });
});

describe("colours", () => {
  it("are written for every club highlighted, from clubs.json, where they aren't given", () => {
    expect(read({ highlight: { trin: [1], osle: [1] } }).colours).toEqual({
      osle: { middle: "5A5A5A", edge1: "5A5A5A", edge2: "5A5A5A" },
      trin: { middle: "002147", edge1: "FFFFFF", edge2: "FFFFFF" },
    });
  });

  it("are kept as given, so a change in clubs.json doesn't change a chart", () => {
    const old = { middle: "123456", edge1: "ABCDEF", edge2: "ABCDEF" };
    expect(read({ highlight: { trin: [1] }, colours: { trin: old } }).colours.trin).toEqual(old);
    expect(clubColours(clubs, "trin")).not.toEqual(old);
  });

  it("are dropped for clubs and crews not highlighted", () => {
    const s = read({ highlight: { lady: [1] }, colours: { trin: { middle: "002147" }, lady2: { middle: "FFFFFF" }, oxford: { middle: "002147" } } });
    expect(Object.keys(s.colours)).toEqual(["lady"]);
  });

  it("keep a joined club's code", () => {
    expect(Object.keys(read({ highlight: { "trin+ball": [1] } }).colours)).toEqual(["trin+ball"]);
  });
});

describe("readSpec refuses, saying why", () => {
  it.each([
    ["settings from before they were settled", { version: 1, chart: {}, page: {} }, /test version of this site/],
    ["no version", { event: "eights-women", years: [2017, 2026] }, /no version/],
    ["a newer version", given({ version: 2 }), /newer version of this site \(version 2/],
    ["a version that never was", given({ version: 0 }), /version 0 isn't one/],
    ["an unknown setting", given({ colour: {} }), /one this site knows: colour/],
    ["an unknown event", given({ event: "eights" }), /the event isn't/],
    ["years the wrong way round", given({ years: [2026, 2017] }), /years/],
    ["a year that isn't a whole number", given({ years: [2017.5, 2026] }), /years/],
    ["a division below 1", given({ divisions: [0, 2] }), /divisions/],
    ["an unknown club", given({ highlight: { oxford: [1] } }), /no club with the code "oxford"/],
    ["a crew that isn't a number", given({ highlight: { lady: ["1"] } }), /crews for lady/],
    ["a colour that isn't one", given({ highlight: { lady: [1] }, colours: { lady: { middle: "blue" } } }), /middle colour for lady isn't six hex digits/],
    ["a colour with #", given({ highlight: { lady: [1] }, colours: { lady: { middle: "#002147" } } }), /six hex digits/],
    ["a colour without a middle", given({ highlight: { lady: [1] }, colours: { lady: { edge1: "002147" } } }), /no middle colour/],
    ["an unknown part of a colour", given({ highlight: { lady: [1] }, colours: { lady: { middle: "002147", main: "002147" } } }), /parts this site doesn't know: main/],
    ["a colour typed without quotes, read as a number", given({ highlight: { lady: [1] }, colours: { lady: { middle: 123456 } } }), /needs quotes in a link, as '002147'/],
    ["a paper size", given({ paper: "A5" }), /paper size/],
    ["a title with #", given({ title: "Ours #1" }), /# or %/],
    ["a title with %", given({ title: "100%" }), /# or %/],
    ["a title that isn't text", given({ title: 2026 }), /title isn't text/],
    ["a scale off its steps", given({ textScale: 1.12 }), /size of text, 1.12, isn't a multiple of 0.05/],
    ["a scale too big", given({ lineScale: 2.5 }), /width of lines, 2.5, isn't between 0.5 and 2/],
    ["a scale that isn't a number", given({ lineScale: "1" }), /width of lines isn't a number/],
    ["an option that isn't true or false", given({ yearGaps: 1 }), /true or false/],
  ])("%s", (_, raw, message) => {
    expect(() => readSpec(raw, clubs)).toThrow(SpecError);
    expect(() => readSpec(raw, clubs)).toThrow(message);
  });

  it("a file that isn't JSON", () => {
    expect(() => parseSpec("{", clubs)).toThrow(/isn't JSON/);
  });
});

describe("upgrades", () => {
  // A made-up version 0, as version 1 is the first: it called the paper "size".
  const upgrades = { 0: ({ size, ...rest }: Record<string, unknown>) => ({ ...rest, paper: size, version: 1 }) };

  it("carry older settings forward a version at a time, from a file or a link alike", () => {
    const old = { event: "eights-women", years: [2017, 2026], size: "A2", version: 0 };
    const s: Spec = readSpec(old, clubs, upgrades);
    expect(s.paper).toBe("A2");
    expect(s.version).toBe(1);
  });
});

describe("fileName", () => {
  it("makes a file name from a chart's title", () => {
    expect(fileName("Summer Eights, Women, 2017 to 2026")).toBe("summer-eights-women-2017-to-2026");
    expect(fileName("St Hilda's: 1990s!")).toBe("st-hilda-s-1990s");
    expect(fileName("!!!")).toBe("bumps-chart");
  });
});
