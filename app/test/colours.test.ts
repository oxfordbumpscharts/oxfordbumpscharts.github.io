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

  it("uses the club's colours, edge 2 falling back to edge 1", () => {
    expect(crewColours(spec, clubs, "trin", 1)).toEqual({ middle: "#002147", edge1: "#FFFFFF", edge2: "#FFFFFF" });
  });

  it("falls back to the middle colour for a club with one colour", () => {
    const c = crewColours(spec, clubs, "bras", 1);
    expect(c.edge1).toBe(c.middle);
    expect(c.edge2).toBe(c.middle);
  });

  it("lets a crew's colours beat its club's", () => {
    const s: Spec = { ...spec, colours: { lady: { middle: "111111" }, lady2: { middle: "222222" } } };
    expect(crewColours(s, clubs, "lady", 1).middle).toBe("#111111");
    expect(crewColours(s, clubs, "lady", 2).middle).toBe("#222222");
  });

  it("uses a neutral colour for a club with none", () => {
    expect(crewColours(spec, clubs, "osle", 1).middle).toBe(`#${NO_COLOURS.middle}`);
  });
});
