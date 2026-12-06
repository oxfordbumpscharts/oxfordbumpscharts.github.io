"""Compare the OURCs orders (curated/ourcs/) with the built data (docs/data).

    python pipeline/ourcs_check.py [REPORT]

prints a report (also written to REPORT, if given). It never fails: the
differences it lists are for a person to judge. Expect some, as OURCs's
orders aren't the races' results: a start order can predate late changes,
and a final finishing order is the basis for the next year, with places kept
for crews that didn't enter, re-inserted crews, penalties, and crews off the
bottom dropped or put in a supernumerary division (left out here).
"""

import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]
# Which day each order is compared with: the start, after day N - 1, or the end.
DAY = {"start": 0, "day2": 1, "day3": 2, "day4": 3, "finish_saturday": -1, "finish": -1}


def code(name, aliases):
    m = re.match(r"^(.*?)(?:\s+(" + "|".join(NUMERALS) + r"))?$", name)
    club = aliases.get(m.group(1))
    return (club, NUMERALS.index(m.group(2)) + 1 if m.group(2) else 1) if club else None


def out_of_order(ours, theirs):
    """Crews in both, not on the longest run both put in the same order."""
    common = sorted(set(ours) & set(theirs), key=lambda t: ours[t])
    seq = [theirs[t] or 0 for t in common]
    best, prev = [1] * len(seq), [-1] * len(seq)
    for i in range(len(seq)):
        for j in range(i):
            if seq[j] < seq[i] and best[j] + 1 > best[i]:
                best[i], prev[i] = best[j] + 1, j
    keep = set()
    i = max(range(len(seq)), key=lambda i: best[i]) if seq else -1
    while i >= 0:
        keep.add(i)
        i = prev[i]
    return [common[i] for i in range(len(common)) if i not in keep]


def compare(divisions, year_data, kind, aliases):
    divs = [d for d in divisions if not d.get("supernumerary")]
    names = [c for d in divs for c in d["crews"] if c]
    sizes = [sum(1 for c in d["crews"] if c) for d in divs]
    data = {(c["club"], c["number"]): c["positions"][DAY[kind]] for c in year_data["crews"]}
    ours, notes = {}, []
    for i, name in enumerate(names, 1):
        c = code(name, aliases)
        if c is None:
            # Composite crews are filed under their first club; match by place.
            hit = [k for k, p in data.items() if p == i]
            if hit:
                c = hit[0]
                notes.append(f"{name} at {i} is the data's {c[0]} {c[1]}")
            else:
                notes.append(f"unrecognised name {name!r} at {i}")
                continue
        if c in ours:
            notes.append(f"{name} listed twice, at {ours[c]} and {i}")
        else:
            ours[c] = i
    only_ours = sorted(set(ours) - set(data), key=lambda t: ours[t])
    only_data = sorted(set(data) - set(ours), key=lambda t: data[t] or 0)
    moved = out_of_order(ours, data)
    notes += [f"OURCs only: {names[ours[t] - 1]} at {ours[t]}" for t in only_ours]
    notes += [f"data only: {t[0]} {t[1]} at {data[t]}" for t in only_data]
    notes += [f"out of order: {t[0]} {t[1]}, OURCs {ours[t]}, data {data[t]}" for t in moved]
    if kind == "start" and year_data.get("divisions") and year_data["divisions"] != sizes:
        notes.append(f"division sizes differ: OURCs {sizes}, data {year_data['divisions']}")
    return notes


def main():
    aliases = yaml.safe_load((ROOT / "curated" / "clubs.yml").read_text())["aliases"]
    data = {}
    for f in (ROOT / "docs" / "data").glob("*-*.json"):  # the series, not clubs.json
        d = json.loads(f.read_text())
        for y in d["years"]:
            data[(d["event"], d["gender"], y["year"])] = y
    agree, lines = [], []
    for path in sorted((ROOT / "curated" / "ourcs").glob("*.yml")):
        doc = yaml.safe_load(path.read_text())
        for kind in DAY:
            for gender, divisions in (doc.get(kind) or {}).items():
                tag = f"{doc['event']} {gender} {doc['year']} {kind}"
                y = data.get((doc["event"], gender, doc["year"]), {})
                if "crews" not in y:
                    lines.append((tag, [f"no results in the data ({y.get('cancelled') or y.get('missing') or 'no entry'})"]))
                    continue
                if any(str(d["division"])[-1] in "ab" for d in divisions):
                    lines.append((tag, ["half divisions; not compared"]))
                    continue
                notes = compare(divisions, y, kind, aliases)
                (lines.append((tag, notes)) if notes else agree.append(tag))
    out = ["# OURCs orders compared with the data", "", f"Agree exactly: {len(agree)} orders.", ""]
    for tag, notes in lines:
        out += [f"## {tag}"] + [f"- {n}" for n in notes] + [""]
    text = "\n".join(out)
    print(f"{len(agree)} orders agree, {len(lines)} with differences")
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(text + "\n")
    else:
        print(text)


if __name__ == "__main__":
    main()
