import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { toPdf } from "../src/pdf.ts";
import { chart } from "../src/render.ts";
import type { Scene } from "../src/scene.ts";
import { ALL_FONTS, FONTS, clubs, decade, series } from "./fixtures.ts";

const srgb = new Uint8Array(readFileSync(new URL("../../docs/assets/colour/sRGB2014.icc", import.meta.url)));
const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

/** The streams in a PDF, decompressed where they're compressed. */
function streams(file: string): string[] {
  const out: string[] = [];
  const re = /<<([^]*?)\/Length (\d+)>>\nstream\n/g;
  for (let m; (m = re.exec(file)); ) {
    const data = Buffer.from(file.slice(re.lastIndex, re.lastIndex + Number(m[2])), "latin1");
    out.push(m[1].includes("/FlateDecode") ? inflateSync(data).toString("latin1") : data.toString("latin1"));
  }
  return out;
}

const tiny: Scene = {
  width: 100,
  height: 50,
  paper: [100, 50],
  title: "Test, été",
  description: "A test",
  layers: [
    { fill: "#FFFFFF", paths: [[["M", 0, 0], ["L", 100, 0], ["L", 100, 50], ["Z"]]] },
    { stroke: "#BDBDBD", width: 0.5, cap: "round", join: "round", paths: [[["M", 0, 10], ["L", 50, 20]]] },
    { fill: "#002147", paths: [[["M", 10, 10], ["Q", 20, 0, 30, 10], ["Z"]]] },
  ],
};

describe("toPdf", () => {
  it("writes a well-formed file: header, objects where the cross-reference table says, and trailer", async () => {
    const file = latin1(await toPdf(tiny, { srgb }));
    expect(file.startsWith("%PDF-1.6\n%")).toBe(true);
    expect(file.endsWith("%%EOF\n")).toBe(true);
    const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(file)![1]);
    expect(file.slice(start, start + 4)).toBe("xref");
    const entries = [...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(entries).toHaveLength(10);
    entries.forEach((off, i) => expect(file.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    expect(file).toMatch(/\/ID \[<[0-9a-f]{32}> <[0-9a-f]{32}>\]/);
  });

  it("sizes the page in points, with the trim box on its edge", async () => {
    const file = latin1(await toPdf(tiny, { srgb }));
    expect(file).toContain("/MediaBox [0 0 283.4646 141.7323] /TrimBox [0 0 283.4646 141.7323]");
  });

  it("draws greys in grey and club colours in sRGB", async () => {
    const content = streams(latin1(await toPdf(tiny, { srgb })))[0];
    expect(content).toContain("1 g\n");
    expect(content).toContain("0.7412 G\n");
    expect(content).toContain("/CS0 cs 0 0.1294 0.2784 sc\n");
    // The quadratic curve, as a cubic one with the same shape.
    expect(content).toContain("16.667 3.333 23.333 3.333 30 10 c");
    // A filled shape is only filled.
    expect(content).toMatch(/h\nf\nEMC/);
    expect(content).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("marks the drawing as a figure, described in words, and keeps title and dates alike in both metadata", async () => {
    const date = new Date(Date.UTC(2026, 11, 6, 12, 30, 0));
    const file = latin1(await toPdf(tiny, { srgb, date }));
    expect(streams(file)[0]).toMatch(/^q\n.*cm\n4 M\n\/Figure <<\/MCID 0>> BDC\n[^]*EMC\nQ\n$/);
    expect(file).toContain("/S /Figure");
    expect(file).toContain("/Alt <FEFF004100200074006500730074>");
    expect(file).toContain("/Title <FEFF0054006500730074002C002000E9007400E9>");
    expect(file).toContain("/CreationDate (D:20261206123000Z)");
    const xmp = Buffer.from(streams(file)[2], "latin1").toString("utf8");
    expect(xmp).toContain("<rdf:li xml:lang=\"x-default\">Test, été</rdf:li>");
    expect(xmp).toContain("<xmp:CreateDate>2026-12-06T12:30:00Z</xmp:CreateDate>");
    expect(file).toContain("/Lang (en-GB)");
    expect(file).toContain("/DisplayDocTitle true");
  });

  it("sizes the page to the paper, and scales A3's drawing to it", async () => {
    const a3 = decade("eights", "men", 2000, ["lina 1"]);
    const a1 = { ...a3, page: { ...a3.page, size: "A1" as const } };
    const pdf = async (s: typeof a3) => latin1(await toPdf(chart(series("eights", "men"), clubs, s, FONTS["noto-sans"], ALL_FONTS), { srgb }));
    const [small, big] = [await pdf(a3), await pdf(a1)];
    // A1 landscape, 841 by 594 mm.
    expect(big).toContain("/MediaBox [0 0 2383.937 1683.7795] /TrimBox [0 0 2383.937 1683.7795]");
    const [smallContent, bigContent] = [streams(small)[0], streams(big)[0]];
    expect(smallContent.split("\n")[1]).toBe("2.834646 0 0 -2.834646 0 841.8898 cm");
    // Twice the size, and half a mm in from the left, as A1 is 1 mm wider than twice A3.
    expect(bigContent.split("\n")[1]).toBe("5.669291 0 0 -5.669291 1.4173 1683.7795 cm");
    const rest = (c: string) => c.split("\n").slice(2).join("\n");
    expect(rest(bigContent)).toBe(rest(smallContent));
  });

  it("writes a whole chart", async () => {
    const spec = decade("eights", "men", 2000, ["lina 1", "lady 1", "trin 1"]);
    const file = latin1(await toPdf(chart(series("eights", "men"), clubs, spec, FONTS["noto-sans"], ALL_FONTS), { srgb }));
    const content = streams(file)[0];
    expect(content).not.toMatch(/NaN|Infinity|undefined/);
    // Lines, rules and text all in grey; only the three clubs' colours in sRGB.
    const colours = new Set([...content.matchAll(/\/CS0 cs ([\d. ]+) sc/g)].map((m) => m[1]));
    expect(colours.size).toBeGreaterThan(0);
    expect(colours.size).toBeLessThanOrEqual(6);
  });
});
