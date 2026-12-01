"""Build the asteroid belt's point cloud and the names that go with it.

Source (downloaded, nothing typed in from memory):
  * JPL SBDB Query API - every numbered asteroid brighter than absolute magnitude H 15: its orbit,
    H, orbit class, number, name and provisional designation, and its diameter and albedo where
    measured (most from NEOWISE).

Writes, from that one query, so that the two always agree row for row:
  * public/data/solar/asteroids.bin   - 8 float32 per asteroid (the layout in asteroids.json), drawn
                                         and moved on the GPU (src/render/SmallBodies.ts)
  * public/data/solar/asteroids.json  - its count, epoch, layout and orbit classes
  * public/data/solar/asteroid-names.json - per asteroid, in the same order: number, name (null when
                                         it has none yet), provisional designation, diameter in km and
                                         albedo (null where not measured). Loaded only when an asteroid
                                         is tapped or searched for.

The asteroids drawn as worlds of their own (build_solar_system.py: diameter over 100 km, or H under
4.5) are left out here, as they always were. Run on its own (python3 pipeline/build_asteroids.py),
or from build_solar_system.py.
"""
from __future__ import annotations

import json
import math
import re
import struct

from common import OUT, write_json

DEST = OUT / "solar"
CLASSES = ["MBA", "IMB", "OMB", "MCA", "APO", "ATE", "AMO", "IEO", "TJN", "CEN", "TNO", "HYA", "PAA", "AST"]
REF_JD = 2461000.5
# the Gaussian gravitational constant, in degrees a day for a semi-major axis in AU
K_DEG = 0.01720209895 * 180 / math.pi
# "     1 Ceres (A801 AA)", "  1862 Apollo (1932 HA)", " 12345 (1993 FX3)"
FULL_NAME = re.compile(r"^\s*(\d+)\s*([^()]*?)\s*(?:\(([^)]*)\))?\s*$")


def big_ids(sbdb) -> set[str]:
    """The asteroids build_solar_system.py makes worlds of their own (the same two queries)."""
    ids: set[str] = set()
    for cdata in (["diameter|GT|100"], ["H|LT|4.5"]):
        for r in sbdb(["spkid"], {"sb-kind": "a", "sb-cdata": json.dumps({"AND": cdata})}):
            ids.add(str(r["spkid"]))
    return ids


def num(x):
    return None if x in (None, "") else float(x)


def build(sbdb, skip: set[str]) -> int:
    rows = sbdb(["spkid", "full_name", "a", "e", "i", "om", "w", "ma", "epoch", "H", "class", "diameter", "albedo"],
                {"sb-kind": "a", "sb-ns": "n", "sb-cdata": json.dumps({"AND": ["H|LT|15"]})})
    buf = bytearray()
    names = []
    albedos: dict[str, list[float]] = {}
    for r in rows:
        a, e = num(r["a"]), num(r["e"])
        if str(r["spkid"]) in skip:
            continue  # drawn as a world of its own
        if a is None or e is None or e >= 1 or a <= 0:
            continue
        m = FULL_NAME.match(r["full_name"] or "")
        if not m:
            raise ValueError(f"unexpected full_name {r['full_name']!r}")
        number, name, desig = int(m.group(1)), m.group(2) or None, m.group(3) or None
        nmot = K_DEG / a ** 1.5
        m_ref = (num(r["ma"]) + nmot * (REF_JD - num(r["epoch"]))) % 360.0
        cls = CLASSES.index(r["class"]) if r["class"] in CLASSES else len(CLASSES) - 1
        buf += struct.pack("<8f", a, e, num(r["i"]), num(r["om"]), num(r["w"]), m_ref, num(r["H"]), cls)
        d, p = num(r["diameter"]), num(r["albedo"])
        names.append([number, name, desig, round(d, 3) if d else None, round(p, 4) if p else None])
        if p:
            albedos.setdefault(CLASSES[cls], []).append(p)
    # the median albedo of each orbit class, from those measured: what the app takes for one never measured, to work its
    # size out from its brightness (an estimate, and said so); a class with fewer than 20 measured takes all classes' median
    every = sorted(x for v in albedos.values() for x in v)
    median = lambda v: sorted(v)[len(v) // 2]
    medians = {c: round(median(v) if len(v) >= 20 else every[len(every) // 2], 4) for c in CLASSES for v in [albedos.get(c, [])]}
    (DEST / "asteroids.bin").write_bytes(bytes(buf))
    write_json(DEST / "asteroids.json", {"count": len(names), "refEpochJd": REF_JD, "stride": 8,
                                          "layout": ["a_au", "e", "i_deg", "node_deg", "peri_deg", "M_at_ref_deg", "H", "class"],
                                          "classes": CLASSES, "frame": "ecliptic J2000, heliocentric",
                                          "names": "asteroid-names.json",
                                          "source": "JPL SBDB Query API: numbered asteroids with H < 15"})
    write_json(DEST / "asteroid-names.json", {"count": len(names), "layout": ["number", "name", "designation", "diameter_km", "albedo"],
                                               "source": "JPL SBDB Query API (diameters and albedos where measured, most by NEOWISE)",
                                               "albedoMedian": medians, "albedoMeasured": len(every),
                                               "rows": names})
    return len(names)


if __name__ == "__main__":
    from build_solar_system import sbdb as query

    n = build(query, big_ids(query))
    print(f"  {n} asteroids in the point cloud, named")
