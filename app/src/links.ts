// Which crew in one raced year continues as which crew in the next.
//
// A crew's number is its label for that year: at the end of each year, a
// club's crews are renumbered in the order they finished, so a III that
// finishes above its II starts the next year as II. So the line of the crew
// finishing as the club's k-th highest crew joins the next year's crew with
// the k-th lowest number the club had this year, if the club has a crew
// with that number next year.

import type { Crew, RacedYear } from "./data.ts";

/** For each crew in `a` (by index), the index of the crew it continues as in `b`, or -1. */
export function linkYears(a: RacedYear, b: RacedYear): number[] {
  const next = new Map<string, number>();
  b.crews.forEach((c, i) => next.set(`${c.club} ${c.number}`, i));

  const byClub = new Map<string, number[]>();
  a.crews.forEach((c, i) => {
    const list = byClub.get(c.club) ?? [];
    list.push(i);
    byClub.set(c.club, list);
  });

  const out = new Array<number>(a.crews.length).fill(-1);
  for (const [club, idx] of byClub) {
    const finish = (c: Crew) => c.positions[c.positions.length - 1];
    // Crews whose final place isn't known keep their numbers and don't join.
    const known = idx.filter((i) => finish(a.crews[i]) !== null);
    const numbers = known.map((i) => a.crews[i].number).sort((x, y) => x - y);
    const order = [...known].sort((x, y) => (finish(a.crews[x]) as number) - (finish(a.crews[y]) as number));
    order.forEach((i, k) => {
      const j = next.get(`${club} ${numbers[k]}`);
      if (j !== undefined) out[i] = j;
    });
  }
  return out;
}
