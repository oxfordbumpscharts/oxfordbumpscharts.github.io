"""Draft curated/ourcs/<event>-<year>.yml from that year's OURCs PDFs.

    python pipeline/ourcs_draft.py EVENT YEAR KIND=PDF... [--note TEXT]

for example

    python pipeline/ourcs_draft.py eights 2027 start=e27wed.pdf finish=e27fin.pdf

KIND is start (the first day's start order), day2 to day4 (the start order
on that day), finish_saturday (the order after the last day's racing, before
re-insertions) or finish (the final finishing order). --note is the year's
note from the OURCs historical results page, if any.

This is a best-effort script, to be adjusted when OURCs change their layout:
it needs pdfplumber (not in requirements.txt), and its output is a draft to
check against the PDFs and correct by hand before it is committed. The PDFs
themselves are not kept: put them under sources/ourcs/, which git ignores.

Each page of a PDF is a grid of blocks headed "Men's Div I (6:45)" and the
like, each followed by its numbered crews; words belong to the nearest
header above them in their column.

It corrects two kinds of misprint itself, and lists each correction in the
file: crew numbers that skip (only the order is kept), and long names cut
off at the column's width, which OURCs's finishing orders have done for
years ("St Catherine's III" printed as "St Catherine's II", "Green Templeton
II" as "Green Templeton I"). A cut-off name shows up as one crew twice, or
as a first crew numbered "I"; which crews they really are is decided from
the built data's final positions (docs/data), so run the build first.
"""

import argparse
import datetime
import itertools
import json
import re
from pathlib import Path

import pdfplumber
import yaml

ROOT = Path(__file__).resolve().parent.parent
NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]
KINDS = ["start", "day2", "day3", "day4", "finish_saturday", "finish"]
PAGES = {
    "eights": "https://ourcs.co.uk/racing/historical-results/summer-eights-historical-results/",
    "torpids": "https://ourcs.co.uk/racing/historical-results/torpids-historical-results/",
}

HEAD = re.compile(r"^(\*{0,2})(Men|Women)'?s$")
DIVNUM = re.compile(r"^([IVX]+[ab]?)(\*{0,2})$")
CREW = re.compile(r"^(\+?)(\d+)\.?\s+(.+)$")
# Split points inside a word: "VII(10.55)*" and "(12:15)Women's".
SPLIT = re.compile(r"(?<=[IVXab])(?=\()|(?<=\))(?=\*{0,2}(?:Wo)?[Mm]en)|(?<=\*)(?=\d)")
NOT_A_CREW = re.compile(r"Division|Rowing|Supernumerary|Re-?inserted|re-numbered|Race|Scan|OURCs|http|:$|/", re.I)
TRUNCATED = 17
# Curly quotes to straight ones, daggers (re-inserted crews) to +, the
# asterisk operator to *, and non-breaking spaces to plain ones.
ASCII = {0x2019: "'", 0x2018: "'", 0x2020: "+", 0x2021: "+", 0x2217: "*", 0x00A0: " "}


def norm(s):
    return s.translate(ASCII)


def split_words(words):
    out = []
    for w in words:
        text = norm(w["text"])
        cuts = [m.start() for m in SPLIT.finditer(text)]
        if not cuts:
            out.append({**w, "text": text})
            continue
        chars = w["chars"]
        bounds = [0] + cuts + [len(text)]
        for a, b in zip(bounds, bounds[1:]):
            if len(chars) == len(text):
                x0, x1 = chars[a]["x0"], chars[b - 1]["x1"]
            else:
                width = (w["x1"] - w["x0"]) / len(text)
                x0, x1 = w["x0"] + a * width, w["x0"] + b * width
            out.append({"text": text[a:b], "x0": x0, "x1": x1, "top": w["top"], "bottom": w["bottom"]})
    return out


def page_blocks(page, carry):
    """The page's division blocks, and its bottom row of headers.

    A page with no headers continues carry, the previous page's bottom row.
    """
    words = split_words(page.extract_words(x_tolerance=1.5, return_chars=True))
    heads, used = [], set()
    for i, w in enumerate(words):
        m = HEAD.match(w["text"])
        if not m or i + 2 >= len(words) or words[i + 1]["text"].lower() != "div":
            continue
        d = DIVNUM.match(words[i + 2]["text"])
        if not d:
            continue
        j = i + 3
        while j < len(words) and abs(words[j]["top"] - w["top"]) < 2 and words[j]["x0"] - words[j - 1]["x1"] < 8:
            j += 1
        time = " ".join(x["text"] for x in words[i + 3:j])
        x0 = w["x0"]
        # 2026 style: the time comes first, "(6.45) Women's Div I".
        if i and i - 1 not in used and re.match(r"^\(\d", words[i - 1]["text"]) and abs(words[i - 1]["top"] - w["top"]) < 2:
            x0, time = words[i - 1]["x0"], words[i - 1]["text"] + " " + time
            used.add(i - 1)
        stars = m.group(1) + d.group(2) + re.search(r"\**$", time).group(0)
        heads.append({"x0": x0, "top": w["top"], "block": {
            "gender": m.group(2).lower(), "division": d.group(1), "stars": stars,
            "time": time.strip("*() "), "crews": [], "numbers": [], "other": []}})
        used.update(range(i, j))
    new = list(heads)
    if not heads and carry:
        heads = [dict(h, top=-1) for h in carry]
    columns = []
    for c in sorted(h["x0"] for h in heads):
        if not columns or c - columns[-1] >= 25:
            columns.append(c)

    groups, colof = {}, {}
    order = sorted(range(len(words)), key=lambda i: (round(words[i]["top"]), words[i]["x0"]))
    for k, i in enumerate(order):
        w = words[i]
        cands = [c for c in columns if c - 22 <= w["x0"]]
        if i in used or not cands:
            continue
        col = max(cands)
        # A long name can run into the next column: a word right after the
        # previous one on its line, and not a number, stays in its column.
        if k and not w["text"][0].isdigit():
            p = words[order[k - 1]]
            if order[k - 1] in colof and abs(p["top"] - w["top"]) < 2 and w["x0"] - p["x1"] < 6:
                col = colof[order[k - 1]]
        colof[i] = col
        above = [h for h in heads if abs(h["x0"] - col) < 25 and h["top"] < w["top"] - 1]
        if above:
            groups.setdefault(id(max(above, key=lambda h: h["top"])), []).append(w)

    for h in heads:
        lines = []
        for w in sorted(groups.get(id(h), []), key=lambda w: (w["top"], w["x0"])):
            if lines and abs(lines[-1][-1]["top"] - w["top"]) < 3:
                lines[-1].append(w)
            else:
                lines.append([w])
        b = h["block"]
        for line in lines:
            line.sort(key=lambda w: w["x0"])
            # Notes beside the grid: words well to the right of the name.
            for k in range(2, len(line)):
                if line[k]["x0"] - line[k - 1]["x1"] > 20:
                    b["other"].append(" ".join(w["text"] for w in line[k:]))
                    line = line[:k]
                    break
            text = " ".join(w["text"] for w in line).strip()
            m = CREW.match(text)
            if h["top"] < 0:
                # On a continuation page, only crews that carry on the numbering.
                if m and int(m.group(2)) == len(b["crews"]) + 1:
                    b["crews"].append(m.group(3).strip("+ "))
                    b["numbers"].append(int(m.group(2)))
            elif m:
                b["crews"].append(m.group(3).strip("+ "))
                b["numbers"].append(int(m.group(2)))
            elif re.fullmatch(r"\d+", text):
                b["crews"].append(None)  # an empty place
                b["numbers"].append(int(text))
            elif text in ("+", "*", "**", "+,+", "SW."):
                pass
            elif b["crews"] and re.match(r"^[A-Z][a-z]", text) and not NOT_A_CREW.search(text):
                b["crews"].append(text.strip("+ "))  # its number is missing
                b["numbers"].append(None)
            else:
                b["other"].append(text)
    if new:
        low = max(h["top"] for h in new)
        carry = [h for h in new if abs(h["top"] - low) < 3]
    return [h["block"] for h in new], carry


def read_pdf(path):
    with pdfplumber.open(path) as pdf:
        blocks, carry = [], None
        for page in pdf.pages:
            bs, carry = page_blocks(page, carry)
            blocks += bs
    return blocks


def divkey(div):
    m = re.match(r"^([IVX]+)([ab]?)$", div)
    return (NUMERALS.index(m.group(1)), m.group(2))


def split_name(name):
    m = re.match(r"^(.*?)(?:\s+(" + "|".join(NUMERALS) + r"))?$", name)
    return m.group(1), NUMERALS.index(m.group(2)) + 1 if m.group(2) else 1


def with_number(base, n):
    return base if n == 1 else f"{base} {NUMERALS[n - 1]}"


def final_positions(event, gender, year):
    """{(club, number): final position} from the built data, if it has the year."""
    path = ROOT / "docs" / "data" / f"{event}-{gender}.json"
    if not path.exists():
        return {}
    for y in json.loads(path.read_text())["years"]:
        if y["year"] == year and "crews" in y:
            return {(c["club"], c["number"]): c["positions"][-1] for c in y["crews"]}
    return {}


def fix_truncated(event, year, kind, gender, divisions, aliases, corrections):
    """Restore long names cut off at the column's width (17 or 18 characters,
    depending on the letters).

    A cut-off name either reads as a first crew with "I" ("Green Templeton I",
    from II or III) or repeats another crew ("St Catherine's II", from III).
    Each such group of long names is matched to the crews it could be,
    choosing the assignment closest to the data's final positions.
    """
    flat = [(d, i) for d, div in enumerate(divisions) for i, name in enumerate(div["crews"]) if name]
    names = [divisions[d]["crews"][i] for d, i in flat]
    finals = None
    for base in sorted({split_name(n)[0] for n in names if len(n) >= TRUNCATED}):
        group = [k for k, n in enumerate(names) if len(n) >= TRUNCATED and split_name(n)[0] == base]
        printed = [split_name(names[k])[1] for k in group]
        others = {split_name(n)[1] for k, n in enumerate(names) if k not in group and split_name(n)[0] == base}
        clash = len(set(printed)) < len(printed) or any(p in others for p in printed)
        if not clash and not names[group[0]].endswith(" I"):
            continue
        club = aliases.get(base)
        if finals is None:
            finals = final_positions(event, gender, year)

        def options(k):
            # The printed name, unless it reads "I"; or any longer one it cuts down to.
            n = split_name(names[k])[1]
            out = [] if names[k].endswith(" I") else [n]
            out += [m for m in range(1, len(NUMERALS) + 1)
                    if m != n and len(with_number(base, m)) > len(names[k])
                    and with_number(base, m).startswith(names[k])]
            return [m for m in out if m not in others]

        best = None
        for nums in itertools.product(*(options(k) for k in group)):
            if len(set(nums)) < len(nums):
                continue
            cost = sum(abs(finals[(club, m)] - (k + 1)) if finals.get((club, m)) else 1000
                       for k, m in zip(group, nums))
            if best is None or cost < best[0]:
                best = (cost, nums)
        if best is None or best[0] >= 1000:
            corrections.append(f"{kind}, {gender}: {', '.join(names[k] for k in group)} look cut off at "
                               f"the column's width, but the data can't say which crews they are; not changed")
            continue
        for k, m in zip(group, best[1]):
            fixed = with_number(base, m)
            if fixed != names[k]:
                d, i = flat[k]
                divisions[d]["crews"][i] = fixed
                corrections.append(f"{kind}, {gender} Div {divisions[d]['division']}: {names[k]} -> {fixed} "
                                   f"(cut off at the column's width)")


def orders_from(path, kind, event, year, aliases, corrections, notes):
    blocks = read_pdf(path)
    if not blocks:
        notes.append(f"{kind}: no text could be read from the PDF")
        return None
    out = {}
    for gender in ("men", "women"):
        divisions = []
        for b in sorted((b for b in blocks if b["gender"] == gender), key=lambda b: divkey(b["division"])):
            nums = b["numbers"]
            if nums != list(range(1, len(nums) + 1)):
                corrections.append(f"{kind}, {gender} Div {b['division']}: numbered {nums}; kept in order, renumbered")
            div = {"division": b["division"]}
            if b["time"]:
                div["time"] = b["time"]
            if b["stars"].startswith("**"):
                div["supernumerary"] = True
            elif b["stars"]:
                div["rowing_on"] = True
            div["crews"] = b["crews"]
            divisions.append(div)
        if divisions:
            fix_truncated(event, year, kind, gender, divisions, aliases, corrections)
            out[gender] = divisions
    return out


def scalar(s):
    if s is None:
        return "~"
    if re.fullmatch(r"[A-Za-z][A-Za-z0-9 .'&/()-]*", s) and ": " not in s and not s.endswith(":"):
        return s
    return json.dumps(s)


def dump(doc):
    """YAML with one line per division, so it reads like the PDF."""
    lines = [f"# {doc['title']}", f"# Transcribed from the OURCs orders on {doc['source']}",
             f"# (retrieved {doc['retrieved']}), then checked and corrected by hand.", ""]
    lines += [f"event: {doc['event']}", f"year: {doc['year']}"]
    if doc.get("note"):
        lines.append(f"note: {scalar(doc['note'])}")
    lines.append("corrections:" + ("" if doc["corrections"] else " []"))
    lines += [f"  - {scalar(c)}" for c in doc["corrections"]]
    if doc["notes"]:
        lines.append("notes:")
        lines += [f"  - {scalar(c)}" for c in doc["notes"]]
    for kind in KINDS:
        if kind not in doc["orders"]:
            continue
        lines += ["", f"{kind}:"]
        for gender, divisions in doc["orders"][kind].items():
            lines.append(f"  {gender}:")
            for div in divisions:
                head = [f"division: {div['division']}"]
                if "time" in div:
                    head.append(f"time: {scalar(div['time'])}")
                for flag in ("rowing_on", "supernumerary"):
                    if div.get(flag):
                        head.append(f"{flag}: true")
                crews = ", ".join(scalar(c) for c in div["crews"])
                lines.append(f"    - {{{', '.join(head)}, crews: [{crews}]}}")
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("event", choices=["eights", "torpids"])
    ap.add_argument("year", type=int)
    ap.add_argument("pdfs", nargs="+", help="KIND=PDF")
    ap.add_argument("--note")
    args = ap.parse_args()

    clubs = yaml.safe_load((ROOT / "curated" / "clubs.yml").read_text())
    aliases = clubs["aliases"]
    corrections, notes, orders = [], [], {}
    for item in args.pdfs:
        kind, path = item.split("=", 1)
        if kind not in KINDS:
            raise SystemExit(f"unknown kind {kind}; use one of {', '.join(KINDS)}")
        got = orders_from(Path(path), kind, args.event, args.year, aliases, corrections, notes)
        if got:
            orders[kind] = got
    title = {"eights": "Summer Eights", "torpids": "Torpids"}[args.event]
    doc = {"title": f"{title} {args.year}", "source": PAGES[args.event], "event": args.event,
           "year": args.year, "note": args.note, "corrections": corrections, "notes": notes,
           "orders": orders, "retrieved": datetime.date.today().isoformat()}
    text = dump(doc)
    # The output must read back as the same data.
    back = yaml.safe_load(text)
    for kind in orders:
        for gender, divisions in orders[kind].items():
            assert [d["crews"] for d in back[kind][gender]] == [d["crews"] for d in divisions], (kind, gender)
    out = ROOT / "curated" / "ourcs" / f"{args.event}-{args.year}.yml"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text)
    print(f"Wrote {out.relative_to(ROOT)}: {len(corrections)} corrections")
    for c in corrections + notes:
        print(f"  {c}")


if __name__ == "__main__":
    main()
