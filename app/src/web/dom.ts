// A small helper for building the app's page: h("label", {for: "x"}, "Text").

type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on") && typeof value === "function") {
      el.addEventListener(name.slice(2), value as EventListener);
    } else if (value === true) {
      el.setAttribute(name, "");
    } else {
      el.setAttribute(name, String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child);
  }
  return el;
}

/**
 * Rebuild part of the page, keeping keyboard focus where it was: if the
 * focused control is replaced, focus its replacement (the control with the
 * same id). Controls that are rebuilt therefore need ids that don't change.
 */
export function keepingFocus(build: () => void): void {
  const id = document.activeElement?.id;
  build();
  if (id && document.activeElement?.id !== id) document.getElementById(id)?.focus();
}

let counter = 0;

/** A unique id for linking a label or hint to its control. */
export function uid(prefix: string): string {
  counter += 1;
  return `obc-${prefix}-${counter}`;
}
