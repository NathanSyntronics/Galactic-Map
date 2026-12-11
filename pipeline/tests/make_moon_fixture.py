"""Writes the moons' fixture of the web app's test (tests/js/ephemeris.test.ts): a moons_ephem.bin
of two moons as galmap.satellites writes it, and their galactic positions (AU) at dates inside and
beyond their pieces as galmap.satellites computes them.

    cd pipeline && python -m tests.make_moon_fixture
"""

import base64
import json
import math
from pathlib import Path

import numpy as np

from galmap import moons
from galmap import satellites as S
from galmap.coords import A_G

OUT = Path(__file__).resolve().parents[2] / "tests" / "js" / "fixtures" / "moon-series.json"
KM_PER_AU = 149_597_870.7

# (name, planet, reference pole RA/Dec, pieces: bounds and parameters about each piece's middle)
MOONS = [
    ("Europa", "Jupiter", (268.08, 64.51), [2451000.5, 2451400.5, 2451800.5],
     [[671100.0, 0.0094, 0.0081, 1.2, -2.3e-4, 2.1, -0.0128, 0.7, 1.769323, 3e-11],
      [671105.0, 0.0093, 0.0080, 1.1, -2.3e-4, 2.0, -0.0128, 1.3, 1.769330, -2e-11]]),
    ("Triton", "Neptune", (299.36, 43.46), [2440000.5, 2470000.5],
     [[354759.0, 0.000016, 2.7453, 3.0, -2.6e-5, 1.0, 1e-5, 4.0, 1.069137, 0.0]]),
]


def position(p, jd: float, t0: float, t1: float, axes) -> np.ndarray:
    """As the app: the acceleration of the mean longitude only within the piece."""
    tm = 0.5 * (t0 + t1)
    tau = jd - tm
    tc = min(max(tau, t0 - tm), t1 - tm)
    q = list(p)
    # the mean longitude of the app's rule, put into the piece's form (no acceleration term)
    q[7] = p[7] + p[9] * tc * (tau - 0.5 * tc)
    q[9] = 0.0
    return S.positions(q, np.array([tau]), axes)[0]


def main() -> None:
    bounds, rates, params, bodies, checks = [], [], [], {}, []
    nb = nk = 0
    for name, planet, (ra, dec), b, pieces in MOONS:
        axes = S.basis(moons.unit(ra, dec))
        bounds += b
        rates += [p[8] for p in pieces]
        params += [[p[0], p[1], p[2], p[3] % (2 * math.pi), p[4], p[5] % (2 * math.pi), p[6], p[7] % (2 * math.pi), p[9]] for p in pieces]
        bodies[name] = {"planet": planet, "naif": 0, "source": "TEST", "count": len(pieces), "b": nb, "k": nk,
                        "axes": [float(x) for ax in axes for x in A_G @ ax]}
        nb += len(b)
        nk += len(pieces)
        # inside each piece, at a bound, and beyond the first and the last
        dates = [b[0] - 3000.25, b[0] + 17.3, b[-1] - 0.5, b[-1] + 2500.75] + [0.5 * (b[i] + b[i + 1]) + 3.1 for i in range(len(pieces))]
        for jd in dates:
            i = int(np.clip(np.searchsorted(b, jd, side="right") - 1, 0, len(pieces) - 1))
            # (the parameters as stored: float32, the mean motion float64)
            p = [float(np.float32(x)) for x in pieces[i]]
            p[3], p[5], p[7] = (float(np.float32(pieces[i][k] % (2 * math.pi))) for k in (3, 5, 7))
            p[8] = pieces[i][8]
            r = position(p, jd, b[i], b[i + 1], axes)
            checks.append({"name": name, "jd": jd, "pos": [float(x) for x in A_G @ r / KM_PER_AU], "inside": b[0] <= jd <= b[-1]})
    blob = (np.array(bounds, "<f8").tobytes() + np.array(rates, "<f8").tobytes() + np.array(params, "<f4").tobytes())
    meta = {"file": "moons_ephem.bin", "source": "test", "boundCount": nb, "pieceCount": nk,
            "systemGm": {"Jupiter": 126712764.1, "Neptune": 6836527.10058}, "bodies": bodies}
    OUT.write_text(json.dumps({"meta": meta, "data": base64.b64encode(blob).decode(), "checks": checks}, indent=1), "utf-8")
    print(f"wrote {OUT} ({len(checks)} checks)")


if __name__ == "__main__":
    main()
