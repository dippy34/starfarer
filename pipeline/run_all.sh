#!/usr/bin/env bash
# Rebuild every engine data file from the original sources.
# Raw downloads are cached in data-raw/ (git-ignored); outputs go to public/data/.
set -euo pipefail
cd "$(dirname "$0")"
python3 -m pip install -q -r requirements.txt
python3 fetch_textures.py          # NASA/USGS planetary maps -> public/data/textures
python3 fetch_hires.py             # 8k maps, relief/water maps, Hubble OPAL giants, spectral colours
python3 fetch_moons_hires.py       # 4k maps of moons and dwarf planets from the full USGS mosaics
python3 build_sun_map.py           # NASA SVS maps of the whole Sun (STEREO + SDO, 304 Å) -> textures/sun.jpg
python3 build_tiles.py             # 16k tile pyramids for close-ups -> public/data/tiles
python3 build_thumbnails.py        # menu thumbnails rendered from the maps
python3 build_milkyway.py          # NASA SVS Deep Star Maps Milky Way -> public/data/sky
python3 fetch_atmospheres.py       # NASA fact sheets -> public/data/solar/atmospheres.json
python3 fetch_albedos.py           # NASA fact sheets: Bond albedos, sunlight, ground temperatures -> public/data/solar/albedos.json
python3 build_ephemeris.py         # JPL DE442S -> public/data/ephem
python3 build_solar_system.py      # PCK, GM, JPL satellite elements, SBDB, PDS rings -> public/data/solar
python3 fetch_horizons_moons.py    # JPL Horizons vectors for moon calibration (cached)
python3 build_solar_system.py      # second pass applies the Horizons calibration
python3 fetch_gaia.py              # Gaia DR3 100 pc subset (cached)
python3 build_stars.py             # AT-HYG + HYG + Gaia -> public/data/stars
# star temperatures (the downloads each in a directory of its own, read with python3 -I; see each script):
#   python3 -I build_teff_scales.py <Mamajek's table> <Martins 2005 .tex> <Crowther 2006 .tex>  -> teff_scales.json
#   python3 -I fetch_star_teff_gaia.py <athyg_40.csv.gz> <gaia dir>                             (Gaia DR3 ESP-HS)
#   python3 -I build_star_teff.py <athyg_40.csv.gz> <hyg_v44.csv.gz> <gaia dir>                -> stars/t, stars-teff-gaia
python3 build_blackholes.py         # BlackCAT + SIMBAD + published masses -> public/data/blackholes.json
python3 build_exoplanets.py        # NASA Exoplanet Archive -> public/data/exoplanets.json (with its own estimated-value marks)
python3 build_spacecraft.py        # JPL Horizons trajectories -> public/data/spacecraft.json
python3 build_galaxies.py          # SIMBAD nearby galaxies -> public/data/galaxies.json
python3 build_galaxy_masses.py     # z0MGS stellar masses + van der Marel et al. 2012's Local Group -> public/data/galaxy-masses.json
python3 build_deepsky.py           # SIMBAD + Sharpless/RCW nebulae and clusters -> public/data/deepsky.json
python3 build_terrain.py           # LOLA / MOLA / MESSENGER global heights -> public/data/terrain
python3 build_terrain_patches.py   # sharper LOLA 128 ppd / MOLA patches around landmarks (range requests)
python3 build_elevation.py         # LOLA / MOLA / ETOPO 15" / MESSENGER / Dawn cube-face height pyramids -> public/data/elevation
python3 build_catalog.py           # ~200,000 real objects (AT-HYG, CF4, OpenNGC, ATNF, TOIs, XRBcats, ...) -> public/data/catalog
