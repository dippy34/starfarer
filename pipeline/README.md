# Data pipeline

Reproducibly turns the original catalogues into the compact, streamable files in `public/data/`.
Raw downloads are cached in `data-raw/` (git-ignored, ~0.5 GB). Run everything with:

```bash
bash pipeline/run_all.sh        # or: npm run data
```

| Script | Input | Output |
|---|---|---|
| `fetch_textures.py` | NASA / USGS global maps, spacecraft full-disk images | `textures/*.jpg`, `textures/manifest.json` (credits, longitude convention, measured disk colours) |
| `build_ephemeris.py` | JPL DE442S (`de442s.bsp`) | `ephem/de442s_YYYY.bin` (10-year Chebyshev chunks; c0 float64, higher terms float32) + `index.json` with the measured reconstruction error (≤1.7 km planets, 8 m Moon) |
| `build_solar_system.py` | NAIF pck00011 / gm_de440 / naif0012, JPL satellite elements & physical parameters, JPL approximate planet elements, SBDB (large bodies, all comets; the numbered asteroids through `build_asteroids.py`), PDS Voyager ring profile | `solar/system.json`, `solar/comets.json`, `solar/rings.json`, `textures/saturn_rings.png` |
| `build_binaries.py` | ORB6 orbits (graded 1 to 3) of pairs A-B whose both stars are in the named list (the primary by its HD or Hipparcos number, the secondary by its Gliese name, else the named star seen within three apoastra at the secondary's brightness) | `stars/binaries.json` |
| `build_galaxy_masses.py` | z0MGS stellar masses (IRSA: Leroy et al. 2019) of the galaxies of galaxies.json within an arcminute, scaled to the app's distances; the Milky Way, M31 and M33 as van der Marel et al. 2012's canonical model (its tables 1 and 2, quoted) | `galaxy-masses.json` |
| `build_asteroids.py` | SBDB: every numbered asteroid brighter than H 15, with its name, designation, and diameter and albedo where measured (run on its own, or by `build_solar_system.py`) | `solar/asteroids.bin`, `solar/asteroids.json`, `solar/asteroid-names.json` (the same order: names, sizes, each orbit class's median albedo) |
| `fetch_horizons_moons.py` | JPL Horizons vectors for 74 moons (1950–2100, three incommensurate samplings) | `data-raw/horizons_moons.json` (used by the second `build_solar_system.py` pass) |
| `fetch_hires.py` | Blue Marble 21600, NOAA ETOPO 2022, SVS Moon Kit (LROC 8k, LOLA), USGS Viking/MOLA/MESSENGER GeoTIFFs (only the needed rows, via HTTP range requests), Cassini PIA07782, Hubble OPAL FITS maps, Karkoschka albedo spectra (PDS GBAT_0001) | `textures/*_8k.jpg`, `textures/*_relief_4k.jpg` (normal map, Earth water mask), `textures/saturn|uranus|neptune.jpg`, `spectralColors` in the manifest |
| `build_sun_map.py` | NASA SVS 3851, "STEREO+SDO: Around the Sun for 81 Days": three of its 4096 × 2048 maps of the whole Sun at 304 Å | `textures/sun.jpg` (the Sun's face: brightness pattern, each longitude from the frame in which it is sharpest) and `maps.sun` in the manifest (credit, the active regions) |
| `build_thumbnails.py` | the maps above | `textures/thumbs.jpg` + `thumbs.json` (VR menu) |
| `build_milkyway.py` | NASA SVS Deep Star Maps 2020 `milkyway_2020_4k.exr` (+ `hiptyc` layer and AT-HYG to measure its brightness response) | `sky/milkyway_4k.jpg`, `sky/manifest.json` |
| `fetch_atmospheres.py` | NASA NSSDCA planetary fact sheets | `solar/atmospheres.json` |
| `fetch_albedos.py` | NASA NSSDCA planetary fact sheets (Bond albedos, sunlight at the mean distance, black-body temperatures, the ground's temperature and pressure under thick air) | `solar/albedos.json` |
| `fetch_gaia.py` | ESA Gaia Archive TAP (Gaia DR3, d < 100 pc subset) | `data-raw/gaia_dr3_100pc.csv` |
| `build_terrain.py` | SVS LOLA LDEM 16 ppd, USGS MOLA 463 m and MESSENGER 665 m DEMs, NOAA ETOPO 2022 60″, Dawn Ceres HAMO DTM (`earth` or `ceres` alone: `python3 build_terrain.py earth`) | `terrain/{moon,mars,mercury,earth,ceres}.png` (16-bit heights in RGB, 2048x1024) + `terrain/terrain.json` |
| `build_terrain_patches.py` | PDS LOLA `LDEM_128.IMG` and the MOLA 463 m mosaic, read row by row with range requests; ETOPO 2022 15″ tiles for Earth (`earth` alone: `python3 build_terrain_patches.py earth`) | `terrain/patches/*.png` around the landmarks, listed in `terrain/terrain.json` |
| `build_stars.py` | AT-HYG v4.0, HYG v4.4, the Gaia subset | `stars/` (CC BY-SA 4.0) and `stars-gaia/` (CC BY-NC 3.0 IGO): brightest-first octree tiles, `named.json` |
| `build_exoplanets.py` | NASA Exoplanet Archive, `pscomppars` (TAP) | `exoplanets.json`: confirmed planets by host star; each planet's `est` lists what was estimated, by this script (Kepler's third law, Chen & Kipping 2017) or by the archive itself (`mass`: from the size; `massMin`: only the least mass, "Msini"; `radius`: worked out from the mass) |
| `mark_estimates.py` | the same table's `pl_bmassprov` and `pl_rade_reflink` | adds the archive's own "worked out, not measured" marks to the `exoplanets.json` there is, changing nothing else (27 Nov 2026: 2,951 masses from the size, 913 least masses, 1,519 sizes) |

## Moon calibration

JPL's published satellite mean elements describe orbit shape and orientation well, but their mean
longitudes drift (and the Saturnian rows use a different longitude origin). For every moon with a
measured size, `build_solar_system.py` compares the mean-element model with JPL Horizons and fits:

* the orbit pole (inclination, node and node rate) where it is well determined,
* corrections to the mean longitude (offset, rate, quadratic term, and one libration term when a
  periodogram finds one — e.g. the Mimas–Tethys resonance),
* the sign/interpretation of the published precession rates,

choosing the candidate with the lowest error. Distant or Sun-perturbed moons (Triton, Titan, Iapetus,
Hyperion, the Jovian irregulars, …) instead use Horizons osculating elements every 91.3 days. The
runtime model in `src/universe/SolarSystem.ts` is a line-by-line mirror of `satellite_position()`;
`tests/astro.test.ts` checks it against independent Horizons vectors.
