// Rison (https://github.com/Nanonid/rison): JSON for addresses, compact and
// readable. Objects are (key:value,...), lists !(value,...), and true, false
// and null !t, !f and !n. A string is written bare if it can be (letters and
// the like, not starting with a digit or "-"), and otherwise in '...', with
// ! escaping ! and '. O-Rison is a top-level object without its brackets.
//
// Written here rather than taken from npm: the packages are small and old.
// Anything malformed is refused with a message, never guessed at.

export type Value = null | boolean | number | string | Value[] | { [key: string]: Value };

/** Characters never in a bare string. */
const NOT_ID = " '!:(),*@$";
/** Characters a bare string can't start with (they start a number). */
const NOT_ID_START = "-0123456789";
const ID = new RegExp(`^[^${escape(NOT_ID_START + NOT_ID)}][^${escape(NOT_ID)}]*$`);
/** A number, as JSON writes them (Rison leaves out an exponent's "+"). */
const NUMBER = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE]-?[0-9]+)?$/;

function escape(chars: string): string {
  return chars.replace(/[\\\]^-]/g, "\\$&");
}

export class RisonError extends Error {}

export function encode(v: Value): string {
  if (v === null) return "!n";
  if (v === true) return "!t";
  if (v === false) return "!f";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new RisonError(`${v} can't be written`);
    return String(v).replace("+", "");
  }
  if (typeof v === "string") return ID.test(v) ? v : `'${v.replace(/[!']/g, "!$&")}'`;
  if (Array.isArray(v)) return `!(${v.map(encode).join(",")})`;
  return `(${Object.entries(v).map(([k, x]) => `${encode(k)}:${encode(x)}`).join(",")})`;
}

/** An object as O-Rison: without its outer brackets. */
export function encodeObject(v: { [key: string]: Value }): string {
  return encode(v).slice(1, -1);
}

export function decode(text: string): Value {
  let i = 0;
  const fail = (what: string): never => {
    throw new RisonError(`${what}, at character ${i + 1}`);
  };
  const value = (): Value => {
    const c = text[i];
    if (c === undefined) return fail("it ends too soon");
    if (c === "!") {
      const d = text[i + 1];
      i += 2;
      if (d === "t") return true;
      if (d === "f") return false;
      if (d === "n") return null;
      if (d === "(") return list();
      i -= 2;
      return fail(`"!${d ?? ""}" isn't anything`);
    }
    if (c === "(") {
      i++;
      return object();
    }
    if (c === "'") return quoted();
    // A bare word or number: up to the next character that ends one.
    const start = i;
    while (i < text.length && !NOT_ID.includes(text[i])) i++;
    const word = text.slice(start, i);
    if (word === "") return fail(`"${c}" can't start a value`);
    if (NOT_ID_START.includes(word[0])) {
      if (!NUMBER.test(word)) {
        i = start;
        return fail(`"${word}" isn't a number, and text starting with a digit or "-" needs quotes, as '002147'`);
      }
      return Number(word);
    }
    return word;
  };
  const quoted = (): string => {
    i++;
    let out = "";
    for (;;) {
      const c = text[i++];
      if (c === undefined) return fail("a quoted text doesn't end");
      if (c === "'") return out;
      if (c === "!") {
        const d = text[i++];
        if (d !== "!" && d !== "'") {
          i -= 2;
          return fail(`"!${d ?? ""}" in quotes isn't "!!" or "!'"`);
        }
        out += d;
      } else out += c;
    }
  };
  const list = (): Value[] => {
    const out: Value[] = [];
    if (text[i] === ")") {
      i++;
      return out;
    }
    for (;;) {
      out.push(value());
      const c = text[i++];
      if (c === ")") return out;
      if (c !== ",") {
        i--;
        return fail("a list's items need \",\" between them and \")\" at the end");
      }
    }
  };
  const object = (): { [key: string]: Value } => {
    const out: { [key: string]: Value } = {};
    if (text[i] === ")") {
      i++;
      return out;
    }
    for (;;) {
      const key = value();
      if (typeof key !== "string") return fail("a name must be text");
      if (text[i++] !== ":") {
        i--;
        return fail(`"${key}" needs ":" and a value after it`);
      }
      if (Object.hasOwn(out, key)) return fail(`"${key}" is given twice`);
      out[key] = value();
      const c = text[i++];
      if (c === ")") return out;
      if (c !== ",") {
        i--;
        return fail("an object's items need \",\" between them and \")\" at the end");
      }
    }
  };
  const v = value();
  if (i < text.length) fail("there is more after the end");
  return v;
}

/** O-Rison: an object without its outer brackets. */
export function decodeObject(text: string): { [key: string]: Value } {
  const v = decode(`(${text})`);
  return v as { [key: string]: Value };
}
