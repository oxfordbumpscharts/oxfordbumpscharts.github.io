import { describe, expect, it } from "vitest";
import { RisonError, type Value, decode, decodeObject, encode, encodeObject } from "../src/rison.ts";

describe("Rison", () => {
  it.each([
    // The examples in Rison's own description.
    [{ a: 0, b: "foo", c: "23skidoo" }, "(a:0,b:foo,c:'23skidoo')"],
    [true, "!t"],
    [1.5, "1.5"],
    [-3, "-3"],
    [1e30, "1e30"],
    [1e-30, "1e-30"],
    ["", "''"],
    ["0a", "'0a'"],
    ["abc def", "'abc def'"],
    [{ a: 0 }, "(a:0)"],
    [{ id: null, type: "/common/document" }, "(id:!n,type:/common/document)"],
    [[true, false, null, ""], "!(!t,!f,!n,'')"],
    ["-h", "'-h'"],
    ["a-z", "a-z"],
    ["wow!", "'wow!!'"],
    ["domain.com", "domain.com"],
    ["user@domain.com", "'user@domain.com'"],
    ["US $10", "'US $10'"],
    ["can't", "'can!'t'"],
    // And what the settings need.
    [[], "!()"],
    [{}, "()"],
    ["trin+ball", "trin+ball"],
    ["002147", "'002147'"],
    ["F2BF05", "F2BF05"],
    ["1E3A5F", "'1E3A5F'"],
    ["Ünïcödé", "Ünïcödé"],
    [{ x: [1, [2, { y: [] }]] }, "(x:!(1,!(2,(y:!()))))"],
  ] as [Value, string][])("writes %j as %s, and reads it back", (value, text) => {
    expect(encode(value)).toBe(text);
    expect(decode(text)).toEqual(value);
  });

  it("round-trips strings that need quoting", () => {
    for (const s of ["'", "!", "!'!", "a b", "(", ")", ":", ",", "*", "@", "$", "-1", "1", "a'b!c", "x y'z!"]) {
      expect(decode(encode(s))).toBe(s);
    }
  });

  it("writes an object without its brackets as O-Rison", () => {
    expect(encodeObject({ a: 1, b: "x y" })).toBe("a:1,b:'x y'");
    expect(decodeObject("a:1,b:'x y'")).toEqual({ a: 1, b: "x y" });
    expect(decodeObject("")).toEqual({});
  });

  it.each([
    ["(a:1", /ends too soon|doesn't end|end/],
    ["(a:1,)", /can't start a value/],
    ["(a 1)", /needs ":"/],
    ["!x", /isn't anything/],
    ["'ab", /doesn't end/],
    ["'a!b'", /in quotes/],
    ["!(1 2)", /can't start|list/],
    ["(a:1)b", /more after the end/],
    ["(a:1,a:2)", /given twice/],
    ["(a:002147)", /isn't a number.*needs quotes/],
    ["(a:1E3A5F)", /more after|object's items|isn't a number/],
    ["(1:2)", /name must be text/],
  ])("refuses %s", (text, message) => {
    expect(() => decode(text)).toThrow(RisonError);
    expect(() => decode(text)).toThrow(message);
  });
});
