"""What the galaxies weigh, and how the Local Group's big three move: public/data/galaxy-masses.json

Sources (downloaded, or quoted from the paper with where):
  * z0MGS, the z = 0 Multiwavelength Galaxy Synthesis (Leroy et al. 2019, ApJS 244, 24; NASA/IPAC
    Infrared Science Archive): each galaxy's stellar mass from its WISE 3.4 micron light. A galaxy of
    public/data/galaxies.json takes the mass of the z0MGS galaxy within an arcminute of its centre,
    scaled to the app's own distance for it (a mass from light goes as the distance squared).
  * van der Marel et al. 2012, "The M31 Velocity Vector. III" (ApJ 753, 9; arXiv:1205.6865), the
    canonical model of the Milky Way, M31 and M33 (their tables 1 and 2): virial masses and NFW
    concentrations, disc masses and scale lengths, bulge masses and effective radii, the velocities of
    M31 and M33 in the Galactocentric rest frame (Paper II, arXiv:1205.6864, its frame: X from the Sun
    to the Galactic centre, Y the way the Sun goes round, Z to the north Galactic pole), and the way
    the discs of M31 and M33 turn (the side coming towards us, table 1).

Each galaxy's halo is worked out in the app from these (src/universe/GalaxyMass.ts): from the
stellar mass by Moster et al. 2013 where nothing else is known.
"""
from __future__ import annotations

import json
import math

from common import OUT, RAW, download, write_json

Z0MGS = "https://irsa.ipac.caltech.edu/data/WISE/z0MGS/catalogs/z0mgs_dr1_index_links.tbl"
GALAXIES = OUT / "galaxies.json"
DEST = OUT / "galaxy-masses.json"
MATCH_ARCMIN = 1.0

# van der Marel et al. 2012 III, table 2 ("canonical") and table 1. Masses in solar masses, lengths in kpc,
# velocities in km/s (Galactocentric). The approaching side as a position angle (N 0, E 90, S 180, W 270).
VDM2012 = {
    "Milky Way": {"mVir": 1.50e12, "cVir": 9.56, "disc": 0.75e11, "rd": 3.0, "bulge": 1.0e10, "rb": 0.6,
                  "vel": [0.0, 0.0, 0.0]},
    "Andromeda Galaxy": {"mVir": 1.50e12, "cVir": 9.56, "disc": 1.20e11, "rd": 5.0, "bulge": 1.9e10, "rb": 1.0,
                         "vel": [72.6, -69.7, 50.9], "approaching": 225.0},  # (SW)
    "Triangulum Galaxy": {"mVir": 0.150e12, "cVir": 11.37, "disc": 0.09e11, "rd": 1.3, "bulge": 0.0, "rb": 0.0,
                          "vel": [43.1, 101.3, 138.8], "approaching": 0.0},  # (N)
}


def read_ipac(path):
    """An IPAC table: its column names and its rows as dicts of strings (null as None)."""
    lines = path.read_text().split("\n")
    head = next(l for l in lines if l.startswith("|"))
    bars = [i for i, ch in enumerate(head) if ch == "|"]
    names = [head[bars[k] + 1:bars[k + 1]].strip() for k in range(len(bars) - 1)]
    rows = []
    for l in lines:
        if not l or l.startswith("|") or l.startswith("\\"):
            continue
        row = {}
        for k, n in enumerate(names):
            v = l[bars[k] + 1:bars[k + 1]].strip()
            row[n] = None if v in ("", "null") else v
        rows.append(row)
    return rows


def sep_arcmin(a1, d1, a2, d2):
    a1, d1, a2, d2 = map(math.radians, (a1, d1, a2, d2))
    c = math.sin(d1) * math.sin(d2) + math.cos(d1) * math.cos(d2) * math.cos(a1 - a2)
    return math.degrees(math.acos(max(-1.0, min(1.0, c)))) * 60


def main() -> None:
    rows = read_ipac(download(Z0MGS, RAW / "z0mgs_dr1_index_links.tbl", min_size=1_000_000))
    z0 = [r for r in rows if r["LOGMASS"] and r["DIST_MPC"]]
    gal = json.loads(GALAXIES.read_text())["galaxies"]
    out = []
    for name, m in VDM2012.items():
        out.append({"name": name, "from": "vdm2012", **m})
    for g in gal:
        if g["name"] in VDM2012:
            continue
        best = min(z0, key=lambda r: sep_arcmin(g["ra"], g["dec"], float(r["ra"]), float(r["dec"])))
        s = sep_arcmin(g["ra"], g["dec"], float(best["ra"]), float(best["dec"]))
        if s > MATCH_ARCMIN:
            continue
        d0 = float(best["DIST_MPC"]) * 1e6
        m_star = 10 ** float(best["LOGMASS"]) * (g["distPc"] / d0) ** 2
        out.append({"name": g["name"], "from": "z0mgs", "mStar": float(f"{m_star:.4g}"), "pgc": int(best["PGC"]),
                    "logMassZ0": round(float(best["LOGMASS"]), 3), "distZ0Mpc": round(d0 / 1e6, 3)})
    write_json(DEST, {
        "source": "z0MGS (Leroy et al. 2019; IRSA) stellar masses, at the app's distances; the Milky Way, M31 and M33 as van der Marel et al. 2012 (Paper III, canonical model)",
        "units": {"mass": "solar masses", "length": "kpc", "vel": "km/s, Galactocentric rest frame (Paper II)"},
        "galaxies": out,
    }, compact=False)
    print(f"  {len(out)} galaxies weighed ({sum(1 for o in out if o['from'] == 'z0mgs')} from z0MGS)")


if __name__ == "__main__":
    main()
