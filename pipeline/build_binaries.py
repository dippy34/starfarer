"""Build the orbits of double stars whose two stars the app has by name: each pair's partner goes round it on its measured orbit.

Source (downloaded, nothing typed in from memory):
  * The Sixth Catalog of Orbits of Visual Binary Stars (ORB6; W. I. Hartkopf, B. D. Mason, R. A. Matson, US Naval
    Observatory, kept at Georgia State University): orb6orbits.txt, its columns as orb6format.txt gives them.

Kept: orbits graded 1 to 3 ("definitive", "good", "reliable") of a pair A-B (the components AB, or none named),
whose primary is a star of public/data/stars/named.json by its HD number (or its Hipparcos one), and whose secondary
is too: found by the primary's Gliese name with its A made B ("Gl 244A": "Gl 244B"), else as the one named star seen
within three apoastra of the primary whose brightness is the catalogue's for the secondary to a magnitude and a half.
Where an orbit is given more than once, the best graded, then the latest.

Writes public/data/stars/binaries.json: per pair, the two stars by their first names, and the orbit as published:
period (years), semi-major axis (arcseconds), inclination, node and periastron argument (degrees), the periastron's
date (Julian date), the eccentricity, the grade, whether the node is the ascending one (else it may be the other), and
the reference code.
"""
from __future__ import annotations

import json
import math
import re

from common import OUT, RAW, download, write_json

ORB6 = "http://www.astro.gsu.edu/wds/orb6/orb6orbits.txt"
NAMED = OUT / "stars" / "named.json"
DEST = OUT / "stars" / "binaries.json"

# the Julian date of a fractional Besselian year (Lieske 1979: B = 1900.0 + (JD - 2415020.31352) / 365.242198781)
def besselian_jd(b: float) -> float:
    return 2415020.31352 + (b - 1900.0) * 365.242198781


def cut(line: str, start: int, width: int) -> str:
    """The text of a fixed-width column (1-based start, as orb6format.txt gives it)."""
    return line[start - 1:start - 1 + width]


def number(s: str):
    s = s.strip()
    try:
        return float(s)
    except ValueError:
        return None


def parse(line: str) -> dict | None:
    p, pu = number(cut(line, 81, 12)), cut(line, 93, 1)
    a, au = number(cut(line, 106, 9)), cut(line, 115, 1)
    t, tu = number(cut(line, 163, 12)), cut(line, 175, 1)
    inc, node, e, w = number(cut(line, 126, 8)), number(cut(line, 144, 8)), number(cut(line, 188, 8)), number(cut(line, 206, 8))
    grade = number(cut(line, 234, 1))
    if None in (p, a, t, inc, node, e, w, grade):
        return None
    years = {"y": 1.0, "d": 1 / 365.25, "c": 100.0}.get(pu)
    arcsec = {"a": 1.0, "m": 1e-3, "M": 60.0}.get(au)
    jd = {"y": besselian_jd(t), "d": t + 2400000.0, "m": t + 2400000.5, "c": besselian_jd(t * 100)}.get(tu)
    if years is None or arcsec is None or jd is None:
        return None
    hd, hip = number(cut(line, 52, 6)), number(cut(line, 59, 6))
    return {
        "wds": cut(line, 20, 10).strip(), "dd": cut(line, 31, 14).strip(), "hd": int(hd) if hd else None, "hip": int(hip) if hip else None,
        "v1": number(cut(line, 67, 5)), "v2": number(cut(line, 74, 5)),
        "P": p * years, "a": a * arcsec, "i": inc, "node": node, "ascending": cut(line, 152, 1) == "*",
        "T": jd, "e": e, "omega": w, "grade": int(grade), "ref": cut(line, 238, 8).strip(),
    }


def main() -> None:
    raw = download(ORB6, RAW / "orb6orbits.txt", min_size=100_000)
    lines = raw.read_text(encoding="latin-1").split("\n")
    named = json.loads(NAMED.read_text())
    layout = named["layout"]
    col = {k: layout.index(k) for k in ("names", "x_pc", "y_pc", "z_pc", "absMag")}
    stars = named["stars"]
    by_name: dict[str, int] = {}
    for i, s in enumerate(stars):
        for n in s[col["names"]]:
            by_name.setdefault(n, i)
    pos = [(s[col["x_pc"]], s[col["y_pc"]], s[col["z_pc"]]) for s in stars]
    # (the stars by their direction, in cells of a hundredth of a radian, 34 arcminutes: a partner is looked for in its
    # primary's cell and those round it)
    CELL = 0.01
    def cell_of(i: int) -> tuple[int, int, int]:
        d = math.dist(pos[i], (0, 0, 0)) or 1.0
        return tuple(round(x / d / CELL) for x in pos[i])
    cells: dict[tuple[int, int, int], list[int]] = {}
    for i in range(len(stars)):
        cells.setdefault(cell_of(i), []).append(i)
    def around(i: int) -> list[int]:
        cx, cy, cz = cell_of(i)
        return [j for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1) for j in cells.get((cx + dx, cy + dy, cz + dz), [])]

    def apparent(i: int) -> float:
        d = math.dist(pos[i], (0, 0, 0))
        return stars[i][col["absMag"]] + 5 * math.log10(max(d, 1e-6) / 10)

    def angle(i: int, j: int) -> float:
        """The angle between two stars as seen from the Sun, in arcseconds."""
        u, v = pos[i], pos[j]
        nu, nv = math.dist(u, (0, 0, 0)), math.dist(v, (0, 0, 0))
        c = sum(x * y for x, y in zip(u, v)) / (nu * nv)
        return math.degrees(math.acos(max(-1.0, min(1.0, c)))) * 3600

    best: dict[tuple[int, int], dict] = {}
    for line in lines:
        if len(line) < 240 or not line[:1].isdigit():
            continue
        o = parse(line)
        if not o or o["grade"] > 3:
            continue
        # (the components at the end of the discoverer's designation: "AGC   1AB" is A-B; "LDS 494AC", "CHR 135Aa,Ab" are not)
        comps = re.search(r"([A-Z][a-z]?,[A-Z][a-z]?|[A-Z]{2})$", o["dd"].replace(" ", ""))
        if comps and comps.group(1) != "AB":
            continue
        a_i = by_name.get(f"HD {o['hd']}") if o["hd"] else None
        if a_i is None and o["hip"]:
            a_i = by_name.get(f"HIP {o['hip']}")
        if a_i is None:
            continue
        b_i = None
        for n in stars[a_i][col["names"]]:
            m = re.fullmatch(r"(Gl|GJ) (\d+(?:\.\d+)?)A", n)
            if m and f"{m.group(1)} {m.group(2)}B" in by_name:
                b_i = by_name[f"{m.group(1)} {m.group(2)}B"]
                break
        if b_i is None and o["v2"] is not None:
            reach = 3 * o["a"] * (1 + o["e"])
            near = [j for j in around(a_i) if j != a_i and angle(a_i, j) < max(reach, 1.0)]
            near = [j for j in near if abs(apparent(j) - o["v2"]) < 1.5]
            if near:
                b_i = min(near, key=lambda j: angle(a_i, j))
        if b_i is None or b_i == a_i:
            continue
        key = (a_i, b_i)
        have = best.get(key)
        if have is None or (o["grade"], -o["T"]) < (have["grade"], -have["T"]):
            best[key] = o
    pairs = []
    for (a_i, b_i), o in sorted(best.items(), key=lambda kv: stars[kv[0][0]][col["names"]][0]):
        pairs.append({
            "primary": stars[a_i][col["names"]][0], "secondary": stars[b_i][col["names"]][0], "wds": o["wds"],
            "P": round(o["P"], 6), "a": round(o["a"], 6), "i": o["i"], "node": o["node"], "ascending": o["ascending"],
            "T": round(o["T"], 4), "e": o["e"], "omega": o["omega"], "grade": o["grade"], "ref": o["ref"],
        })
    write_json(DEST, {
        "source": "Sixth Catalog of Orbits of Visual Binary Stars (ORB6), US Naval Observatory / Georgia State University: orbits graded 1 to 3",
        "units": {"P": "years", "a": "arcseconds", "i": "degrees", "node": "degrees", "omega": "degrees", "T": "Julian date of periastron"},
        "pairs": pairs,
    })
    print(f"  {len(pairs)} double stars with both stars named")


if __name__ == "__main__":
    main()
