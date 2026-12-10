"""Build the chart data, docs/data/<event>-<gender>.json, from curated/.

    python pipeline/build.py [REPORT]

writes the four JSON files and prints a report (also written to REPORT, if
given). It exits non-zero if the data has problems that must be fixed
before it can be used.

Sources, all in curated/:
  results/<event>-<gender>/<year>.yml  each year's results: days, division
      sizes, the days or divisions that didn't race (not_raced), and every
      crew's position at the start and after each day;
  calendar.yml  the years with no results (cancelled, or missing), and the
      last year each series covers;
  clubs.yml     the clubs' codes, names and colours (the chart maker's
      defaults, which may differ from the blades).

The results were imported once from Anu Dudhia's data files (see
import_anu.py), and are corrected by hand; each file's notes say what was
decided for that year.
"""

import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
CURATED, OUT = ROOT / "curated", ROOT / "docs" / "data"
SERIES = [(e, g) for e in ("eights", "torpids") for g in ("men", "women")]


class Report:
    def __init__(self):
        self.items = defaultdict(list)
        self.fatal = set()

    def add(self, category, text, fatal=False):
        self.items[category].append(text)
        if fatal:
            self.fatal.add(category)

    def text(self):
        lines = []
        for category, items in self.items.items():
            mark = " (must be fixed)" if category in self.fatal else ""
            lines.append(f"\n## {category}{mark}: {len(items)}\n")
            lines.extend(f"- {i}" for i in items)
        return "\n".join(lines)


def check_clubs(clubs, report):
    """Each club's entry has only the fields clubs.yml describes, and where
    its colours differ from the blades on purpose, they do differ, and why
    is said."""
    for code, c in clubs.items():
        unknown = set(c) - {"name", "colours", "blades", "why"}
        if unknown:
            report.add("Clubs with fields clubs.yml doesn't describe", f"{code}: {', '.join(sorted(unknown))}", fatal=True)
        if ("blades" in c) != ("why" in c):
            report.add("Clubs with blades but no why, or why but no blades", code, fatal=True)
        if "blades" in c and c["blades"] == c.get("colours"):
            report.add("Clubs whose colours are their blades, with blades given anyway", code, fatal=True)


def check_year(label, entry, clubs, report):
    days, crews, divisions = entry["days"], entry["crews"], entry.get("divisions")
    places = sum(divisions) if divisions else max(p for c in crews for p in c["positions"] if p is not None)
    if divisions is None:
        report.add("Years with no division sizes", label)
    seen = Counter((c["club"], c["number"]) for c in crews)
    for crew, k in seen.items():
        if k > 1:
            report.add("The same crew twice in a year", f"{label}: {crew[0]} {crew[1]}", fatal=True)
    for c in crews:
        if c["club"] not in clubs:
            report.add("Club codes not in clubs.yml", f"{label}: {c['club']}", fatal=True)
        if len(c["positions"]) != days + 1:
            report.add("Crews with the wrong number of positions", f"{label}: {c['name']}", fatal=True)
        if "flags" in c and len(c["flags"]) != days:
            report.add("Crews with the wrong number of flags", f"{label}: {c['name']}", fatal=True)
        bad = [p for p in c["positions"] if p is not None and not 1 <= p <= places]
        if bad:
            report.add("Positions outside the divisions", f"{label}: {c['name']} {c['positions']}", fatal=True)
    for d in range(days + 1):
        ps = [c["positions"][d] for c in crews if c["positions"][d] is not None]
        dup = sorted(p for p, k in Counter(ps).items() if k > 1)
        if dup:
            report.add("Two crews in the same place", f"{label}, day {d}: positions {dup}", fatal=True)
    starts = {c["positions"][0] for c in crews}
    gaps = sorted(set(range(1, places + 1)) - starts)
    if gaps:
        report.add("Places with no crew at the start", f"{label}: {gaps}")
    unknown = sum(1 for c in crews if None in c["positions"])
    if unknown:
        report.add("Years with unknown positions", f"{label}: {unknown} of {len(crews)} crews")


def not_raced(label, year, entry, report):
    """The crews, with their flags filled in for the days (or divisions) that
    didn't race, from the year's `not_raced` list: {day: N} (counting from
    1) for a day nobody raced, {day: N, from_division: D} for a day that
    division and those below it didn't, or {day: N, from_position: P} for a
    day the crews below position P didn't (when racing was in
    half-divisions). The crew at the head of division D, or at position P,
    at the start of the day still raced, as the sandwich boat at the foot
    of the division above. A crew's own flags must agree.

    Also fails on crews flagged as not racing on a day they moved, from 1900
    (before then, a crew that dropped out went to the bottom)."""
    days, crews, divisions = entry["days"], entry["crews"], entry.get("divisions")
    rules = entry.get("not_raced") or []
    out = [dict(c, flags=list(c.get("flags") or [0] * days)) for c in crews]
    for rule in rules:
        day = rule["day"] - 1
        if not 0 <= day < days:
            report.add("not_raced days outside the year", f"{label}: day {rule['day']}", fatal=True)
            continue
        first = 1
        if "from_division" in rule and "from_position" in rule:
            report.add("not_raced rules with both a division and a position", f"{label}: {rule}", fatal=True)
            continue
        if "from_position" in rule:
            places = sum(divisions) if divisions else len(crews)
            if not 2 <= rule["from_position"] <= places:
                report.add("not_raced positions that don't exist", f"{label}: {rule}", fatal=True)
                continue
            first = rule["from_position"]
        if "from_division" in rule:
            if not divisions or not 2 <= rule["from_division"] <= len(divisions):
                report.add("not_raced divisions that don't exist", f"{label}: {rule}", fatal=True)
                continue
            first = sum(divisions[: rule["from_division"] - 1]) + 1
        for c in out:
            start, end = c["positions"][day], c["positions"][day + 1]
            if start is None or start < first:
                continue
            if start == first and first > 1:
                # The sandwich boat raced.
                if c["flags"][day] == -1:
                    report.add("Sandwich boats flagged as not racing", f"{label}, day {day + 1}: {c['name']}", fatal=True)
                continue
            if c["flags"][day] == 1 or (end is not None and end != start):
                report.add("Crews racing on a day their division didn't",
                           f"{label}, day {day + 1}: {c['name']} {c['positions']}", fatal=True)
            c["flags"][day] = -1
    for c in out:
        if not any(c["flags"]):
            del c["flags"]
        elif year >= 1900:
            for day, flag in enumerate(c["flags"]):
                p = c["positions"]
                if flag == -1 and None not in (p[day], p[day + 1]) and p[day] != p[day + 1]:
                    report.add("Crews flagged as not racing on a day they moved",
                               f"{label}, day {day + 1}: {c['name']} {p}", fatal=True)
    return out


def check_continuity(event, gender, entries, report):
    """Crews in two consecutive years with results usually keep their order
    from the end of one to the start of the next; rowing on, re-ordering
    after the wars, penalties and renumbered crews are the exceptions."""
    prev = None
    for e in entries:
        if "crews" not in e:
            continue
        if prev is not None:
            def order(entry, end):
                ranked = [(c["positions"][-1 if end else 0], (c["club"], c["number"])) for c in entry["crews"]]
                return [k for p, k in sorted((p, k) for p, k in ranked if p is not None)]
            before, after = order(prev, True), order(e, False)
            common = set(before) & set(after)
            a = [k for k in before if k in common]
            b = [k for k in after if k in common]
            if a != b:
                moved = sum(1 for x, y in zip(a, b) if x != y)
                first = next(i for i, (x, y) in enumerate(zip(a, b)) if x != y)
                report.add("Start order doesn't follow the previous finish",
                           f"{event} {gender} {prev['year']} -> {e['year']}: {moved} of {len(a)} crews out of order, "
                           f"from {' '.join(map(str, a[first]))} / {' '.join(map(str, b[first]))}")
        prev = e


def build():
    report = Report()
    clubs = yaml.safe_load((CURATED / "clubs.yml").read_text())["clubs"]
    check_clubs(clubs, report)
    calendar = yaml.safe_load((CURATED / "calendar.yml").read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    names_used = defaultdict(lambda: defaultdict(set))
    for event, gender in SERIES:
        results = {}
        for path in sorted((CURATED / "results" / f"{event}-{gender}").glob("*.yml")):
            entry = yaml.safe_load(path.read_text())
            year = int(path.stem)
            check_year(f"{event} {gender} {year}", entry, clubs, report)
            results[year] = entry
            for c in entry["crews"]:
                names_used[c["club"]][NUMERAL.sub("", c["name"])].add(year)
        cal = (calendar.get(event) or {}).get(gender) or {}
        noted = {}
        for status in ("cancelled", "missing"):
            for y, reason in (cal.get(status) or {}).items():
                noted[int(y)] = (status, reason)
        entries = []
        for year in range(min(results), max(max(results), int(cal.get("last") or 0)) + 1):
            label = f"{event} {gender} {year}"
            if year in results:
                if year in noted:
                    report.add("Years in calendar.yml that have results", label, fatal=True)
                r = results[year]
                crews = not_raced(label, year, r, report)
                entries.append({"year": year, "days": r["days"], "divisions": r.get("divisions"), "crews": crews})
            elif year in noted:
                status, reason = noted[year]
                entries.append({"year": year, status: reason})
            else:
                report.add("Years with no results and no calendar.yml entry", label, fatal=True)
        check_continuity(event, gender, entries, report)
        write_json(OUT / f"{event}-{gender}.json", event, gender, entries)
    write_clubs(OUT / "clubs.json", clubs, names_used)
    return report


NUMERAL = re.compile(r"\s+(?:I|II|III|IV|V|VI|VII|VIII|IX|X)$")


def write_clubs(path, clubs, names_used):
    """Each club's name, the names its crews have in the results (with the
    first and last years of each), and its colours, one line per club."""
    lines = ["{"]
    items = sorted(clubs.items())
    for i, (code, c) in enumerate(items):
        used = names_used.get(code, {})
        names = {n: f"{min(ys)}-{max(ys)}" for n, ys in sorted(used.items(), key=lambda kv: min(kv[1]))}
        colours = c.get("colours")
        if colours:
            # Edge 2 only where a club needs a third colour; otherwise edge 1.
            colours = {"middle": colours["middle"], "edge1": colours.get("edge1"),
                       "edge2": colours.get("edge2", colours.get("edge1"))}
        entry = {"name": c.get("name"), "names": names, "colours": colours}
        lines.append(f"{json.dumps(code)}: {json.dumps(entry)}" + ("," if i < len(items) - 1 else ""))
    lines.append("}")
    path.write_text("\n".join(lines) + "\n")


def write_json(path, event, gender, entries):
    """One line per crew, so a change to the data shows as a small diff."""
    lines = ["{", f'"event": "{event}", "gender": "{gender}", "years": [']
    for i, e in enumerate(entries):
        tail = "," if i < len(entries) - 1 else ""
        if "crews" not in e:
            lines.append(json.dumps(e) + tail)
            continue
        head = {k: v for k, v in e.items() if k != "crews"}
        lines.append(json.dumps(head)[:-1] + ', "crews": [')
        for j, c in enumerate(e["crews"]):
            c = {k: c[k] for k in ("club", "number", "name", "positions", "flags") if k in c}
            lines.append(json.dumps(c) + ("," if j < len(e["crews"]) - 1 else ""))
        lines.append("]}" + tail)
    lines.append("]}")
    path.write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    report = build()
    text = report.text()
    print(text)
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(text + "\n")
    sys.exit(1 if report.fatal else 0)
