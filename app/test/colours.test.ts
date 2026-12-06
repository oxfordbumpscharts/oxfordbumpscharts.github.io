import { describe, expect, it } from "vitest";
import { contrastWithWhite, isPale } from "../src/colour.ts";
import { NO_COLOURS, type Spec, crewColours } from "../src/spec.ts";
import { clubs, decade } from "./fixtures.ts";

describe("isPale", () => {
  it("counts white and bright yellow as pale, and Oxford Blue and red as not", () => {
    expect(isPale("#FFFFFF")).toBe(true);
    expect(isPale("#FEF200")).toBe(true);
    expect(isPale("#002147")).toBe(false);
    expect(isPale("#EB1C24")).toBe(false);
  });

  it("gives black the full contrast with white", () => {
    expect(contrastWithWhite("#000000")).toBeCloseTo(21, 6);
  });
});

describe("crewColours", () => {
  const spec: Spec = decade("eights", "men", 2000, []);

  it("uses the club's colours, a second accent falling back to the first", () => {
    expect(crewColours(spec, clubs, "trin", 1)).toEqual({ main: "#002147", accent: "#FFFFFF", accent2: "#FFFFFF" });
  });

  it("falls back to the main colour for a club with one colour", () => {
    const c = crewColours(spec, clubs, "bras", 1);
    expect(c.accent).toBe(c.main);
    expect(c.accent2).toBe(c.main);
  });

  it("lets a crew override beat a club override", () => {
    const s: Spec = { ...spec, colours: { lady: { main: "#111111" }, "lady 2": { main: "#222222" } } };
    expect(crewColours(s, clubs, "lady", 1).main).toBe("#111111");
    expect(crewColours(s, clubs, "lady", 2).main).toBe("#222222");
  });

  it("uses a neutral colour for a club with none", () => {
    expect(crewColours(spec, clubs, "osle", 1).main).toBe(NO_COLOURS.main);
  });
});
