// Colour arithmetic for printing on white paper.

/** WCAG relative luminance of a "#RRGGBB" colour, from 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = v.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between a colour and white paper. */
export function contrastWithWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

/**
 * Whether a colour is too pale to see its own edge on white paper (white,
 * pale yellows and the like), so needs a keyline to show where it ends.
 */
export function isPale(hex: string): boolean {
  return contrastWithWhite(hex) < 2;
}
