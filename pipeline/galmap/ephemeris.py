"""The Solar System's planets and the Moon from JPL's planetary ephemeris DE440 (docs/PLANETS.md,
"Ephemeris"): Chebyshev series in the map's heliocentric galactic frame for the years 1850-2150,
written next to planets.json as `planets_ephem.bin`.

DE440 (Park et al. 2021, AJ 161, 105) is JPL's current planetary and lunar ephemeris; NAIF's
`de440s.bsp` covers 1849-12-26 to 2150-01-22. Its own series (days long, of high degree, meters
precise) would make a file of tens of megabytes for the map; each body is fitted anew with longer
intervals and the degree that reproduces DE440 to TOLERANCE_KM (planets) or MOON_TOLERANCE_KM
(the Moon, geocentric), checked between the nodes. The planets are heliocentric; the Earth is
written as the Earth-Moon barycentre (smoother), the app subtracts the Moon's share
(EARTH_MOON_RATIO of the geocentric Moon). Coefficients: the constant terms as float64, the others
as float32 (km); the layout is in `metadata`.
"""

from __future__ import annotations

import hashlib
import logging
import math
from pathlib import Path

import numpy as np

from .coords import A_G
from .download import CACHE_DIR, fetch

log = logging.getLogger(__name__)

URL = "https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/de440s.bsp"
FILE = CACHE_DIR / "ephemeris" / "de440s.bsp"
OUT_NAME = "planets_ephem.bin"

SOURCE_INFO = {
    "key": "jpl-de440",
    "title": "JPL planetary and lunar ephemeris DE440 (Park, Folkner, Williams & Boggs 2021, AJ 161, 105)",
    "citation": "The positions of the planets and the Moon from 1850 to 2150; NAIF SPK file de440s.bsp.",
    "url": "https://ssd.jpl.nasa.gov/planets/eph_export.html",
}

#: the years written (Julian dates, TDB): from 1850-01-01 in whole intervals up to 2150-01-01, inside
#: the file's span (each body's series ends at start + count * days)
START_JD = 2396758.5
END_JD = 2506331.5
#: how closely the series reproduce DE440 (km)
TOLERANCE_KM = 10.0
MOON_TOLERANCE_KM = 1.0
#: body: (NAIF target, interval length in days, the degrees to try in turn). The interval lengths
#: follow each body's period (a fraction of an orbit per interval), the degree is the lowest that
#: meets the tolerance everywhere.
BODIES = {
    "Mercury": (1, 32, range(10, 25)),
    "Venus": (2, 64, range(6, 20)),
    "Earth": (3, 64, range(6, 20)),  # the Earth-Moon barycentre
    "Mars": (4, 128, range(6, 20)),
    "Jupiter": (5, 256, range(6, 20)),
    "Saturn": (6, 256, range(6, 20)),
    "Uranus": (7, 512, range(8, 24)),
    "Neptune": (8, 512, range(8, 24)),
    "Moon": (301, 16, range(8, 20)),
}
#: the Moon's share of the Earth-Moon barycentre: GM_Moon / (GM_Earth + GM_Moon), DE440
EARTH_MOON_RATIO = 4902.800118 / (398600.435507 + 4902.800118)
#: GM (km^3/s^2, DE440) for the osculating orbits the app draws: the Sun's plus the planet's
GM_SUN = 132712440041.279419
GM = {
    "Mercury": 22031.868551, "Venus": 324858.592, "Earth": 398600.435507, "Mars": 42828.375816,
    "Jupiter": 126712764.1, "Saturn": 37940584.8418, "Uranus": 5794556.4, "Neptune": 6836527.10058,
    "Moon": 4902.800118,
}


def load(refresh: bool = False) -> Path:
    """The DE440 file (about 32 MB), cached."""
    return fetch(URL, FILE, refresh=refresh)


class _Positions:
    """Heliocentric (the Moon: geocentric) ICRF positions (km) from the SPK file."""

    def __init__(self, path: Path):
        from jplephem.spk import SPK

        self.kernel = SPK.open(str(path))
        self.seg = {(s.center, s.target): s for s in self.kernel.segments}

    def __call__(self, name: str, jd: np.ndarray) -> np.ndarray:
        seg = self.seg
        if name == "Moon":
            return seg[(3, 301)].compute(jd) - seg[(3, 399)].compute(jd)
        target = BODIES[name][0]
        return seg[(0, target)].compute(jd) - seg[(0, 10)].compute(jd)

    def close(self) -> None:
        self.kernel.close()


def _nodes(n: int) -> np.ndarray:
    """The n Chebyshev nodes of the first kind on [-1, 1]."""
    return np.cos(np.pi * (np.arange(n) + 0.5) / n)


def fit(positions, name: str, start: float, end: float, days: float, degrees, tolerance: float) -> tuple[int, np.ndarray, float]:
    """(degree, coefficients [interval, axis, k] in the galactic frame (km), largest error (km)) of
    the lowest degree that reproduces `positions` within `tolerance` on every interval, checked at
    points between the nodes."""
    # (whole intervals inside the window: each body's series ends a little before `end`)
    count = int(math.floor((end - start) / days))
    t0 = start + days * np.arange(count)
    check = np.linspace(-1, 1, 41)
    for degree in degrees:
        x = _nodes(degree + 1)
        jd = (t0[:, None] + (x[None, :] + 1) * days / 2).ravel()
        p = positions(name, jd)  # (3, count * nodes)
        p = (A_G @ p).reshape(3, count, degree + 1).transpose(1, 0, 2)  # (count, 3, nodes)
        coef = np.polynomial.chebyshev.chebfit(x, p.reshape(-1, degree + 1).T, degree).T.reshape(count, 3, degree + 1)
        jdc = (t0[:, None] + (check[None, :] + 1) * days / 2).ravel()
        truth = (A_G @ positions(name, jdc)).reshape(3, count, len(check)).transpose(1, 0, 2)
        # (checked as written: the constant terms in float64, the others in float32)
        stored = coef.copy()
        stored[:, :, 1:] = coef[:, :, 1:].astype(np.float32)
        approx = np.stack([np.polynomial.chebyshev.chebval(check, stored[:, a, :].T) for a in range(3)], axis=1)
        err = float(np.abs(approx - truth).max())
        if err <= tolerance:
            return degree, stored, err
    raise RuntimeError(f"{name}: no degree of {list(degrees)} reproduces DE440 to {tolerance} km in {days}-day intervals")


def build(out_dir: Path, refresh: bool = False) -> dict:
    """Writes planets_ephem.bin into `out_dir`; returns its description for planets.json."""
    positions = _Positions(load(refresh))
    try:
        bodies = {}
        c0_blocks, rest_blocks = [], []
        c0_offset = rest_offset = 0
        for name, (_target, days, degrees) in BODIES.items():
            tol = MOON_TOLERANCE_KM if name == "Moon" else TOLERANCE_KM
            degree, coef, err = fit(positions, name, START_JD, END_JD, days, degrees, tol)
            count = coef.shape[0]
            c0_blocks.append(coef[:, :, 0].astype("<f8").ravel())
            rest_blocks.append(coef[:, :, 1:].astype("<f4").ravel())
            bodies[name] = {"days": days, "degree": degree, "count": count, "c0": c0_offset, "rest": rest_offset,
                            "gm": GM_SUN + GM[name] if name != "Moon" else GM["Earth"] + GM["Moon"]}
            c0_offset += coef.shape[0] * 3
            rest_offset += coef.shape[0] * 3 * degree
            log.info("ephemeris: %s %d intervals of %d days, degree %d, largest error %.3f km", name, count, days, degree, err)
    finally:
        positions.close()
    c0 = np.concatenate(c0_blocks)
    rest = np.concatenate(rest_blocks)
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / OUT_NAME
    data = c0.tobytes() + rest.tobytes()
    path.write_bytes(data)
    log.info("ephemeris: %s, %d kB", path.name, path.stat().st_size // 1024)
    return {
        "file": OUT_NAME,
        # (the app asks for the file with it: a browser does not combine a cached file with a new planets.json)
        "hash": hashlib.sha256(data).hexdigest()[:16],
        "source": "JPL DE440",
        "start": START_JD,
        "end": END_JD,
        "units": "km, galactic frame; planets heliocentric (Earth: the Earth-Moon barycentre), the Moon geocentric",
        # (the float64 constant terms first: c0 values; then the float32 others)
        "c0Count": int(len(c0)),
        "earthMoonRatio": EARTH_MOON_RATIO,
        "bodies": bodies,
    }


def evaluate(meta: dict, data: bytes, name: str, jd: float) -> np.ndarray:
    """A body's galactic position (km) at a date from the written file (as the app computes it)."""
    b = meta["bodies"][name]
    c0 = np.frombuffer(data, "<f8", count=meta["c0Count"])
    rest = np.frombuffer(data, "<f4", offset=8 * meta["c0Count"])
    k = min(max(int((jd - meta["start"]) // b["days"]), 0), b["count"] - 1)
    x = 2 * (jd - (meta["start"] + k * b["days"])) / b["days"] - 1
    out = np.empty(3)
    for a in range(3):
        c = np.empty(b["degree"] + 1)
        c[0] = c0[b["c0"] + 3 * k + a]
        s = b["rest"] + (3 * k + a) * b["degree"]
        c[1:] = rest[s : s + b["degree"]]
        out[a] = np.polynomial.chebyshev.chebval(x, c)
    return out
