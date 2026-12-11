"""galmap.satellites: the moons' names matched to Horizons' ids, pieces of precessing ellipses fitted
to JPL's positions, and the file the app reads."""

import math

import numpy as np
import pytest

from galmap import moons, satellites as S


def test_names_and_designations_match():
    assert S._key("S2023_S01") == S._key("S2023_S_1") == "s2023s1"
    assert S._key("S/2003 J 18") == S._key("S2003_J18")
    bodies = [
        (501, "Io", "", "JI"), (519, "Megaclite", "S2000_J8", "JXIX"), (558, "Philophrosyne", "S2003_J15", "JLVIII 55067"),
        (65236, "", "S2023_S01", "2023S01"), (555, "S2003_J18", "2003J18", "JLV 55069"), (606, "Titan", "", "SVI"),
    ]
    elements = [{"planet": "Jupiter", "name": n} for n in ("Io", "Magaclite", "Philophrosyn", "S2003_J_18", "Nobody")]
    elements += [{"planet": "Saturn", "name": n} for n in ("S2023_S_1", "Io")]
    ids = S.naif_ids(elements, bodies)
    assert ids == {"Io": 501, "Magaclite": 519, "Philophrosyn": 558, "S2003_J_18": 555, "S2023_S_1": 65236}
    assert S.planet_of(401) == "Mars" and S.planet_of(55501) == "Jupiter" and S.planet_of(65236) == "Saturn"
    assert S.planet_of(599) is None and S.planet_of(3) is None
    assert S.ephemeris_name("jup365_merged") == "JUP365" and S.ephemeris_name("sat415_merged_DE437") == "SAT415"
    assert S.ephemeris_name("mar099") == "MAR099" and S.ephemeris_name("") == "JPL"


def _states(p, axes, t, tm):
    """Positions and velocities (km, km/day) of a piece's motion."""
    r = S.positions(p, t - tm, axes)
    h = 1e-3
    v = (S.positions(p, t - tm + h, axes) - S.positions(p, t - tm - h, axes)) / (2 * h)
    return r, v


def test_a_precessing_ellipse_is_one_piece():
    axes = S.basis(moons.unit(268.05, 64.49))
    true = [421800.0, 0.0041, 0.0007, 1.0, -8.5e-4, 2.0, -0.0129, 0.5, 3.5515, 0.0]
    t = 2451545.0 + np.arange(0, 3000, 5.13)
    tm = 0.5 * (t[0] + t[-1])
    r, v = _states(true, axes, t, tm)
    pieces = S.fit_pieces(t, r, v, axes, 2 * math.pi / 1.769, (2 * math.pi / 1.769) ** 2 * 421800.0**3, 0.002)
    assert len(pieces) == 1
    t0, t1, p, err = pieces[0]
    assert (t0, t1) == (t[0], t[-1]) and err < 1.0
    assert p[0] == pytest.approx(421800.0, rel=1e-6) and p[8] == pytest.approx(3.5515, rel=1e-9)


def _swinging(p, axes, t, tm, swing):
    """Positions of a piece whose mean longitude swings by swing(t) (rad)."""
    a, e, inc, N0, dN, W0, dW, L0, n, nd = p
    tau = t - tm
    N, W = N0 + dN * tau, W0 + dW * tau
    lam = L0 + n * tau + swing(t)
    E = S._kepler(lam - W, e)
    n0, e2, pz = axes
    w = W - N
    ci, si = math.cos(inc), math.sin(inc)
    cn, sn, cw, sw = np.cos(N), np.sin(N), np.cos(w), np.sin(w)
    P = (cn * cw - sn * sw * ci)[:, None] * n0 + (sn * cw + cn * sw * ci)[:, None] * e2 + (sw * si)[:, None] * pz
    Q = (-cn * sw - sn * cw * ci)[:, None] * n0 + (-sn * sw + cn * cw * ci)[:, None] * e2 + (cw * si)[:, None] * pz
    return (a * (np.cos(E) - e))[:, None] * P + (a * math.sqrt(1 - e * e) * np.sin(E))[:, None] * Q


def test_a_moon_pulled_about_needs_pieces():
    # a mean longitude swinging by 43 deg with a 70-year period (Mimas and Tethys): one ellipse does not do
    axes = S.basis(moons.unit(40.6, 83.5))
    t = 2451545.0 + np.arange(0, 20 * 365.25, 2.73)
    tm = 0.5 * (t[0] + t[-1])
    p = [185540.0, 0.0196, 0.027, 0.3, -0.0175, 1.0, 0.0174, 0.2, 6.6672, 0.0]
    swing = lambda x: np.radians(43.0) * np.sin(2 * math.pi * (x - t[0]) / (70.6 * 365.25))  # noqa: E731
    r = _swinging(p, axes, t, tm, swing)
    v = (_swinging(p, axes, t + 1e-3, tm, swing) - _swinging(p, axes, t - 1e-3, tm, swing)) / 2e-3
    pieces = S.fit_pieces(t, r, v, axes, 6.6672, 6.6672**2 * 185540.0**3, 0.002)
    assert len(pieces) > 1
    assert all(err <= 0.002 * q[0] for _t0, _t1, q, err in pieces)
    # the pieces cover the years without gaps, in order
    assert pieces[0][0] == t[0] and pieces[-1][1] == t[-1]
    assert all(a[1] == b[0] for a, b in zip(pieces, pieces[1:]))
    # and too many for a cap: None
    assert S.fit_pieces(t, r, v, axes, 6.6672, 6.6672**2 * 185540.0**3, 0.002, max_pieces=1) is None


def test_the_file_and_its_description(tmp_path, monkeypatch):
    el = [
        {"planet": "Saturn", "name": "Titan", "frame": "laplace", "epoch": "2000-01-01.5", "a_km": 1221870.0, "e": 0.0288, "w": 180.5,
         "m": 163.3, "i": 0.3, "node": 28.1, "period": 15.945, "ra": 36.4, "dec": 84.0},
        {"planet": "Saturn", "name": "Kiviuq", "frame": "ecliptic", "epoch": "2000-01-01.5", "a_km": 11307000.0, "e": 0.33, "w": 90.0,
         "m": 10.0, "i": 49.0, "node": 350.0, "period": 449.2, "ra": float("nan"), "dec": float("nan")},
    ]
    monkeypatch.setattr(moons, "load", lambda refresh=False: (el, {"Titan": 2574.7}))
    monkeypatch.setattr(S, "major_bodies", lambda refresh=False: [(606, "Titan", "", "SVI"), (624, "Kiviuq", "S2000_S5", "")])
    monkeypatch.setattr(S, "parse_gm", lambda page: {"Titan": 8978.1})
    monkeypatch.setattr(moons, "DIR", tmp_path)
    (tmp_path / "phys_par.html").write_text("", "utf-8")

    def fake_vectors(naif, center, start, stop, step_days, refresh=False):
        m = el[0] if naif == 606 else el[1]
        axes = S.basis(moons.reference_pole(m))
        n = 2 * math.pi / m["period"]
        p = [m["a_km"], m["e"], math.radians(m["i"]), 0.4, 0.0, 1.1, 1e-5, 0.3, n, 0.0]
        t = np.arange(start, stop, max(step_days, 30.0))
        r, v = _states(p, axes, t, 0.5 * (t[0] + t[-1]))
        return t, r, v, "SAT441" if naif == 606 else "SAT393"

    monkeypatch.setattr(S, "vectors", fake_vectors)
    monkeypatch.setattr(S, "_cached", lambda naif, m: None)
    meta = S.build(tmp_path / "out", workers=1)
    data = (tmp_path / "out" / S.OUT_NAME).read_bytes()
    assert len(data) == 8 * meta["boundCount"] + 8 * meta["pieceCount"] + 36 * meta["pieceCount"]
    titan, kiviuq = meta["bodies"]["Titan"], meta["bodies"]["Kiviuq"]
    assert titan["source"] == "SAT441" and titan["gm"] == 8978.1 and "gm" not in kiviuq
    assert titan["count"] == 1 and kiviuq["k"] == 1 and kiviuq["b"] == 2
    # the sidereal period, from the mean longitude's rate
    assert titan["period"] == pytest.approx(15.945, rel=1e-3)
    # the axes: galactic, orthonormal
    ax = np.array(titan["axes"]).reshape(3, 3)
    assert np.allclose(ax @ ax.T, np.eye(3), atol=1e-9)
    # the years: Titan DE440's, Kiviuq (no radius) around the present
    b = np.frombuffer(data, "<f8", count=meta["boundCount"])
    assert b[0] == pytest.approx(S.ephemeris.START_JD) and b[2] == pytest.approx(S.SMALL_START_JD)
    assert meta["systemGm"]["Saturn"] == S.ephemeris.GM["Saturn"]
    # fitted on two processes: the same file
    meta2 = S.build(tmp_path / "out2", workers=2)
    assert meta2["hash"] == meta["hash"] and (tmp_path / "out2" / S.OUT_NAME).read_bytes() == data
