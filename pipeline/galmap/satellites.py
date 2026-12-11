"""The moons' positions from JPL's satellite ephemerides (docs/PLANETS.md, "Moons"), through JPL
Horizons: each moon's planet-centred position and velocity (ICRF) at steady steps, fitted as pieces
of precessing ellipses and written next to planets.json as `moons_ephem.bin`.

A piece holds a, e, the inclination, the node, the longitude of the periapsis and the mean
longitude about its middle: the node and the periapsis turn at steady rates, the mean longitude
runs with a steady acceleration. They are relative to the moon's reference plane of JPL's mean
elements (its Laplace plane, its planet's equator or the ecliptic: the plane its orbit precesses
about), the node counted from that plane's ascending node on the ICRF equator (moons.orbit_vectors).
Each moon's years are split in halves until every piece reproduces JPL's positions to a fraction
of the semi-major axis (TOLERANCES; SMALL_TOLERANCE for the small moons, which JPL knows less well).

The moons with a known radius are fitted over DE440's years (ephemeris.START_JD to END_JD), the
small ones around the present (SMALL_START_JD to SMALL_END_JD); each moon within the years its
ephemeris covers. The app continues a moon's first and last piece beyond them.
"""

from __future__ import annotations

import hashlib
import logging
import math
import multiprocessing
import os
import re
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

from . import ephemeris, moons
from .coords import A_G
from .download import CACHE_DIR, request

log = logging.getLogger(__name__)

API = "https://ssd.jpl.nasa.gov/api/horizons.api"
DIR = CACHE_DIR / "moons" / "horizons"
LIST_FILE = DIR / "major_bodies.txt"
OUT_NAME = "moons_ephem.bin"

SOURCE_INFO = {
    "key": "jpl-horizons-satellites",
    "title": "JPL Horizons: planetary satellite ephemerides (JUP365, SAT441, URA111, NEP097, MAR097, ...)",
    "citation": "The moons' positions, fitted as precessing ellipses; their physical parameters from JPL's satellite tables.",
    "url": "https://ssd.jpl.nasa.gov/horizons/",
}

#: the planets' bodies (NAIF) the moons' positions are relative to
CENTERS = {"Mars": 499, "Jupiter": 599, "Saturn": 699, "Uranus": 799, "Neptune": 899}
#: the years of the small moons (1990-01-01 to 2060-01-01, JD): their orbits rest on observations of
#: the last decades
SMALL_START_JD = 2447892.5
SMALL_END_JD = 2473459.5
#: largest error of a piece (fraction of the semi-major axis): a moon with a known radius at the first
#: that needs at most MAX_PIECES pieces (Hyperion, which Titan pulls about, at a looser one)
TOLERANCES = (0.002, 0.01, 0.02, 0.05)
SMALL_TOLERANCE = 0.03
MAX_PIECES = 1000
#: the step of JPL's positions (days): a fraction of the orbit, within these limits
MAJOR_STEP_DAYS = (2.5, 5.0)
SMALL_STEP_DAYS = 5.0
#: at a tolerance below STUCK_BELOW, a piece within STUCK_FACTOR times it stays whole when its halves
#: are not better than STUCK_GAIN times its error
STUCK_BELOW = 0.01
STUCK_FACTOR = 2.0
STUCK_GAIN = 0.9
#: a piece spans at least MIN_POINTS positions; at most FIT_POINTS of them enter its fit
MIN_POINTS = 20
FIT_POINTS = 160
#: (deadline for starting downloads: the Gaia downloads' variable)
DEADLINE_ENV = "GALMAP_DOWNLOAD_DEADLINE"
_MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()


# ---------------------------------------------------------------------------------------------
# Horizons


def major_bodies(refresh: bool = False) -> list[tuple[int, str, str, str]]:
    """Horizons' list of major bodies: (NAIF id, name, designation, other names) of the moons."""
    if refresh or not LIST_FILE.exists():
        text = request("GET", API, params={"format": "json", "COMMAND": "'MB'"}, timeout=300).json()["result"]
        DIR.mkdir(parents=True, exist_ok=True)
        LIST_FILE.write_text(text, "utf-8")
    out = []
    for line in LIST_FILE.read_text("utf-8").splitlines():
        m = re.match(r"\s*(\d+)\s{2}(.{34})\s(.{11})\s+(.*)$", line)
        if not m:
            continue
        naif = int(m.group(1))
        if planet_of(naif) is None:
            continue
        out.append((naif, m.group(2).strip(), m.group(3).strip(), m.group(4).strip()))
    return out


def planet_of(naif: int) -> str | None:
    """The planet of a moon's NAIF id (401 Phobos, 55501 S/2003 J 2, ...), None for others."""
    for planet, center in CENTERS.items():
        k = center // 100
        if (k * 100 < naif < k * 100 + 99) or (k * 10000 + 5000 <= naif < k * 10000 + 6000):
            return planet
    return None


def _key(name: str) -> str:
    """A name or designation as compared: lower case, letters and digits, no leading zeros
    ("S2023_S01", "S2023_S_1" and "s2023s1" alike)."""
    s = re.sub(r"[^a-z0-9]", "", name.lower())
    return re.sub(r"(?<![0-9])0+(?=[0-9])", "", s)


def _close(a: str, b: str) -> bool:
    """One letter apart (JPL's table has "Magaclite" for Megaclite), or one the other's start with
    eight letters at least ("Philophrosyn")."""
    if len(a) >= 8 and len(b) >= 8 and (a.startswith(b) or b.startswith(a)):
        return True
    if len(a) != len(b) or len(a) < 5:
        return False
    return sum(x != y for x, y in zip(a, b)) == 1


def naif_ids(elements: list[dict], bodies: list[tuple[int, str, str, str]]) -> dict[str, int]:
    """The NAIF id of each moon of JPL's mean elements table, by name, designation or alias; else a
    unique near spelling among its planet's moons."""
    exact: dict[tuple[str, str], int] = {}
    names: dict[str, list[tuple[str, int]]] = {}
    for naif, name, desig, other in bodies:
        planet = planet_of(naif)
        for v in [name, desig] + other.split():
            if v:
                exact.setdefault((planet, _key(v)), naif)
        if name:
            names.setdefault(planet, []).append((_key(name), naif))
    out = {}
    for m in elements:
        planet, k = m["planet"], _key(m["name"])
        naif = exact.get((planet, k))
        if naif is None:
            near = {n for key, n in names.get(planet, []) if _close(k, key)}
            naif = near.pop() if len(near) == 1 else None
        if naif is not None:
            out[m["name"]] = naif
    return out


def _jd(y: int, m: int, d: int) -> float:
    if m <= 2:
        y, m = y - 1, m + 12
    a = y // 100
    return int(365.25 * (y + 4716)) + int(30.6001 * (m + 1)) + d + 2 - a + a // 4 - 1524.5


def vectors(naif: int, center: int, start: float, stop: float, step_days: float, refresh: bool = False):
    """(Julian dates TDB, positions km, velocities km/day, ICRF, relative to the planet's body
    centre, the ephemeris' name) at steady steps; the years narrowed to what the ephemeris covers."""
    step_min = int(round(step_days * 1440))
    dest = DIR / f"{naif}_{int(start)}_{int(stop)}_{step_min}.npz"
    if dest.exists() and not refresh:
        z = np.load(dest)
        return z["jd"], z["pos"], z["vel"], str(z["source"])
    lo, hi = start, stop
    for _ in range(4):
        params = {
            "format": "json", "COMMAND": f"'{naif}'", "OBJ_DATA": "'NO'", "MAKE_EPHEM": "'YES'", "EPHEM_TYPE": "'VECTORS'",
            "CENTER": f"'500@{center}'", "REF_PLANE": "'FRAME'", "REF_SYSTEM": "'ICRF'", "OUT_UNITS": "'KM-S'",
            "VEC_TABLE": "'2'", "CSV_FORMAT": "'YES'", "START_TIME": f"'JD{lo}'", "STOP_TIME": f"'JD{hi}'",
            "STEP_SIZE": f"'{step_min}m'",
        }
        text = request("GET", API, params=params, timeout=900).json().get("result", "")
        if "$$SOE" in text:
            body = text[text.index("$$SOE") + 5 : text.index("$$EOE")]
            rows = np.array([[float(v) for v in [r[0]] + r[2:8]] for r in (line.split(",") for line in body.strip().splitlines())])
            src = re.search(r"\{source:\s*([^}\s]+)\s*\}", text)
            jd, pos, vel = rows[:, 0], rows[:, 1:4], rows[:, 4:7] * 86400.0
            DIR.mkdir(parents=True, exist_ok=True)
            np.savez_compressed(dest, jd=jd, pos=pos, vel=vel, source=np.array(src.group(1) if src else ""))
            return jd, pos, vel, src.group(1) if src else ""
        # "No ephemeris for target ... prior to A.D. 1900-JAN-01 ..." / "... after A.D. ..."
        m = re.search(r"(prior to|after) A\.D\. (\d{4})-([A-Z]{3})-(\d{2})", text)
        if not m:
            break
        jd = _jd(int(m.group(2)), _MONTHS.index(m.group(3)) + 1, int(m.group(4)))
        if m.group(1) == "prior to":
            lo = max(lo, jd + 1.0)
        else:
            hi = min(hi, jd - 1.0)
        if hi - lo < 10 * step_days:
            break
    raise RuntimeError(f"Horizons gave no vectors for {naif}: {text[:300]}")


# ---------------------------------------------------------------------------------------------
# Fitting


def basis(pole_icrf: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The reference plane's axes (ICRF): its ascending node on the equator, 90 degrees on, the pole."""
    pz = pole_icrf / np.linalg.norm(pole_icrf)
    n0 = np.cross([0.0, 0.0, 1.0], pz)
    n0 = n0 / np.linalg.norm(n0) if np.linalg.norm(n0) > 1e-12 else np.array([1.0, 0.0, 0.0])
    return n0, np.cross(pz, n0), pz


def _kepler(M: np.ndarray, e: float) -> np.ndarray:
    E = M + e * np.sin(M) * (1 + e * np.cos(M))
    for _ in range(12):
        E = E - (E - e * np.sin(E) - M) / (1 - e * np.cos(E))
    return E


def positions(p, tau: np.ndarray, axes) -> np.ndarray:
    """A piece's positions at times tau (days from its middle): p = a, e, inclination, node and its
    rate, longitude of the periapsis and its rate, mean longitude, its rate and acceleration."""
    a, e, inc, N0, dN, W0, dW, L0, n, nd = p
    n0, e2, pz = axes
    N = N0 + dN * tau
    W = W0 + dW * tau
    lam = L0 + n * tau + 0.5 * nd * tau * tau
    w = W - N
    E = _kepler(lam - W, e)
    ci, si = math.cos(inc), math.sin(inc)
    cn, sn, cw, sw = np.cos(N), np.sin(N), np.cos(w), np.sin(w)
    P = (cn * cw - sn * sw * ci)[:, None] * n0 + (sn * cw + cn * sw * ci)[:, None] * e2 + (sw * si)[:, None] * pz
    Q = (-cn * sw - sn * cw * ci)[:, None] * n0 + (-sn * sw + cn * cw * ci)[:, None] * e2 + (cw * si)[:, None] * pz
    x = a * (np.cos(E) - e)
    y = a * math.sqrt(max(1 - e * e, 1e-12)) * np.sin(E)
    return x[:, None] * P + y[:, None] * Q


def osculating(r: np.ndarray, v: np.ndarray, mu: float, axes):
    """Osculating a, e, inclination, node, longitude of the periapsis and mean longitude of states
    (km, km/day; mu in km^3/day^2), relative to the reference plane."""
    n0, e2, pz = axes
    R = np.stack([r @ n0, r @ e2, r @ pz], 1)
    V = np.stack([v @ n0, v @ e2, v @ pz], 1)
    h = np.cross(R, V)
    hn = np.linalg.norm(h, axis=1)
    rn = np.linalg.norm(R, axis=1)
    ev = np.cross(V, h) / mu - R / rn[:, None]
    e = np.linalg.norm(ev, axis=1)
    a = 1 / (2 / rn - np.sum(V * V, 1) / mu)
    inc = np.arccos(np.clip(h[:, 2] / hn, -1, 1))
    node = np.arctan2(h[:, 0], -h[:, 1])
    nv = np.stack([np.cos(node), np.sin(node), np.zeros_like(node)], 1)
    hu = h / hn[:, None]
    w = np.arctan2(np.sum(np.cross(nv, ev) * hu, 1), np.sum(nv * ev, 1))
    u = np.arctan2(np.sum(np.cross(nv, R) * hu, 1), np.sum(nv * R, 1))
    f = u - w
    E = 2 * np.arctan2(np.sqrt(np.clip(1 - e, 0, None)) * np.sin(f / 2), np.sqrt(1 + e) * np.cos(f / 2))
    M = E - e * np.sin(E)
    return a, np.minimum(e, 0.9), inc, node, node + w, node + w + M


def _trend(t: np.ndarray, ang: np.ndarray, rate_hint: float = 0.0) -> tuple[float, float]:
    """An angle's value at the times' mean and its rate (unwrapped about rate_hint)."""
    tm = t.mean()
    d = np.unwrap(ang - rate_hint * (t - tm))
    c = np.polyfit(t - tm, d, 1)
    return float(c[1]), float(c[0] + rate_hint)


def _subset(i0: int, i1: int) -> np.ndarray:
    return np.unique(np.linspace(i0, i1 - 1, min(i1 - i0, FIT_POINTS)).round().astype(int))


def fit_pieces(t, r, v, axes, n_mean: float, mu: float, tol: float, max_pieces: int | None = None) -> list[tuple]:
    """Pieces (t0, t1, params about (t0 + t1) / 2, largest error km) reproducing positions r (km) at
    times t to tol * a, split in halves (none shorter than MIN_POINTS positions); None when more than
    max_pieces would be needed."""
    scale = float(np.linalg.norm(r, axis=1).mean())
    pieces: list[tuple] = []

    def guess(i0: int, i1: int) -> list[float]:
        # the trends of the osculating elements over the piece (the node, the periapsis and the
        # mean longitude turn at their rates), from all its positions: their angles are unwrapped
        # step by step (the table's period may be the anomalistic one: Europa's 3.525 d, not 3.551)
        k = np.arange(i0, i1)
        a, e, inc, node, W, lam = osculating(r[k], v[k], mu, axes)
        tt = t[k]
        tm = 0.5 * (t[i0] + t[i1 - 1])
        N0, dN = _trend(tt, node)
        W0, dW = _trend(tt, W)
        L0, n = _trend(tt, lam, n_mean)
        sh = tm - tt.mean()
        return [float(np.mean(a)), float(np.median(e)), float(np.median(inc)), N0 + dN * sh, dN, W0 + dW * sh, dW, L0 + n * sh, n, 0.0]

    def fit(i0: int, i1: int, start: list[float]):
        tm = 0.5 * (t[i0] + t[i1 - 1])
        k = _subset(i0, i1)
        tau = t[k] - tm
        lo = [0.3 * scale, 0.0, 0.0, -np.inf, -0.2, -np.inf, -0.2, -np.inf, start[8] * 0.98, -1e-4]
        hi = [3.0 * scale, 0.95, math.pi, np.inf, 0.2, np.inf, 0.2, np.inf, start[8] * 1.02, 1e-4]
        q = [min(max(x, a + 1e-12 if np.isfinite(a) else x), b - 1e-12 if np.isfinite(b) else x) for x, a, b in zip(start, lo, hi)]
        res = least_squares(lambda p: ((positions(p, tau, axes) - r[k]) / scale).ravel(), q, bounds=(lo, hi), x_scale="jac", max_nfev=120)
        err = float(np.linalg.norm(positions(res.x, t[i0:i1] - tm, axes) - r[i0:i1], axis=1).max())
        return res.x, err

    def best(i0: int, i1: int, parent: list[float] | None):
        p, err = fit(i0, i1, guess(i0, i1))
        if parent is not None and err > tol * p[0]:
            p2, err2 = fit(i0, i1, parent)
            if err2 < err:
                p, err = p2, err2
        return p, err

    def go(i0: int, i1: int, fitted) -> bool:
        p, err = fitted
        if err <= tol * p[0] or i1 - i0 < 2 * MIN_POINTS:
            pieces.append((float(t[i0]), float(t[i1 - 1]), [float(x) for x in p], err))
            return max_pieces is None or len(pieces) <= max_pieces
        mid = (i0 + i1) // 2
        tm = 0.5 * (t[i0] + t[i1 - 1])
        left = best(i0, mid + 1, _shifted(p, tm, 0.5 * (t[i0] + t[mid])))
        right = best(mid, i1, _shifted(p, tm, 0.5 * (t[mid] + t[i1 - 1])))
        # within twice the tolerance, a piece whose halves do no better stays whole: what is left
        # is a pull faster than any piece could follow (Titania and Oberon pull each other about
        # every 12 days)
        worse = max(left[1] / left[0][0], right[1] / right[0][0])
        if tol < STUCK_BELOW and err <= STUCK_FACTOR * tol * p[0] and worse > STUCK_GAIN * err / p[0]:
            pieces.append((float(t[i0]), float(t[i1 - 1]), [float(x) for x in p], err))
            return max_pieces is None or len(pieces) <= max_pieces
        return go(i0, mid + 1, left) and go(mid, i1, right)

    if not go(0, len(t), best(0, len(t), None)):
        return None
    return pieces


def _shifted(p, tm: float, tm2: float) -> list[float]:
    """A piece's elements about another time."""
    d = tm2 - tm
    q = [float(x) for x in p]
    q[3] = p[3] + p[4] * d
    q[5] = p[5] + p[6] * d
    q[7] = p[7] + p[8] * d + 0.5 * p[9] * d * d
    q[8] = p[8] + p[9] * d
    return q


# ---------------------------------------------------------------------------------------------
# The moons


def _plan(elements: list[dict], radii: dict[str, float]) -> list[dict]:
    """The moons to fit: those of the planets on the map, with their reference plane, years, step
    and tolerances."""
    out = []
    seen = set()
    for m in elements:
        # (the table has Puck twice: one moon, one entry)
        if (m["planet"], m["name"]) in seen:
            continue
        seen.add((m["planet"], m["name"]))
        center = CENTERS.get(m["planet"])
        pole = moons.reference_pole(m)
        if center is None or pole is None or not (m["a_km"] > 0 and m["period"] > 0):
            continue
        major = m["name"] in radii
        if major:
            start, stop = ephemeris.START_JD, ephemeris.END_JD
            step = min(max(m["period"] * 2.9, MAJOR_STEP_DAYS[0]), MAJOR_STEP_DAYS[1])
            tols = TOLERANCES
        else:
            start, stop, step, tols = SMALL_START_JD, SMALL_END_JD, SMALL_STEP_DAYS, (SMALL_TOLERANCE,)
        out.append({**m, "center": center, "pole": pole, "start": start, "stop": stop, "step": step, "tols": tols, "major": major})
    return out


def load(refresh: bool = False) -> int:
    """Downloads JPL's positions of every moon (cached); none is started after the deadline. The
    number of moons whose positions are in the cache."""
    elements, radii = moons.load(refresh)
    ids = naif_ids(elements, major_bodies(refresh))
    deadline = os.environ.get(DEADLINE_ENV, "").strip()
    have = 0
    for m in _plan(elements, radii):
        naif = ids.get(m["name"])
        if naif is None:
            continue
        if deadline and time.time() > float(deadline):
            log.warning("satellites: the deadline has passed, the other moons follow in the next run")
            break
        try:
            vectors(naif, m["center"], m["start"], m["stop"], m["step"], refresh)
            have += 1
        except Exception as err:  # noqa: BLE001 - a moon Horizons does not give keeps its mean elements
            log.warning("satellites: %s (%d): %s", m["name"], naif, err)
    return have


def _cached(naif: int, m: dict):
    step_min = int(round(m["step"] * 1440))
    dest = DIR / f"{naif}_{int(m['start'])}_{int(m['stop'])}_{step_min}.npz"
    if not dest.exists():
        return None
    z = np.load(dest)
    return z["jd"], z["pos"], z["vel"], str(z["source"])


def ephemeris_name(source: str) -> str:
    """JPL's ephemeris as the card names it: "jup365_merged" -> "JUP365", "sat415_merged_DE437" -> "SAT415"."""
    m = re.match(r"([A-Za-z]+\d+)", source or "")
    return m.group(1).upper() if m else (source or "JPL")


def parse_gm(page: str) -> dict[str, float]:
    """GM (km^3/s^2) by moon name, from JPL's physical parameters table."""
    out = {}
    for r in moons._rows(page)[2:]:
        if len(r) >= 4:
            v = moons._num(r[3])
            if np.isfinite(v) and v > 0:
                out[r[1]] = v
    return out


def _fit_moon(job: tuple) -> tuple:
    """One moon's pieces at the first of its tolerances that needs at most MAX_PIECES (a moon with
    a known radius) or at its one tolerance: (name, pieces or None, tolerance)."""
    name, jd, pos, vel, pole, period, gm, tols, major = job
    # (the table's period is the anomalistic one for some moons: only a start for the mean
    # longitude's rate; the elements' GM is the planet's, with its moons: DE440's)
    n_mean = 2 * math.pi / period
    mu = gm * 86400.0**2
    # an orbit retrograde about the reference pole (Uranus' moons about its IAU north pole, Triton,
    # many small moons about the ecliptic's) is fitted about the opposite one: near an inclination
    # of 180 degrees the node and the periapsis are as ill-defined as near 0
    k = np.linspace(0, len(jd) - 1, min(len(jd), 200)).astype(int)
    if np.median(osculating(pos[k], vel[k], mu, basis(pole))[2]) > math.pi / 2:
        pole = -np.asarray(pole, dtype=float)
    axes = basis(pole)
    pieces, tol = None, None
    for tol in tols:
        pieces = fit_pieces(jd, pos, vel, axes, n_mean, mu, tol, MAX_PIECES if major else None)
        if pieces is not None:
            break
    return name, pieces, tol, pole


def build(out_dir: Path, refresh: bool = False, fetch_missing: bool = True, workers: int | None = None) -> dict:
    """Fits every moon whose positions JPL gives (fetching what the cache lacks, unless not
    `fetch_missing`; on `workers` processes, by default the machine's cores up to four), writes
    moons_ephem.bin into out_dir; its description for planets.json."""
    elements, radii = moons.load(refresh)
    gms = parse_gm((moons.DIR / "phys_par.html").read_text("utf-8", errors="replace"))
    ids = naif_ids(elements, major_bodies(refresh))
    t0 = time.time()
    plan, jobs = [], []
    for m in _plan(elements, radii):
        naif = ids.get(m["name"])
        if naif is None:
            continue
        got = _cached(naif, m)
        if got is None and fetch_missing:
            try:
                got = vectors(naif, m["center"], m["start"], m["stop"], m["step"], refresh)
            except Exception as err:  # noqa: BLE001
                log.warning("satellites: %s (%d): %s", m["name"], naif, err)
        if got is None:
            continue
        jd, pos, vel, source = got
        plan.append((m, naif, source))
        jobs.append((m["name"], jd, pos, vel, m["pole"], m["period"], ephemeris.GM[m["planet"]], m["tols"], m["major"]))
    workers = workers or min(4, os.cpu_count() or 1)
    if workers > 1 and len(jobs) > 1:
        # (fresh processes: forking a process that runs threads may hang)
        with ProcessPoolExecutor(max_workers=workers, mp_context=multiprocessing.get_context("spawn")) as pool:
            fitted = list(pool.map(_fit_moon, jobs))
    else:
        fitted = [_fit_moon(j) for j in jobs]
    bounds: list[np.ndarray] = []
    rates: list[np.ndarray] = []
    params: list[np.ndarray] = []
    bodies: dict[str, dict] = {}
    nb = nk = 0
    for (m, naif, source), (_name, pieces, tol, pole) in zip(plan, fitted):
        if pieces is None:
            log.warning("satellites: %s needs more than %d pieces even at %.3f a; left on its mean elements", m["name"], MAX_PIECES, tol)
            continue
        b = np.array([pieces[0][0]] + [pc[1] for pc in pieces])
        bounds.append(b)
        rates.append(np.array([pc[2][8] for pc in pieces]))
        # a, e, inclination, node and its rate, periapsis and its rate, mean longitude (0..2 pi), acceleration
        params.append(np.array([[pc[2][0], pc[2][1], pc[2][2], pc[2][3] % (2 * math.pi), pc[2][4], pc[2][5] % (2 * math.pi),
                                 pc[2][6], pc[2][7] % (2 * math.pi), pc[2][9]] for pc in pieces]))
        worst = max(pc[3] / pc[2][0] for pc in pieces)
        g = [A_G @ ax for ax in basis(pole)]
        # the sidereal period (the card's): the mean longitude's mean rate over the pieces (the
        # table's is the anomalistic one for some moons)
        n_avg = float(np.sum(np.diff(b) * rates[-1]) / (b[-1] - b[0]))
        bodies[m["name"]] = {
            "planet": m["planet"], "naif": naif, "source": ephemeris_name(source), "count": len(pieces), "b": nb, "k": nk,
            "axes": [round(float(x), 12) for ax in g for x in ax], "tolerance": tol, "period": round(2 * math.pi / n_avg, 6),
            **({"gm": gms[m["name"]]} if m["name"] in gms else {}),
        }
        nb += len(b)
        nk += len(pieces)
        log.info("satellites: %s (%s) %d pieces over %.0f days, largest error %.4f a", m["name"], source, len(pieces), b[-1] - b[0], worst)
    if not bodies:
        raise RuntimeError("no moon's positions from JPL Horizons")
    blob = (np.concatenate(bounds).astype("<f8").tobytes() + np.concatenate(rates).astype("<f8").tobytes()
            + np.concatenate(params).astype("<f4").tobytes())
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / OUT_NAME).write_bytes(blob)
    log.info("satellites: %d moons, %d pieces, %s %d kB, %.0f s", len(bodies), nk, OUT_NAME, len(blob) // 1024, time.time() - t0)
    return {
        "file": OUT_NAME,
        "hash": hashlib.sha256(blob).hexdigest()[:16],
        "source": "JPL Horizons",
        "boundCount": nb,
        "pieceCount": nk,
        # the planets' GM with their moons (km^3/s^2, DE440): the planet beside its system's barycentre
        "systemGm": {p: ephemeris.GM[p] for p in CENTERS},
        "bodies": bodies,
    }
