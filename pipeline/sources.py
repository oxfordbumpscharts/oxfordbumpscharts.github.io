"""Parsers for Anu Dudhia's bumps data files.

Crew files (<club>_<gender><number><event>.txt, such as ball_m1e.txt, kept
in sources/anu/crews/) hold one crew's history, one year per row:

    Year NDay Positions each day    ; Flags -1=norace, 1=bumped & got bumped
    2026   4  10  10   9   8   8   0   0   0   0

that is, the year, the number of days, the position at the start and after
each day (NDay + 1 numbers, overall places on the river), then a flag for
each day. 999 is a position that isn't known; a row of nothing but 999 is a
year the crew didn't race.

Year files (eYEARm.txt and the like, kept in sources/anu/years/; Anu stopped
making them after 2018) list every crew in start order with its net move each day,
in a few layouts; see read_year_file.
"""

import re
from dataclasses import dataclass, field
from pathlib import Path

UNKNOWN = 999
CREW_FILE = re.compile(r"^([a-z]{4})_([mw])(\d+)([et])\.txt$")
EVENTS = {"e": "eights", "t": "torpids"}
GENDERS = {"m": "men", "w": "women"}


@dataclass(frozen=True)
class Crew:
    """A crew, as Anu's files identify it: club code, gender, crew number."""

    club: str
    gender: str
    number: int

    def __str__(self):
        return f"{self.club} {self.gender[0]}{self.number}"


@dataclass
class CrewYear:
    """One row of a crew file."""

    year: int
    days: int
    positions: list  # NDay + 1 entries; None where unknown
    flags: list  # NDay entries: 0, -1 (no race that day) or 1 (bumped and got bumped)

    @property
    def absent(self):
        """True for a row of nothing but 999: the crew didn't race that year."""
        return all(p is None for p in self.positions)


def read_crew_file(path: Path):
    """Return (event, Crew, [CrewYear]) for one crew file."""
    m = CREW_FILE.match(path.name)
    if not m:
        raise ValueError(f"{path}: not a crew file name")
    club, g, number, e = m.groups()
    crew = Crew(club, GENDERS[g], int(number))
    rows = []
    for lineno, line in enumerate(path.read_text().splitlines()[1:], start=2):
        if not line.strip():
            continue
        values = [int(v) for v in line.split()]
        year, days = values[0], values[1]
        positions = [None if p == UNKNOWN else p for p in values[2:3 + days]]
        flags = values[3 + days:]
        # Most rows have a flag per day. A few files have none (all treated as
        # 0), and some rows have one more than the days, always 0, so the
        # extra one is dropped.
        if len(positions) != days + 1 or len(flags) not in (0, days, days + 1):
            raise ValueError(f"{path}:{lineno}: {len(values)} numbers for {days} days")
        if len(flags) == days + 1:
            if flags[-1] != 0:
                raise ValueError(f"{path}:{lineno}: a nonzero extra flag")
            flags = flags[:days]
        flags = flags or [0] * days
        rows.append(CrewYear(year, days, positions, flags))
    return EVENTS[e], crew, rows


@dataclass
class YearFile:
    event: str
    gender: str
    year: int
    title: str  # the first line, which sometimes gives the dates
    days: int
    divisions: list = field(default_factory=list)  # [(size, label)], head first
    crews: list = field(default_factory=list)  # [(name, [move per day])], start order
    no_racing: bool = False  # the "STARTING ORDER - NO RACING" layout


DIVISION = re.compile(r"^\s*(\d+)\s+(\D.*)$")
DIVISION_WORD = re.compile(r"\b(?:Div|DIV|Division)\b")
NO_RACING_DIVISION = re.compile(r"^\s*(.*\bDIV\b.*?)\s+(\d+)\s+crews\s*$")


def read_year_file(path: Path):
    """Read a year file, such as e2014m.txt, in any of its layouts:

    - the usual one: a title line, "NDay NDiv NCrew" (sometimes followed by
      "= NDay, NDiv, NCrew"), then division lines ("13  Men's Div I (6.45)")
      each followed by its crews, one per line with a net move per day;
    - "STARTING ORDER - NO RACING", for cancelled years: division lines
      ("MEN'S DIV I   12 crews") followed by crew names only.
    """
    m = re.match(r"^\s*([et])(\d{4})([mw])\.txt$", path.name)
    e, year, g = m.group(1), int(m.group(2)), m.group(3)
    lines = path.read_text(errors="replace").splitlines()
    yf = YearFile(EVENTS[e], GENDERS[g], year, lines[0].strip(), 0)
    if lines[1].strip().startswith("STARTING ORDER"):
        yf.no_racing = True
        for line in lines[2:]:
            if not line.strip():
                continue
            d = NO_RACING_DIVISION.match(line)
            if d:
                yf.divisions.append((int(d.group(2)), d.group(1).strip()))
            else:
                yf.crews.append((line.strip(), []))
        return yf

    header = [int(v) for v in lines[1].split("=")[0].split()]
    yf.days, ndiv, ncrew = header
    for lineno, line in enumerate(lines[2:], start=3):
        if not line.strip():
            continue
        d = DIVISION.match(line)
        if d and DIVISION_WORD.search(d.group(2)):
            yf.divisions.append((int(d.group(1)), d.group(2).strip()))
            continue
        parts = line.split()
        if yf.days:
            name, moves = " ".join(parts[:-yf.days]), [int(v) for v in parts[-yf.days:]]
        else:
            name, moves = line.strip(), []
        yf.crews.append((name, moves))
    if len(yf.divisions) != ndiv:
        raise ValueError(f"{path}: header says {ndiv} divisions, found {len(yf.divisions)}")
    if len(yf.crews) != ncrew:
        raise ValueError(f"{path}: header says {ncrew} crews, found {len(yf.crews)}")
    return yf


def year_file_positions(yf: YearFile):
    """Each crew's position at the start and after each day, from its moves."""
    out = []
    for start, (name, moves) in enumerate(yf.crews, start=1):
        pos = [start]
        for move in moves:
            pos.append(pos[-1] - move)
        out.append((name, pos))
    return out
