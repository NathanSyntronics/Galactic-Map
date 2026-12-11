"""SIMBAD objects of stars within 100 pc that SIMBAD's parallax selection misses (simbad.missed,
simbad.load_by_gaia): asked for by Gaia number, matched by number or position (attach)."""

import numpy as np
import pandas as pd

from galmap.sources import simbad


def stars_frame():
    return pd.DataFrame({
        "gaia": pd.array([1, 2, 3, pd.NA, 5], dtype="Int64"), "hip": pd.array([pd.NA, pd.NA, 7, 8, pd.NA], dtype="Int64"),
        "plx": [50.0, 50.3, 50.0, 50.0, 5.0], "ra": [10.0, 280.988, 30.0, 40.0, 50.0], "dec": [0.0, 4.6542, 0.0, 0.0, 0.0],
        "pmra": 0.0, "pmdec": 0.0, "epoch": 2000.0,
    })


def test_the_stars_simbads_selection_misses():
    ident = pd.DataFrame({"oidref": [1, 2], "id": ["Gaia DR3 1", "HIP 7"]})
    # 1 by its Gaia number, 3 by its HIP number; 4 has no Gaia number, 5 is beyond 100 pc
    assert simbad.missed(stars_frame(), ident).tolist() == [2]


def test_objects_by_gaia_number_are_asked_for_once_and_matched(tmp_path, monkeypatch):
    for name in ("BY_GAIA_BASIC_FILE", "BY_GAIA_IDENT_FILE", "BY_GAIA_ASKED_FILE"):
        monkeypatch.setattr(simbad, name, tmp_path / getattr(simbad, name).name)
    monkeypatch.setattr(simbad, "DIR", tmp_path)
    asked = []

    def tap_sync(url, q, **k):
        asked.append(q)
        if "i.id IN" in q:  # SIMBAD lists the star under its DR2 number only (HD 173195)
            return pd.DataFrame({"oidref": ["900"]}) if "'Gaia DR2 2'" in q else pd.DataFrame({"oidref": []})
        if "FROM basic" in q:
            return pd.DataFrame({"oid": ["900"], "main_id": ["HD 173195"], "otype": ["PM*"], "ra": ["280.988"], "dec": ["4.6542"],
                                 "pmra": [""], "pmdec": [""], "plx_value": [""], "plx_err": [""], "sp_type": ["K5"]})
        return pd.DataFrame({"oidref": ["900", "900", "900"], "id": ["HD 173195", "TYC 455-2021-1", "Gaia DR2 2"]})

    monkeypatch.setattr(simbad, "tap_sync", tap_sync)
    basic, ident = simbad.load_by_gaia([2])
    assert len(asked) == 3 and basic["main_id"].tolist() == ["HD 173195"]
    assert simbad.load_by_gaia([2])[0]["oid"].tolist() == [900] and len(asked) == 3  # (cached)
    # the star takes the object by position (no "Gaia DR3 2" in SIMBAD; no parallax there)
    idents, info = simbad.attach(stars_frame(), basic, ident)
    assert info.loc[1, "simbad_main_id"] == "HD 173195" and info.loc[1, "simbad_match"] == "pos"
    assert "HD 173195" in idents[1]
