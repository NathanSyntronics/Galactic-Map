"""The planets' and the Moon's Chebyshev series (galmap.ephemeris): fitted to a known motion, written
and read back as the app reads them; planets.json's Solar System block."""

import hashlib
import json
import math

import numpy as np
import pandas as pd
import pytest

from galmap import ephemeris, planets


class Circular:
    """Positions (km, ICRF) of bodies on circular orbits: a stand-in for DE440."""

    def __call__(self, name: str, jd: np.ndarray) -> np.ndarray:
        r, period = (384400.0, 27.32) if name == "Moon" else (1.5e8 * (1 + list(ephemeris.BODIES).index(name)), 365.25 * (1 + list(ephemeris.BODIES).index(name)) ** 1.5)
        u = 2 * math.pi * (np.asarray(jd) - 2451545.0) / period
        return np.stack([r * np.cos(u), r * np.sin(u), 0.01 * r * np.sin(2 * u)])

    def close(self) -> None:
        pass


def test_series_reproduce_the_motion_and_read_back(tmp_path, monkeypatch):
    monkeypatch.setattr(ephemeris, "_Positions", lambda path: Circular())
    monkeypatch.setattr(ephemeris, "load", lambda refresh=False: tmp_path / "none.bsp")
    monkeypatch.setattr(ephemeris, "END_JD", ephemeris.START_JD + 3000)  # (a short window: fast)
    meta = ephemeris.build(tmp_path)
    data = (tmp_path / ephemeris.OUT_NAME).read_bytes()
    assert len(data) == 8 * meta["c0Count"] + 4 * sum(b["count"] * 3 * b["degree"] for b in meta["bodies"].values())
    # (the app asks for the file with its hash)
    assert meta["hash"] == hashlib.sha256(data).hexdigest()[:16]
    truth = Circular()
    for name, b in meta["bodies"].items():
        for jd in np.linspace(meta["start"] + 1, meta["start"] + b["count"] * b["days"] - 1, 25):
            want = ephemeris.A_G @ truth(name, np.array([jd]))[:, 0]
            tol = ephemeris.MOON_TOLERANCE_KM if name == "Moon" else ephemeris.TOLERANCE_KM
            assert np.linalg.norm(ephemeris.evaluate(meta, data, name, jd) - want) < tol


def _no_moons(monkeypatch):
    def fail(out, refresh=False):
        raise OSError("no Horizons in the tests")

    monkeypatch.setattr(planets.satellites, "build", fail)


def test_planets_json_has_the_solar_system_block(tmp_path, monkeypatch):
    _no_moons(monkeypatch)
    monkeypatch.setattr(ephemeris, "build", lambda out, refresh=False: {"file": ephemeris.OUT_NAME, "bodies": {}})
    block = planets.solar_system(tmp_path)
    assert set(block["elements"]) == set(planets.SECULAR) and len(block["elements"]["Jupiter"]) == 16
    m = np.array(block["eclipticToGalactic"])
    assert np.allclose(m @ m.T, np.eye(3), atol=1e-9)
    # the ecliptic's north pole, galactic (l 96.38 deg, b +29.81 deg)
    assert m @ [0, 0, 1] == pytest.approx([-0.096477, 0.862285, 0.497147], abs=1e-5)
    json.dumps(block)


def test_the_written_file_carries_the_block(tmp_path, monkeypatch):
    # (planets.json has its own "solarSystem" flag too: the block must reach the file as it is)
    monkeypatch.setattr(ephemeris, "build", lambda out, refresh=False: {"file": ephemeris.OUT_NAME, "hash": "x", "bodies": {}})
    monkeypatch.setattr(planets.satellites, "build", lambda out, refresh=False: {"file": "moons_ephem.bin", "bodies": {}})
    block = planets.solar_system(tmp_path)
    stars = pd.DataFrame({"path": ["r"], "index": [0], "x": [0.0], "y": [0.0], "z": [0.0]})
    planets.write(planets.solar_rows(0), stars, tmp_path, block)
    written = json.loads((tmp_path / "planets.json").read_text("utf-8"))
    assert written["solarSystem"]["elements"]["Mars"] == list(block["elements"]["Mars"])
    assert written["solarSystem"]["ephemeris"]["file"] == ephemeris.OUT_NAME
    assert written["solarSystem"]["range"] == list(planets.SECULAR_RANGE)
    assert "jpl-de440" in [x["key"] for x in written["sources"]]
    assert written["solarSystem"]["moons"]["file"] == "moons_ephem.bin"
    assert "jpl-horizons-satellites" in [x["key"] for x in written["sources"]]
    assert written["flags"]["solarSystem"] == planets.F_SOLAR
    # the Solar System's eight planets, their indices as before
    assert [p[1] for p in written["planets"]] == [r[0] for r in planets.SOLAR_SYSTEM]


def test_without_de440_the_secular_elements_stay(tmp_path, monkeypatch):
    def fail(out, refresh=False):
        raise OSError("NAIF does not answer")

    monkeypatch.setattr(ephemeris, "build", fail)
    _no_moons(monkeypatch)
    block = planets.solar_system(tmp_path)
    assert "ephemeris" not in block and "moons" not in block and block["elements"]
