"""Import Anu Dudhia's data files into curated/results/, one file per event,
gender and year with results.

    python pipeline/import_anu.py [REPORT]

reads sources/anu/crews/ and sources/anu/years/ (Anu's files),
sources/bumpslive/ (bumps.live's files for 2019 on, from the data folder of
github.com/AuspeXeu/oxford-rowing), all of which git ignores, and
curated/ourcs/; writes curated/results/<event>-<gender>/<year>.yml
(overwriting them), and prints a report of everything it had to decide
(also written to REPORT, if given).

This was run once to make curated/results/, which is the data from then on,
corrected by hand. Run it again only to compare a fresh download of Anu's
files with the results: write into a scratch copy of the repository, or
review the diff before keeping anything, as it overwrites hand corrections.

Each year is built from its year file where there is one, with each crew
matched to its crew file by position; crews the crew files lack are named
from curated/clubs.yml. Years with no year file (2019 on) are built from the
crew files alone, with division sizes from the OURCs start order (or
bumps.live's, where OURCs raced in half divisions), and the crews whose
files are missing from bumps.live (see fill_from_bumpslive) or, where it has
no data (2026), from the OURCs orders (see fill_gaps). Where the year file
and a crew file give different positions, the year file is used, as it is
consistent across the whole year; where Anu's data and bumps.live differ,
Anu's is used and the difference reported, except that bumps.live decides
between two crews Anu puts in one place.
"""

import itertools
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import yaml

from sources import Crew, read_crew_file, read_year_file, year_file_positions

ROOT = Path(__file__).resolve().parent.parent
ANU, CURATED = ROOT / "sources" / "anu", ROOT / "curated"
RESULTS = CURATED / "results"
NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]
TRAILING_NUMERAL = re.compile(r"\s+(" + "|".join(NUMERALS) + r")$")
TITLES = {"eights": "Summer Eights", "torpids": "Torpids"}

# Corrections to Anu's year files, applied as they are read.
RENAMES = {
    # The year file names two crews "Keble & Wadham II" (12th and 17th) and
    # two "University & Merton" (7th and 18th); the lower ones are taken to
    # be Keble & Wadham III and University & Merton II.
    ("eights", "men", 1942): {17: "Keble & Wadham III", 18: "University & Merton II"},
}


def base_name(name):
    """A crew name without its crew number: "Keble II" -> "Keble"."""
    return TRAILING_NUMERAL.sub("", name).strip()


def crew_number(name):
    m = TRAILING_NUMERAL.search(name)
    return NUMERALS.index(m.group(1)) + 1 if m else 1


def load_crew_files():
    """{(event, gender, year): [(Crew, CrewYear)]}, for the years each crew raced."""
    years = defaultdict(list)
    for path in sorted((ANU / "crews").glob("*.txt")):
        event, crew, rows = read_crew_file(path)
        for row in rows:
            if not row.absent:
                years[(event, crew.gender, row.year)].append((crew, row))
    return years


def load_year_files():
    out = {}
    for path in sorted((ANU / "years").glob("*.txt")):
        yf = read_year_file(path)
        out[(yf.event, yf.gender, yf.year)] = yf
    return out


def clean(traj, n):
    """A year file's positions, with impossible ones (a withdrawn crew's,
    written as moves of 99 or more) as unknown."""
    return [p if 1 <= p <= n else None for p in traj]


def agrees(a, b):
    """Two position lists agree where both are known."""
    return len(a) == len(b) and all(x is None or y is None or x == y for x, y in zip(a, b))


def match_year(yf, rows, aliases=None):
    """The crew-file (crew, row) for each of a year file's crews, or None,
    and the crew-file crews left over: matched by exact positions first,
    then by positions agreeing where both are known. With aliases, a crew
    still unmatched is then matched by start position if its name is that
    club's and its crew number the same, so that a crew whose positions
    differ between the sources is reported rather than lost."""
    n = len(yf.crews)
    names = [name for name, _ in yf.crews]
    trajs = [clean(t, n) for _, t in year_file_positions(yf)]
    left = list(rows)
    out = [None] * n
    tests = [
        lambda i, crew, r: r.positions == trajs[i],
        lambda i, crew, r: agrees(trajs[i], r.positions),
    ]
    if aliases is not None:
        tests.append(lambda i, crew, r: r.positions[0] == trajs[i][0]
                     and aliases.get(base_name(names[i])) == crew.club
                     and crew_number(names[i]) == crew.number)
    for test in tests:
        for i in range(n):
            if out[i] is not None:
                continue
            for j, (crew, row) in enumerate(left):
                if test(i, crew, row):
                    out[i] = (crew, row)
                    left.pop(j)
                    break
    return out, left


class Report:
    def __init__(self):
        self.items = defaultdict(list)

    def add(self, category, text):
        self.items[category].append(text)

    def text(self):
        lines = []
        for category, items in self.items.items():
            lines.append(f"\n## {category}: {len(items)}\n")
            lines.extend(f"- {i}" for i in items)
        return "\n".join(lines)


def ourcs_orders(event, year):
    path = CURATED / "ourcs" / f"{event}-{year}.yml"
    return yaml.safe_load(path.read_text()) if path.exists() else {}


def ourcs_order(doc, kind, gender):
    """An OURCs order as (division sizes, crew names), leaving out empty
    places and supernumerary divisions; half divisions (Ia, Ib...) noted."""
    divisions = (doc.get(kind) or {}).get(gender) or []
    sizes, names, half = [], [], False
    for d in divisions:
        if d.get("supernumerary"):
            continue
        crews = [c for c in d["crews"] if c]
        sizes.append(len(crews))
        names += crews
        half = half or str(d["division"])[-1] in "ab"
    return sizes, names, half


def build():
    report = Report()
    clubs_yml = yaml.safe_load((CURATED / "clubs.yml").read_text())
    clubs, aliases = clubs_yml["clubs"], clubs_yml["aliases"]
    crews = load_crew_files()
    yfiles = load_year_files()
    for key, renames in RENAMES.items():
        for start, name in renames.items():
            _, moves = yfiles[key].crews[start - 1]
            yfiles[key].crews[start - 1] = (name, moves)

    def display(club, number):
        name = clubs.get(club, {}).get("name") or club
        return name if number == 1 else f"{name} {NUMERALS[number - 1]}"

    out = {}
    for key in sorted(set(crews) | set(yfiles)):
        event, gender, year = key
        label = f"{event} {gender} {year}"
        yf = yfiles.get(key)
        rows = crews.get(key, [])
        if yf is not None and yf.no_racing:
            continue
        notes = []
        if key in RENAMES:
            notes += [f"The year file names two crews alike; the one starting {s}th is taken to be {n}."
                      for s, n in RENAMES[key].items()]
        if yf is not None:
            entry = from_year_file(label, yf, rows, aliases, notes, report)
            entry["sources"] = "Anu Dudhia's year file" + (" and crew files" if rows else "")
            bl = bumpslive(event, gender, year)
            if bl:
                compare_with_bumpslive(label, entry["crews"], bl, report)
        elif rows:
            entry = from_crew_files(label, key, rows, aliases, display, notes, report)
        else:
            continue
        entry["notes"] = notes
        out[key] = entry
    return out, report


def from_year_file(label, yf, rows, aliases, notes, report):
    n = len(yf.crews)
    matched, leftover = match_year(yf, rows, aliases)
    for crew, row in leftover:
        report.add("Crew-file crews missing from the year file (left out)", f"{label}: {crew}, positions {row.positions}")
        notes.append(f"Anu's crew file for {crew.club} {crew.number} has this year (positions {row.positions}), "
                     f"but the year file doesn't; left out.")
    out_crews = []
    seen = Counter()
    for (name, traj), hit in zip(year_file_positions(yf), matched):
        traj = clean(traj, n)
        flags = [0] * yf.days
        if hit is not None:
            crew, row = hit
            positions = traj
            if row.days == yf.days:
                if not agrees(traj, row.positions):
                    report.add("Positions differ between the sources (year file used)",
                               f"{label}: {name} ({crew}): year file {traj}, crew file {row.positions}")
                    notes.append(f"{name}: Anu's year file has positions {traj}, the crew file {row.positions}; "
                                 f"the year file's are used, as the crew file's put two crews in one place.")
                else:
                    positions = [c if c is not None else y for c, y in zip(row.positions, traj)]
                flags = list(row.flags)
            else:
                report.add("Day counts differ between the sources (year file used)",
                           f"{label}: {name} ({crew}): year file {yf.days}, crew file {row.days}")
            club, number = crew.club, crew.number
        else:
            club = aliases.get(base_name(name))
            if club is None:
                report.add("Names with no club code", f"{label}: {name}")
                club = base_name(name)
            number = crew_number(name)
            positions = traj
        seen[(club, number)] += 1
        out_crews.append({"club": club, "number": number, "name": name, "positions": positions, "flags": flags})
    for crew, count in seen.items():
        if count > 1:
            report.add("The same crew twice in a year", f"{label}: {crew}")
    unknown = sum(1 for c in out_crews if None in c["positions"])
    if unknown:
        notes.append(f"{unknown} of {n} crews have positions that aren't known (shown as ~): "
                     f"Anu's 999, or a crew that withdrew.")
    return {"days": yf.days, "divisions": [size for size, _ in yf.divisions], "crews": out_crews}


def from_crew_files(label, key, rows, aliases, display, notes, report):
    event, gender, year = key
    days = max(r.days for _, r in rows)
    out_crews = []
    for crew, row in sorted(rows, key=lambda cr: cr[1].positions[0] or 10**6):
        positions, flags = list(row.positions), list(row.flags)
        if row.days == 0 and days:
            positions = positions * (days + 1)
            flags = [-1] * days
        elif row.days != days:
            report.add("Crews with a different number of days", f"{label}: {crew}: {row.days}, others {days}")
        out_crews.append({"club": crew.club, "number": crew.number, "name": display(crew.club, crew.number),
                          "positions": positions, "flags": flags})
    not_raced = [c for c in out_crews if days and all(f == -1 for f in c["flags"])]
    if not_raced:
        notes.append(f"{len(not_raced)} crews didn't race at all; they keep their start positions.")
    entry = {"days": days, "divisions": None, "crews": out_crews,
             "sources": "Anu Dudhia's crew files"}

    doc = ourcs_orders(event, year)
    sizes, names, half = ourcs_order(doc, "start", gender)
    bl = bumpslive(event, gender, year)
    if bl:
        resolve_duplicates(label, entry, bl, notes, report)
        compare_with_bumpslive(label, entry["crews"], bl, report)
    if names and not half:
        entry["divisions"] = sizes
        if bl and bl["divisions"] != sizes:
            report.add("Division sizes differ between OURCs and bumps.live (OURCs used)",
                       f"{label}: OURCs {sizes}, bumps.live {bl['divisions']}")
    elif bl:
        entry["divisions"] = bl["divisions"]
    if half:
        notes.append(f"High stream: only the top {len(names)} crews raced, in half divisions of "
                     f"{', '.join(map(str, sizes))} (OURCs's start order), the last of them the head of the "
                     f"next division as the sandwich boat. The others didn't race and keep their start positions. "
                     f"Division sizes are the usual ones, from bumps.live.")
    if entry["divisions"] is None:
        report.add("Years with no division sizes", f"{label}")
    if bl:
        fill_from_bumpslive(label, entry, bl, names if not half else [], aliases, display, notes, report)
    if names and not half:
        fill_gaps(label, entry, doc, gender, names, aliases, display, notes, report)
    places = sum(entry["divisions"]) if entry["divisions"] else max(c["positions"][0] for c in out_crews)
    starts = {c["positions"][0] for c in entry["crews"]}
    gaps = sorted(set(range(1, places + 1)) - starts)
    if gaps:
        report.add("Gaps left in the start order", f"{label}: {gaps}")
        notes.append(f"No crew is known at start positions {', '.join(map(str, gaps))}: "
                     f"its file is missing from Anu's data, and no other source fills it.")
    if bl:
        entry["sources"] += ", bumps.live"
    return entry


# bumps.live's club codes (OURCs's three-letter codes), as ours.
BUMPSLIVE_CODES = {
    "BAL": "ball", "BRC": "bras", "CHB": "chri", "COO": "corp", "EXC": "exet", "GTM": "grte",
    "HEC": "hert", "JEO": "jesu", "KEB": "kebl", "LMH": "lady", "LIN": "lina", "LIC": "linc",
    "MAG": "magd", "MAN": "mans", "MER": "mert", "NEC": "newc", "ORO": "orie", "OSG": "osle",
    "PMB": "pemb", "QCO": "quee", "REC": "reub", "RPC": "rege", "SAC": "sann", "SAY": "sant",
    "SBH": "sben", "SCO": "scat", "SEH": "sedm", "SHG": "shug", "SHI": "shil", "SJO": "sjoh",
    "SOM": "some", "SPC": "spet", "TMP": "temp", "TRO": "trin", "UCO": "univ", "WAD": "wadh",
    "WOO": "wolf", "WRO": "worc",
}


def bumpslive(event, gender, year):
    """bumps.live's data for a year (sources/bumpslive/<event>_<year>.json,
    from github.com/AuspeXeu/oxford-rowing), or None: division sizes, and
    {start: crew} with each crew's code, number (its place in its club's
    list), positions and flags (-1 where it didn't race). Only from 2019:
    before then bumps.live's data is taken from Anu's year files."""
    path = ROOT / "sources" / "bumpslive" / f"{event}_{year}.json"
    if year < 2019 or not path.exists():
        return None
    data = json.loads(path.read_text())
    divs = json.loads((path.parent / f"{event}_{year}_divs.json").read_text())
    crews = {}
    for code, lists in data.items():
        for number, c in enumerate(lists.get(gender, []), start=1):
            positions = [c["start"]]
            for m in c["moves"]:
                positions.append(positions[-1] - m["moves"])
            flags = [0 if m["status"] else -1 for m in c["moves"]]
            crews[c["start"]] = {"club": BUMPSLIVE_CODES[code], "number": number,
                                 "positions": positions, "flags": flags}
    if not crews:
        return None
    return {"divisions": [d["size"] for d in divs[gender]], "crews": crews}


def compare_with_bumpslive(label, crews, bl, report):
    """Report crews whose positions bumps.live gives differently."""
    by_crew = {(c["club"], c["number"]): c for c in bl["crews"].values()}
    for c in crews:
        b = by_crew.get((c["club"], c["number"]))
        if b is None:
            if c["positions"][0] in bl["crews"]:
                o = bl["crews"][c["positions"][0]]
                report.add("Crews bumps.live doesn't have (it has another crew in their place)",
                           f"{label}: {c['name']} at {c['positions'][0]}; bumps.live {o['club']} {o['number']}")
            else:
                report.add("Crews bumps.live doesn't have", f"{label}: {c['name']} at {c['positions'][0]}")
        elif b["positions"] != c["positions"]:
            report.add("Positions differ between Anu and bumps.live (Anu used)",
                       f"{label}: {c['name']}: Anu {c['positions']}, bumps.live {b['positions']}")


def resolve_duplicates(label, entry, bl, notes, report):
    """Where Anu's crew files put two crews in one start place, keep the one
    bumps.live has there."""
    crews = entry["crews"]
    for p, k in Counter(c["positions"][0] for c in crews).items():
        if k < 2:
            continue
        b = bl["crews"].get(p)
        here = [c for c in crews if c["positions"][0] == p]
        keep = [c for c in here if b and (c["club"], c["number"]) == (b["club"], b["number"])]
        if len(keep) != 1:
            report.add("Two crews in one place, not resolved", f"{label}: {', '.join(c['name'] for c in here)} at {p}")
            continue
        for c in here:
            if c is not keep[0]:
                crews.remove(c)
                notes.append(f"Anu's crew files put {c['name']} and {keep[0]['name']} both at {p}. bumps.live has "
                             f"{keep[0]['name']} there and no {c['name']}, so {c['name']} is left out.")
                report.add("Duplicate places resolved from bumps.live",
                           f"{label}: {c['name']} left out at {p}, {keep[0]['name']} kept")


def fill_from_bumpslive(label, entry, bl, ourcs_names, aliases, display, notes, report):
    """Fill the places Anu's crew files leave empty with bumps.live's crews,
    each day, where they fit the places the other crews leave."""
    crews, days = entry["crews"], entry["days"]
    places = sum(entry["divisions"]) if entry["divisions"] else len(bl["crews"])
    starts = {c["positions"][0] for c in crews}
    taken = {(c["club"], c["number"]) for c in crews}
    added = []
    for p in range(1, places + 1):
        if p in starts or p not in bl["crews"]:
            continue
        b = bl["crews"][p]
        if len(b["positions"]) != days + 1 or (b["club"], b["number"]) in taken:
            report.add("bumps.live crews that can't fill a gap", f"{label}: {b['club']} {b['number']} at {p}")
            continue
        clash = [d for d in range(days + 1) if any(c["positions"][d] == b["positions"][d] for c in crews)]
        if clash:
            report.add("bumps.live crews that can't fill a gap",
                       f"{label}: {b['club']} {b['number']} at {p}: place taken on day {clash[0]}")
            continue
        name = display(b["club"], b["number"])
        if p <= len(ourcs_names):
            o = ourcs_names[p - 1]
            if "/" in o:
                name = o  # a composite crew, as OURCs names it
            elif ourcs_code(o, aliases, set()) != (b["club"], b["number"]):
                report.add("bumps.live and OURCs name a crew differently",
                           f"{label}: at {p}, bumps.live {b['club']} {b['number']}, OURCs {o}")
        crew = {"club": b["club"], "number": b["number"], "name": name,
                "positions": list(b["positions"]), "flags": list(b["flags"])}
        crews.append(crew)
        taken.add((b["club"], b["number"]))
        added.append(crew)
    if added:
        crews.sort(key=lambda c: c["positions"][0])
        notes.append(f"{len(added)} crews whose files are missing from Anu's data are added from bumps.live "
                     f"(github.com/AuspeXeu/oxford-rowing): {', '.join(c['name'] for c in added)}.")
        report.add("Gaps filled from bumps.live", f"{label}: {', '.join(c['name'] for c in added)}")


def ourcs_code(name, aliases, taken):
    """The club code and crew number for an OURCs name. A composite crew
    ("Brasenose/St Peter's") is filed under its first club, with the next
    crew number that club hasn't used that year, as Anu files them."""
    base, number = base_name(name), crew_number(name)
    if "/" in base:
        first = base.split("/")[0].strip()
        club = aliases.get(first) or {"G.T.C.": "grte"}.get(first)
        number = 1
        while (club, number) in taken:
            number += 1
        return club, number
    return aliases.get(base), number


def fill_gaps(label, entry, doc, gender, names, aliases, display, notes, report):
    """Add the crews whose crew files are missing, from the OURCs orders.

    Each place the crew files leave empty at the start is the OURCs start
    order's crew there. Its position after each day is the place left empty
    that day: from OURCs's start order for the next day where there is one
    (2026), and otherwise by matching the crews to the empty places so as
    to move them as little as possible, then checked against the OURCs final
    finishing order.
    """
    crews, days = entry["crews"], entry["days"]
    n = len(names)
    starts = {c["positions"][0] for c in crews}
    gaps = [p for p in range(1, n + 1) if p not in starts]
    if not gaps:
        return
    taken = {(c["club"], c["number"]) for c in crews}
    new = []
    for p in gaps:
        club, number = ourcs_code(names[p - 1], aliases, taken)
        if club is None or (club, number) in taken:
            report.add("OURCs crews that can't fill a gap", f"{label}: {names[p - 1]} at {p}")
            return
        taken.add((club, number))
        name = names[p - 1] if "/" in names[p - 1] else display(club, number)
        new.append({"club": club, "number": number, "name": name, "positions": [p], "flags": [0] * days})

    free = []
    for d in range(days + 1):
        used = {c["positions"][d] for c in crews}
        free.append([p for p in range(1, n + 1) if p not in used])
        if len(free[d]) != len(new):
            report.add("OURCs crews that can't fill a gap", f"{label}: day {d}: {len(free[d])} free places for {len(new)} crews")
            return
    new_names = [names[g - 1] for g in gaps]

    # Where OURCs has the start order for the next day (2026), it fixes the
    # added crews' places after each day.
    fixed = {}
    for d, kind in enumerate(["day2", "day3", "day4"][:days - 1] + ["finish_saturday"], start=1):
        _, order, _ = ourcs_order(doc, kind, gender)
        where = {order[p - 1]: p for p in free[d] if p <= len(order)}
        if order and all(nm in where for nm in new_names):
            fixed[d] = tuple(where[nm] for nm in new_names)

    # The final finishing order (which also has re-inserted crews and the
    # like) puts each added crew between two crews in the data.
    _, final, _ = ourcs_order(doc, "finish", gender)
    end = {(c["club"], c["number"]): c["positions"][-1] for c in crews}
    codes = [ourcs_code(f, aliases, set()) if "/" not in f else None for f in final]
    bounds = []
    for c, nm in zip(new, new_names):
        if nm not in final:
            bounds.append((0, 10**6))
            continue
        k = final.index(nm)
        above = next((end[x] for x in reversed(codes[:k]) if x in end), 0)
        below = next((end[x] for x in codes[k + 1:] if x in end), 10**6)
        bounds.append((above, below))

    path = place_added_crews(free, fixed, bounds)
    if path is None:
        report.add("OURCs crews that can't fill a gap", f"{label}: no way to place them that bumps could give")
        return
    for i, c in enumerate(new):
        c["positions"] = [path[d][i] for d in range(days + 1)]
        lo, hi = bounds[i]
        if not lo < c["positions"][-1] < hi:
            report.add("Added crews out of order with OURCs's final finishing order",
                       f"{label}: {c['name']} finished {c['positions'][-1]}, OURCs puts it between {lo} and {hi}")
    crews.extend(new)
    crews.sort(key=lambda c: c["positions"][0])
    how = ("OURCs's start order for each day" if len(fixed) == days else
           "the places the other crews leave empty each day, moving them as little as possible "
           "while keeping to OURCs's final finishing order")
    notes.append(f"{len(new)} crews whose files are missing from Anu's data are added from OURCs's orders "
                 f"(start positions from the start order; positions after each day from {how}): "
                 f"{', '.join(c['name'] for c in new)}.")
    report.add("Gaps filled from the OURCs orders",
               f"{label}: {', '.join(c['name'] + ' ' + str(c['positions']) for c in new)}")


MAX_MOVE = 12


def place_added_crews(free, fixed, bounds):
    """The added crews' places on each day: free[d] are the places the other
    crews leave on day d, fixed[d] the places OURCs gives (if any), bounds the
    place each must finish between. Chooses the sequence that moves the crews
    least in all, keeping to the bounds where it can, by dynamic programming
    over the days; None if none moves each crew 12 places a day or fewer."""
    days = len(free) - 1
    best = {tuple(free[0]): (0, None)}
    history = [best]
    for d in range(1, days + 1):
        options = [fixed[d]] if d in fixed else itertools.permutations(free[d])
        options = list(options)
        nxt = {}
        for state, (cost, _) in best.items():
            for opt in options:
                step = 0
                for a, b in zip(state, opt):
                    if abs(a - b) > MAX_MOVE:
                        break
                    step += abs(a - b)
                else:
                    if d == days:
                        step += sum(1000 for p, (lo, hi) in zip(opt, bounds) if not lo < p < hi)
                    if opt not in nxt or cost + step < nxt[opt][0]:
                        nxt[opt] = (cost + step, state)
        if not nxt:
            return None
        best = nxt
        history.append(best)
    state = min(best, key=lambda s: best[s][0])
    path = [state]
    for d in range(days, 0, -1):
        state = history[d][state][1]
        path.append(state)
    return path[::-1]


def scalar(s):
    if s is None:
        return "~"
    if re.fullmatch(r"[A-Za-z][A-Za-z0-9 .'&/()-]*", s) and not s.endswith(":"):
        return s
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def dump(event, gender, year, entry):
    """One line per crew, so a change shows as a small diff."""
    title = f"{TITLES[event]} {year}, {gender}"
    lines = [f"# {title}.", f"# Imported from {entry['sources']}, then corrected by hand.", "",
             f"days: {entry['days']}"]
    div = entry["divisions"]
    lines.append(f"divisions: [{', '.join(map(str, div))}]" if div else "divisions: ~")
    lines.append("notes:" + ("" if entry["notes"] else " []"))
    lines += [f"  - {scalar(n)}" for n in entry["notes"]]
    lines += ["# Each crew: its club's code and crew number, its name that year, and",
              "# its position at the start and after each day (~ where not known).",
              "# flags, one for each day, where any isn't 0: -1 didn't race that day;",
              "# 1 bumped and was bumped back the same day.",
              "crews:"]
    for c in entry["crews"]:
        pos = ", ".join("~" if p is None else str(p) for p in c["positions"])
        item = f"club: {c['club']}, number: {c['number']}, name: {scalar(c['name'])}, positions: [{pos}]"
        if any(c["flags"]):
            item += f", flags: [{', '.join(map(str, c['flags']))}]"
        lines.append(f"  - {{{item}}}")
    return "\n".join(lines) + "\n"


def main():
    entries, report = build()
    for (event, gender, year), entry in entries.items():
        path = RESULTS / f"{event}-{gender}" / f"{year}.yml"
        path.parent.mkdir(parents=True, exist_ok=True)
        text = dump(event, gender, year, entry)
        back = yaml.safe_load(text)
        assert [c["positions"] for c in back["crews"]] == [c["positions"] for c in entry["crews"]], path
        assert [c["name"] for c in back["crews"]] == [c["name"] for c in entry["crews"]], path
        path.write_text(text)
    text = report.text()
    print(f"Wrote {len(entries)} files to {RESULTS.relative_to(ROOT)}/")
    print(text)
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(text + "\n")


if __name__ == "__main__":
    main()
