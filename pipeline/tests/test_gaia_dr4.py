"""Gaia DR4 (docs/GAIA_DR4.md): the release switch, the query, the rows normalised to DR3's columns
and the stars that keep their DR3 designation."""

import numpy as np
import pandas as pd
import pytest

from galmap import bulk, derive, naming
from galmap.flags import Desig, Flag
from galmap.sources import gaia

from test_bulk import photometry


def test_release_switch(monkeypatch):
    monkeypatch.delenv(gaia.RELEASE_ENV, raising=False)
    assert gaia.release() is gaia.DR4
    monkeypatch.setenv(gaia.RELEASE_ENV, "DR3")
    assert gaia.release() is gaia.DR3
    assert gaia.release("dr4") is gaia.DR4  # an explicit choice wins
    with pytest.raises(ValueError):
        gaia.release("dr5")


def test_dr4_query():
    q = gaia.DR4_QUERIES["precise"].format(cols=gaia.DR4_COLUMNS, lo=0, hi=10)
    assert "FROM gaiadr4.gaia_source AS g" in q
    assert "LEFT OUTER JOIN gaiadr4.dr3_neighbourhood AS n ON n.source_id = g.source_id" in q
    assert gaia.PRECISE_WHERE_DR4 in q and "astrometric_params_solved" not in q
    assert "g.tentative_parallax_bias" in q and "g.ref_epoch" in q and "n.probable_match" in q
    c = gaia.DR4_COUNTS["precise"].format(lo=0, hi=10)
    assert "gaiadr4.gaia_source" in c and "dr3_neighbourhood" not in c


def test_dr4_ranges_are_checked_by_distinct_sources(monkeypatch):
    # three sources, one of them with two DR3 neighbours: four rows
    rows = pd.DataFrame({"source_id": ["1", "2", "2", "3"], "dr3_source_id": ["11", "12", "13", ""]})
    monkeypatch.setattr(gaia, "_count", lambda name, lo, hi, rel=gaia.DR3: 3)
    monkeypatch.setattr(gaia, "tap_sync", lambda *a, **k: rows)
    assert len(gaia._fetch_range("precise", 0, 10, gaia.DR4)) == 4
    monkeypatch.setattr(gaia, "_count", lambda name, lo, hi, rel=gaia.DR3: 4)
    with pytest.raises(RuntimeError):
        gaia._fetch_range("precise", 0, 10, gaia.DR4)  # a source is missing


def dr4_rows() -> pd.DataFrame:
    """Rows of the DR4 precise query as the archive's CSV gives them (strings)."""
    return pd.DataFrame(
        {
            # 100: two neighbours, the farther one a probable match; 200: a neighbour that is not a
            # probable match (2.5 mag brighter, 90 mas away); 300 and 301: a DR3 source resolved into
            # two in DR4 (both claim 31); 400: no neighbour at all
            "source_id": ["100", "100", "200", "300", "301", "400"],
            "dr3_source_id": ["5853498713190525696", "12", "21", "31", "31", ""],
            "angular_distance": ["3.5", "1.0", "90.0", "40.0", "10.0", ""],
            "probable_match": ["true", "false", "false", "true", "true", ""],
            "magnitude_difference": ["0.01", "3.0", "2.5", "0.2", "0.1", ""],
            "ra": ["10", "10", "20", "30", "30.0001", "40"],
            "dec": ["-5", "-5", "5", "15", "15", "25"],
            "parallax": ["2.0", "2.0", "1.5", "3.0", "3.1", "1.0"],
            "parallax_error": ["0.01", "0.01", "0.01", "0.02", "0.02", "0.005"],
            "pmra": ["10", "10", "-3", "1", "1", ""],
            "pmdec": ["-20", "-20", "4", "2", "2", ""],
            "ruwe": ["1.0", "1.0", "1.1", "0.9", "0.9", "1.0"],
            "phot_g_mean_mag": ["12", "12", "14", "13", "13.1", "15"],
            "bp_rp": ["0.8", "0.8", "1.5", "1.0", "1.1", "2.0"],
            "nu_eff_used_in_astrometry": ["1.5", "1.5", "1.4", "", "1.5", "1.4"],
            "pseudocolour": ["", "", "", "1.5", "", ""],
            "ecl_lat": ["-20", "-20", "10", "30", "30", "45"],
            "ref_epoch": ["2017.5"] * 5 + [""],
            "tentative_parallax_bias": ["-0.01", "-0.01", "-0.02", "", "-0.03", "-0.02"],
            "unreliable_astrometry": ["false", "false", "true", "false", "false", ""],
            "astrometry_origin": ["all_source_astrometry"] * 6,
        }
    )


def test_dr3_counterparts():
    t = gaia.dr3_counterparts(gaia._numeric(dr4_rows()))
    by = dict(zip(t["source_id"], t["dr3_source_id"]))
    assert len(t) == 5
    assert by[100] == 5853498713190525696  # the probable match, although the other neighbour is nearer
    assert by[200] == -1  # no probable match
    assert by[301] == 31 and by[300] == -1  # the nearer of the two claimants
    assert by[400] == -1


def test_normalise_dr4():
    n = gaia.normalise_dr4(gaia._numeric(dr4_rows())).set_index("dr4_source_id")
    assert list(n.loc[[100, 200, 300, 301, 400], "source_id"]) == [5853498713190525696, -1, -1, 31, -1]
    assert list(n.loc[[100, 200, 300, 301, 400], "astrometric_params_solved"]) == [31, 0, 95, 31, 31]
    # the bias of the row, where missing the median of the others
    assert n.loc[100, "parallax_zp"] == pytest.approx(-0.01)
    assert n.loc[300, "parallax_zp"] == pytest.approx(-0.02)
    assert n.loc[400, "ref_epoch"] == gaia.DR4.epoch and n.loc[100, "ref_epoch"] == 2017.5
    assert set(bulk.GAIA_COLUMNS) <= set(n.reset_index().columns)


def test_dr4_stars_through_the_bulk_path(tmp_path):
    n = gaia.normalise_dr4(gaia._numeric(dr4_rows()))
    n.to_parquet(tmp_path / "dr4.parquet", index=False)
    raw = next(bulk.parquet_source(tmp_path / "dr4.parquet"))
    sel = bulk.Selection(min_plx=0.0, max_plx=10.0, max_rel_err=0.01)
    # DR3 source 31 is already in the core catalogue: its DR4 counterpart is left out
    rows = bulk.derive_chunk(raw, sel, photometry(), bulk.SortedIds([31]), bulk.Lookups()).set_index("gaia_dr4", drop=False)
    # 200 has unreliable astrometry; 301 is the core's DR3 source 31
    assert len(rows) == 3
    # the DR3 number of the same star stays its designation, a star DR3 does not have gets its DR4 number
    a = rows[rows["gaia"].notna()].iloc[0]
    assert a["desig_cat"] == Desig.GAIA_DR3
    assert naming.designation_text(a["desig_cat"], a["desig_lo"], a["desig_hi"], a["desig_str"]) == "Gaia DR3 5853498713190525696"
    b = rows[rows["gaia"].isna()]
    assert sorted(b["desig_str"]) == ["Gaia DR4 300", "Gaia DR4 400"]
    # positions are moved from J2017.5 to the tiles' epoch J2016.0 (1.5 years of 10 / -20 mas/yr)
    one = rows[rows["gaia"].notna()].reset_index(drop=True)
    assert one.loc[0, "epoch"] == 2017.5
    at2016 = derive.positions(one.assign(epoch=2016.0))
    u, v = one[["x", "y", "z"]].to_numpy(float)[0], at2016[["x", "y", "z"]].to_numpy(float)[0]
    shift_mas = np.degrees(np.arccos(np.clip(u @ v / (np.linalg.norm(u) * np.linalg.norm(v)), -1, 1))) * 3.6e6
    assert shift_mas == pytest.approx(1.5 * np.hypot(10, 20), rel=0.02)
    # their values are DR4's (the node data carry it in the designation byte)
    assert ((rows["flags"] & (Flag.SRC_GAIA | Flag.GAIA_DR4)) == Flag.SRC_GAIA | Flag.GAIA_DR4).all()


def test_dr3_stars_kept_have_dr3_values(tmp_path):
    # a DR3 star that no DR4 star stands for (gaia.add_dr3_coverage): no DR4 number, DR3's epoch
    n = gaia.normalise_dr4(gaia._numeric(dr4_rows()))
    kept = n[n["dr4_source_id"] == 100].assign(dr4_source_id=-1, source_id=77, ref_epoch=2016.0, ra=50.0)
    pd.concat([n, kept], ignore_index=True).to_parquet(tmp_path / "dr4.parquet", index=False)
    raw = next(bulk.parquet_source(tmp_path / "dr4.parquet"))
    sel = bulk.Selection(min_plx=0.0, max_plx=10.0, max_rel_err=0.01)
    rows = bulk.derive_chunk(raw, sel, photometry(), bulk.SortedIds([31]), bulk.Lookups())
    k = rows[rows["gaia"] == 77]
    assert len(k) == 1 and k["gaia_dr4"].isna().all()
    assert naming.designation_text(k["desig_cat"].iloc[0], k["desig_lo"].iloc[0], k["desig_hi"].iloc[0], None) == "Gaia DR3 77"
    assert k["flags"].iloc[0] & Flag.SRC_GAIA and not k["flags"].iloc[0] & Flag.GAIA_DR4
    assert (rows[rows["gaia"] != 77]["flags"] & Flag.GAIA_DR4).all()


def test_missing_columns():
    listing = pd.DataFrame(
        {
            "table_name": ["gaiadr4.gaia_source"] * 3 + ["gaiadr4.dr3_neighbourhood"],
            "column_name": ["source_id", "RA", "dec", "source_id"],
        }
    )
    req = {"gaiadr4.gaia_source": ["source_id", "ra", "dec"], "gaiadr4.dr3_neighbourhood": ["source_id", "dr3_source_id"], "gaiadr4.x": ["a"]}
    assert gaia.missing_columns(listing, req) == {"gaiadr4.dr3_neighbourhood": ["dr3_source_id"], "gaiadr4.x": ["a"]}
    # every column the DR4 query reads is checked
    for c in gaia.DR4_COLUMNS.split(", "):
        table = "gaiadr4.gaia_source" if c.startswith("g.") else gaia.DR4.dr3_neighbourhood
        assert c.split(".", 1)[1] in gaia.DR4_REQUIRED[table]


def test_dr4_cache_files_are_their_own(tmp_path, monkeypatch):
    seen = []

    def fake(name, lo, hi, rel=gaia.DR3):
        seen.append(rel.key)
        return dr4_rows() if lo == 0 else pd.DataFrame()

    monkeypatch.setattr(gaia, "_fetch_range", fake)
    df = gaia.fetch_xmatch("precise", chunks=2, cache=tmp_path, rel=gaia.DR4, post=gaia.normalise_dr4)
    assert (tmp_path / "gaia_dr4_precise.parquet").exists() and not (tmp_path / "gaia_dr3_precise.parquet").exists()
    assert set(seen) == {"dr4"} and len(df) == 5 and "dr4_source_id" in df


def test_the_visibility_condition_holds_for_standard_solutions_only():
    # (gaia_source gives the source-environment, crowded-field and binary solutions 0 periods)
    q = gaia.DR4_QUERIES["precise"].format(cols=gaia.DR4_COLUMNS, lo=0, hi=10)
    assert "(g.visibility_periods_used >= 10 OR g.astrometry_origin <> 'all_source_astrometry')" in q
    # the binaries with an acceleration solution: their astrometry from the binary table
    a = gaia.DR4_QUERIES["precise_acc"].format(cols=gaia.DR4_ACC_COLUMNS, lo=0, hi=10)
    assert "FROM gaiadr4.nss_acceleration_astro AS t" in a and "g.astrometry_origin = 'nss_acceleration_astro'" in a
    assert "t.parallax / t.parallax_error > 90" in a and "t.parallax," in a and "dr3_neighbourhood" in a
    assert "CASE" not in q + a  # (the archive's ADQL has no CASE)


def reduced(**cols) -> pd.DataFrame:
    """Rows as reduce_dr4 gives them."""
    n = len(cols["source_id"])
    base = {
        "ra": [10.0] * n, "dec": [0.0] * n, "parallax": [2.0] * n, "parallax_error": [0.01] * n, "pmra": [0.0] * n,
        "pmdec": [0.0] * n, "ruwe": [np.nan] * n, "phot_g_mean_mag": [13.0] * n, "bp_rp": [1.0] * n,
        "nu_eff_used_in_astrometry": [np.nan] * n, "pseudocolour": [np.nan] * n, "ecl_lat": [10.0] * n,
        "ref_epoch": [2017.5] * n, "tentative_parallax_bias": [-0.02] * n, "unreliable_astrometry": [False] * n,
        "dr3_probable": [-1] * n, "dr3_probable_d": [np.inf] * n, "dr3_loose": [-1] * n, "dr3_loose_d": [np.inf] * n,
    }
    base.update(cols)
    return pd.DataFrame(base)


def test_reduce_dr4_keeps_the_nearest_neighbours():
    t = gaia.reduce_dr4(gaia._numeric(dr4_rows())).set_index("source_id")
    assert len(t) == 5
    assert t.loc[100, "dr3_probable"] == 5853498713190525696 and t.loc[100, "dr3_probable_d"] == pytest.approx(3.5)
    # a neighbour of the same brightness within LOOSE_MAS that is no probable match: a loose candidate
    rows = dr4_rows()
    rows.loc[2, ["magnitude_difference", "angular_distance"]] = ["0.1", "90"]
    t = gaia.reduce_dr4(rows).set_index("source_id")
    assert t.loc[200, "dr3_probable"] == -1 and t.loc[200, "dr3_loose"] == 21 and t.loc[200, "dr3_loose_d"] == 90
    # (its other neighbour is 3 mag brighter, but at the same position: within TIGHT_MAS)
    assert t.loc[100, "dr3_loose"] == 12 and t.loc[100, "dr3_probable"] == 5853498713190525696
    assert t["unreliable_astrometry"].dtype == bool and t.loc[200, "unreliable_astrometry"]


def test_a_dr3_neighbour_at_the_same_position_is_the_counterpart_whatever_its_magnitude():
    # DR3 gives some sources no G magnitude: the archive makes none of their counterparts a
    # probable match, and their magnitude difference is unknown
    def counterpart_of_200(distance: str) -> int:
        rows = dr4_rows()
        rows.loc[2, ["magnitude_difference", "angular_distance"]] = ["", distance]
        t = gaia.dr3_counterparts(gaia._numeric(rows))
        return int(t.loc[t["source_id"] == 200, "dr3_source_id"].iloc[0])

    assert counterpart_of_200("0.4") == 21
    assert counterpart_of_200("65") == -1  # (beyond TIGHT_MAS the magnitudes must agree)


def test_resolve_dr3_gives_each_number_once():
    t = reduced(
        source_id=[1, 2, 3, 4, 5],
        # 1 and 2 claim DR3 source 7 as probable match (2 is nearer); 3 has a loose neighbour 7 (taken),
        # 4 and 5 the loose neighbour 8 (5 is nearer)
        dr3_probable=[7, 7, -1, -1, -1], dr3_probable_d=[30.0, 10.0, np.inf, np.inf, np.inf],
        dr3_loose=[-1, -1, 7, 8, 8], dr3_loose_d=[np.inf, np.inf, 80.0, 200.0, 150.0],
    )
    assert list(gaia.resolve_dr3(t)) == [-1, 7, -1, -1, 8]


def test_a_star_measured_twice_stays_once_as_the_better_entry():
    mas = 1 / 3.6e6
    t = gaia.normalise_dr4(reduced(
        source_id=[1, 2, 3, 4, 5, 6, 7],
        # 1 and 2: 50 mas apart, the same star (2 measured better, 1 has the DR3 number); 3: 100 mas
        # from 4 but 2 mag fainter (a companion); 5: far away; 6 and 7: 30 mas apart, 3 mag apart
        # (closer than Gaia can tell two sources apart: the same star)
        ra=[10.0, 10.0 + 50 * mas, 20.0, 20.0 + 100 * mas, 30.0, 40.0, 40.0 + 30 * mas],
        parallax=[2.0, 2.01, 3.0, 3.0, 1.0, 4.0, 4.0], parallax_error=[0.02, 0.01, 0.01, 0.01, 0.01, 0.01, 0.02],
        phot_g_mean_mag=[13.0, 13.1, 15.0, 13.0, 12.0, 14.0, 17.0],
        dr3_probable=[11, -1, -1, -1, -1, -1, -1], dr3_probable_d=[5.0, np.inf, np.inf, np.inf, np.inf, np.inf, np.inf],
    ))
    out = gaia.drop_duplicates(t).set_index("dr4_source_id")
    assert sorted(out.index) == [2, 3, 4, 5, 6]
    assert out.loc[2, "source_id"] == 11  # the DR3 number goes to the entry kept


def test_the_dr3_selection_is_covered_once():
    mas = 1 / 3.6e6
    dr4 = gaia.normalise_dr4(reduced(
        source_id=[1, 2, 3, 6],
        ra=[10.0, 20.0, 30.0, 60.0], phot_g_mean_mag=[13.0, 13.0, 13.0, 13.0],
        dr3_probable=[101, -1, 103, -1], dr3_probable_d=[5.0, np.inf, 5.0, np.inf],
    ))
    dr3 = pd.DataFrame({
        # 101: DR4 star 1; 102: DR4 star 2 by position (100 mas, after 1.5 years at 40 mas/yr);
        # 103: DR4 star 3, which does not pass the selection, so it is kept from DR3; 104: nowhere in DR4;
        # 105: not in the selection; 106: DR4 star 6 (10 mas away), without a G magnitude in DR3
        "source_id": np.array([101, 102, 103, 104, 105, 106], np.int64),
        "ra": [10.0, 20.0, 30.0, 40.0, 50.0, 60.0], "dec": [0.0, -100 * mas, 0.0, 0.0, 0.0, 10 * mas],
        "pmra": [0.0] * 6, "pmdec": [0.0, 40.0, 0.0, 0.0, 0.0, 0.0],
        "parallax": [2.0] * 6, "parallax_error": [0.01] * 6, "phot_g_mean_mag": [13.0] * 5 + [np.nan],
        "astrometric_params_solved": [31] * 6, "parallax_zp": [-0.02] * 6,
    })
    keep4 = np.array([True, True, False, True])
    keep3 = np.array([True, True, True, True, False, True])
    out = gaia.add_dr3_coverage(dr4, dr3, keep4, keep3)
    by = out.set_index("dr4_source_id")
    assert by.loc[1, "source_id"] == 101 and by.loc[2, "source_id"] == 102  # found by position
    assert by.loc[6, "source_id"] == 106
    kept3 = out[out["dr4_source_id"] < 0]
    assert sorted(kept3["source_id"]) == [103, 104]
    assert (kept3["ref_epoch"] == gaia.DR3.epoch).all()
    assert out["dr4_source_id"].dtype == np.int64


def test_a_piece_over_the_archive_time_limit_is_asked_for_in_halves(monkeypatch):
    import requests

    class Resp:
        status_code = 408

    def tap_sync(endpoint, query, **kw):
        lo, hi = map(int, query.split())
        if hi - lo > 25:  # (the archive stops such queries at 60 s)
            raise requests.HTTPError("408", response=Resp())
        return pd.DataFrame({"source_id": [str(i) for i in range(lo, hi) if i % 10 == 0]})

    monkeypatch.setattr(gaia, "QUERIES", {"test": "{lo} {hi}"})
    monkeypatch.setattr(gaia, "_count", lambda name, lo, hi, rel=gaia.DR3: sum(1 for i in range(lo, hi) if i % 10 == 0))
    monkeypatch.setattr(gaia, "tap_sync", tap_sync)
    df = gaia._fetch_range("test", 0, 100)
    assert sorted(df["source_id"].astype(int)) == list(range(0, 100, 10))
    # a count over the limit too
    monkeypatch.setattr(gaia, "_count", lambda name, lo, hi, rel=gaia.DR3: (_ for _ in ()).throw(requests.HTTPError("408", response=Resp())) if hi - lo > 50 else sum(1 for i in range(lo, hi) if i % 10 == 0))
    assert len(gaia._fetch_range("test", 0, 100)) == 10


def test_downloads_stop_at_the_deadline_and_go_on_later(tmp_path, monkeypatch):
    calls = []

    def fake(name, lo, hi, rel=gaia.DR3):
        calls.append(lo)
        return pd.DataFrame({"source_id": [str(lo + 1)]})

    monkeypatch.setattr(gaia, "_fetch_range", fake)
    monkeypatch.setenv(gaia.DEADLINE_ENV, "1")  # long past
    with pytest.raises(gaia.DownloadIncomplete):
        gaia.fetch_xmatch("precise", chunks=4, cache=tmp_path, rel=gaia.DR4, workers=2)
    assert calls == [] and not (tmp_path / "gaia_dr4_precise.parquet").exists()
    monkeypatch.delenv(gaia.DEADLINE_ENV)
    df = gaia.fetch_xmatch("precise", chunks=4, cache=tmp_path, rel=gaia.DR4, workers=2)
    assert len(calls) == 4 and len(df) == 4
    # (the pieces arrived whole: no temporary files are left)
    assert not list(tmp_path.rglob("*.tmp"))


def test_combine_dr4_takes_the_binaries_and_the_dr3_stars_it_lacks():
    main = gaia.reduce_dr4(gaia._numeric(dr4_rows()))
    acc = reduced(source_id=[900], ra=[60.0], parallax=[1.5], parallax_error=[0.005], dr3_probable=[77], dr3_probable_d=[3.0])
    dr3 = pd.DataFrame({
        "source_id": np.array([77, 88], np.int64), "ra": [60.0, 70.0], "dec": [0.0, 0.0], "pmra": [0.0, 0.0], "pmdec": [0.0, 0.0],
        "parallax": [1.5, 2.5], "parallax_error": [0.005, 0.005], "ruwe": [1.0, 1.0], "phot_g_mean_mag": [13.0, 12.0],
        "bp_rp": [1.0, 1.0], "nu_eff_used_in_astrometry": [1.5, 1.5], "pseudocolour": [np.nan, np.nan], "ecl_lat": [5.0, 5.0],
        "astrometric_params_solved": [31, 31],
    })
    out = gaia.combine_dr4(main, acc, dr3)
    assert 900 in set(out["dr4_source_id"]) and out.set_index("dr4_source_id").loc[900, "source_id"] == 77
    # DR3 source 88 has no DR4 star: it stays, from DR3
    assert list(out.loc[out["dr4_source_id"] < 0, "source_id"]) == [88]
    assert set(bulk.GAIA_COLUMNS + bulk.EXTRA_COLUMNS) <= set(out.columns)


def test_solutions_without_a_parallax_bias_need_dr3s_confirmation(monkeypatch):
    # DR4's source-environment solutions have no parallax bias: 1 agrees with its DR3 counterpart, 2
    # does not (a faint source with a tiny formal error), 3's counterpart is not in the DR3 selection
    # (asked for by number: agrees), 4 has no DR3 counterpart; 5 is a standard solution
    nan = np.nan
    dr4 = gaia.normalise_dr4(reduced(
        source_id=[1, 2, 3, 4, 5], ra=[10.0, 20.0, 30.0, 40.0, 50.0], parallax=[2.0, 3.5, 1.2, 2.0, 2.0],
        parallax_error=[0.02, 0.03, 0.01, 0.01, 0.01], tentative_parallax_bias=[nan, nan, nan, nan, -0.02],
        dr3_probable=[11, 12, 13, -1, 15], dr3_probable_d=[1.0, 1.0, 1.0, np.inf, 1.0],
    ))
    dr3 = pd.DataFrame({
        "source_id": np.array([11, 12, 15], np.int64), "parallax": [2.03, 0.4, 2.0], "parallax_error": [0.02, 0.05, 0.02],
        "ruwe": [1.0, 1.0, 1.0], "parallax_zp": [-0.02, -0.02, -0.02],
    })
    asked = []

    def fetch_ids(ids, refresh=False, workers=1):
        asked.extend(int(v) for v in ids)
        return pd.DataFrame({"source_id": np.array([13], np.int64), "parallax": [1.21], "parallax_error": [0.02], "ruwe": [1.1],
                             "phot_g_mean_mag": [15.0], "nu_eff_used_in_astrometry": [1.5], "pseudocolour": [nan], "ecl_lat": [10.0],
                             "astrometric_params_solved": [31]})

    monkeypatch.setattr(gaia, "fetch_ids", fetch_ids)
    no_bias = np.array([True, True, True, True, False])
    out = gaia.check_no_bias(dr4, no_bias, dr3)
    assert asked == [13]
    assert sorted(out["dr4_source_id"]) == [1, 3, 5]


def test_queries_within_200_pc():
    q = gaia.DR4_QUERIES["near"].format(cols=gaia.DR4_COLS["near"], lo=0, hi=10)
    # reliable standard solutions with enough visibility periods, and the binaries' orbits; not the
    # source environment's and crowded fields' solutions
    assert "g.unreliable_astrometry = 'false'" in q and "g.visibility_periods_used >= 10" in q
    assert "nss_two_body_orbit" in q and "nss_multiple_orbits" in q and "environment" not in q
    assert "g.parallax > 4.9" in q and "g.parallax_over_error > 9" in q and "radial_velocity" in q
    acc = gaia.DR4_QUERIES["near_acc"].format(cols=gaia.DR4_COLS["near_acc"], lo=0, hi=10)
    assert "t.parallax > 4.9" in acc and "t.parallax / t.parallax_error > 9" in acc and "g.radial_velocity" in acc


def core_rows(rows):
    """load_core's rows (strings, as the archive's CSV gives them)."""
    base = dict(angular_distance="5.0", magnitude_difference="0.01", probable_match="true", ra="10.0", dec="0.0",
                parallax="20.0", parallax_error="0.01", pmra="1.0", pmdec="2.0", ruwe="1.0", phot_g_mean_mag="9.0",
                bp_rp="0.9", nu_eff_used_in_astrometry="1.5", pseudocolour="", ecl_lat="10.0", ref_epoch="2017.5",
                tentative_parallax_bias="-0.02", unreliable_astrometry="false", astrometry_origin="all_source_astrometry",
                radial_velocity="", radial_velocity_error="")
    return gaia._core_rows(pd.DataFrame([{**base, **{k: str(v) for k, v in r.items()}} for r in rows]))


def test_core_dr4_takes_the_nearest_probable_match_once():
    t = core_rows([
        dict(dr3_source_id=1, source_id=101, angular_distance=3.0, radial_velocity=-7.5),
        dict(dr3_source_id=1, source_id=102, angular_distance=900.0, probable_match="false"),   # a neighbour
        dict(dr3_source_id=2, source_id=201, angular_distance=8.0),
        dict(dr3_source_id=2, source_id=202, angular_distance=2.0),                           # the nearer one
        dict(dr3_source_id=3, source_id=301, angular_distance=40.0),                          # 301 is 4's too, nearer
        dict(dr3_source_id=4, source_id=301, angular_distance=10.0),
        dict(dr3_source_id=5, source_id=501, probable_match="false"),                         # no probable match
    ])
    c = gaia.core_dr4(t).set_index("source_id")
    assert dict(c["dr4_source_id"]) == {1: 101, 2: 202, 4: 301}
    assert c.loc[1, "radial_velocity"] == -7.5 and c.loc[1, "ref_epoch"] == 2017.5 and c.loc[1, "parallax_zp"] == -0.02
    assert c.loc[1, "astrometric_params_solved"] == 31


def test_core_dr4_measures_the_acceleration_solutions_anew():
    # DR4's dr3_neighbourhood measures a binary with an acceleration solution without its proper
    # motion: 7's counterpart 701 (300 mas/yr) is 450 mas off there and no probable match
    shift = 300.0 * 1.5 / 3.6e6
    t = core_rows([
        dict(dr3_source_id=7, source_id=701, angular_distance=450.0, probable_match="false", ra=10.0 + shift, pmra=300.0, pmdec=0.0,
             magnitude_difference=0.03),
        dict(dr3_source_id=8, source_id=801, angular_distance=1.0, probable_match="false", ra=20.0, pmra=0.0, pmdec=0.0,
             magnitude_difference=2.0),                                     # 2 mag apart, at its position
        dict(dr3_source_id=9, source_id=901, angular_distance=5.0, ra=30.0, pmra=0.0, pmdec=0.0),
        dict(dr3_source_id=9, source_id=902, angular_distance=1.0, probable_match="false", ra=30.0, pmra=0.0, pmdec=0.0),
        dict(dr3_source_id=11, source_id=1001, angular_distance=5.0, ra=40.0, pmra=0.0, pmdec=0.0),
        dict(dr3_source_id=10, source_id=1001, angular_distance=100.0, probable_match="false", ra=40.0, pmra=0.0, pmdec=0.0),
        # 12 has no G magnitude in DR3: no probable match, no magnitude difference
        dict(dr3_source_id=12, source_id=1201, angular_distance=0.3, probable_match="false", ra=50.0, pmra=0.0, pmdec=0.0,
             magnitude_difference=""),
    ])
    dr3 = pd.DataFrame({"source_id": np.array([7, 8, 9, 10, 11, 12], np.int64), "ra": [10.0, 20.0, 30.0, 40.0, 40.0, 50.0],
                        "dec": [0.0, 0.0, 0.0, 0.1 / 3600, 0.0, 0.0]})
    assert dict(gaia.core_dr4(t).set_index("source_id")["dr4_source_id"]) == {9: 901, 11: 1001}
    # with the DR3 positions: 7 takes 701 and 12 1201; 8 takes 801 (2 mag apart, but at its position:
    # within TIGHT_MAS); 9 keeps its probable match, 10 finds 1001 taken
    got = dict(gaia.core_dr4(t, dr3).set_index("source_id")["dr4_source_id"])
    assert got == {7: 701, 8: 801, 9: 901, 11: 1001, 12: 1201}


def test_dr3_neighbours_measured_anew(monkeypatch):
    shift = 300.0 * 1.5 / 3.6e6
    acc = pd.DataFrame({
        "source_id": np.array([501, 502, 503, 504, 505, 506], np.int64),
        "ra": [10.0 + shift, 20.0, 30.0 + 200 / 3.6e6, 40.0, 50.0, 60.0],
        "dec": 0.0, "pmra": [300.0, 0.0, 133.3333, 0.0, 0.0, 0.0], "pmdec": 0.0, "ref_epoch": 2017.5,
        "dr3_probable": np.array([-1, 52, -1, -1, -1, -1], np.int64), "dr3_probable_d": [np.inf, 3.0, np.inf, np.inf, np.inf, np.inf],
        "dr3_loose": np.array([-1, -1, 53, -1, -1, -1], np.int64), "dr3_loose_d": [np.inf, np.inf, 200.0, np.inf, np.inf, np.inf],
    })
    asked = []

    def tap_sync(url, q, **k):
        asked.append(q)
        return pd.DataFrame({"source_id": ["501", "503", "503", "504", "505"], "dr3_source_id": ["51", "53", "63", "54", "55"],
                             "magnitude_difference": ["0.02", "0.1", "0.05", "0.0", ""],
                             "dr3_ra": ["10.0", "30.0", "30.0", str(40.0 + 400 / 3.6e6), "50.0"], "dr3_dec": "0.0"})

    monkeypatch.setattr(gaia, "tap_sync", tap_sync)
    out = gaia.remeasure(acc, np.array([True] * 5 + [False])).set_index("source_id")
    assert len(asked) == 1 and "502" not in asked[0] and "506" not in asked[0] and "gaiadr3.gaia_source" in asked[0]
    assert out.loc[501, "dr3_loose"] == 51 and out.loc[501, "dr3_loose_d"] < 1.0
    # (503's two neighbours at the same place: the first; 504's is 400 mas away)
    assert out.loc[503, "dr3_loose"] == 53 and out.loc[504, "dr3_loose"] == -1 and out.loc[502, "dr3_probable"] == 52
    # 505's neighbour has no magnitude (DR3 gave it none), but it is at its position
    assert out.loc[505, "dr3_loose"] == 55
    assert gaia.resolve_dr3(out.reset_index()).tolist() == [51, 52, 53, -1, 55, -1]


def test_catalogue_stars_take_dr4_values_where_more_precise():
    dr3 = pd.DataFrame({
        "source_id": np.array([1, 2, 3, 4, 5, 6, 7, 8], np.int64), "ra": 10.0, "dec": 0.0,
        "parallax": [20.0, 20.0, 20.0, 20.0, 20.0, 49.05, np.nan, 20.0],
        "parallax_error": [0.02, 0.02, 0.005, 0.02, 0.02, 0.72, np.nan, 0.02], "pmra": 0.5, "pmdec": 0.5,
        "ruwe": [1.0, 3.0, 1.0, 1.0, 1.0, 2.35, np.nan, 1.0],
        "phot_g_mean_mag": 9.0, "bp_rp": 0.9, "nu_eff_used_in_astrometry": 1.5, "pseudocolour": np.nan, "ecl_lat": 10.0,
        "astrometric_params_solved": [31] * 6 + [3, 31], "parallax_zp": -0.03,
    })
    core = gaia.core_dr4(core_rows([
        dict(dr3_source_id=1, source_id=101, parallax_error=0.01, radial_velocity=4.0),   # more precise
        dict(dr3_source_id=2, source_id=201, parallax_error=0.03, ruwe=1.0),               # DR3's error inflated by its RUWE 3
        dict(dr3_source_id=3, source_id=301, parallax_error=0.01),                          # DR3 more precise
        dict(dr3_source_id=4, source_id=401, parallax_error=0.001, unreliable_astrometry="true"),
        # solutions without a parallax bias (DR4's source-environment pipeline): one that agrees with
        # DR3 (Kelu-1), one for a star DR3 has no parallax of (HR 7637), one far off DR3's
        dict(dr3_source_id=6, source_id=601, parallax=53.31, parallax_error=0.18, ruwe="", tentative_parallax_bias="",
             unreliable_astrometry=""),
        dict(dr3_source_id=7, source_id=701, parallax=67.17, parallax_error=0.03, ruwe="", tentative_parallax_bias=""),
        dict(dr3_source_id=8, source_id=801, parallax=25.0, parallax_error=0.01, ruwe="", tentative_parallax_bias=""),
    ]))
    out = gaia.overlay_dr4(dr3, core).set_index("source_id")
    assert list(out["dr4_source_id"]) == [101, 201, -1, -1, -1, 601, -1, -1]
    assert out.loc[1, "parallax_error"] == 0.01 and out.loc[1, "ref_epoch"] == 2017.5 and out.loc[1, "radial_velocity"] == 4.0
    assert out.loc[1, "parallax_zp"] == -0.02 and out.loc[1, "pmra"] == 1.0
    assert out.loc[3, "parallax_error"] == 0.005 and out.loc[3, "ref_epoch"] == 2016.0 and np.isnan(out.loc[3, "radial_velocity"])
    assert out.loc[4, "parallax_zp"] == -0.03 and out.loc[5, "ref_epoch"] == 2016.0


def test_catalogue_stars_dr4_values_are_asked_for_by_number_and_go_on_later(tmp_path, monkeypatch):
    asked = []

    def query(ids):
        asked.append(list(ids))
        return pd.DataFrame([{**dict(core_rows([dict(dr3_source_id=i, source_id=1000 + i)]).iloc[0].astype(str))} for i in ids])

    monkeypatch.setattr(gaia, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(gaia, "CORE_IDS_PER_QUERY", 2)
    monkeypatch.setattr(gaia, "_core_query", query)
    monkeypatch.setenv(gaia.DEADLINE_ENV, "1")  # long past: nothing asked
    with pytest.raises(gaia.DownloadIncomplete):
        gaia.load_core([5, 1, 3, 2, 4])
    assert asked == []
    monkeypatch.delenv(gaia.DEADLINE_ENV)
    rows = gaia.load_core([5, 1, 3, 2, 4])
    assert asked == [[1, 2], [3, 4], [5]] and sorted(rows["dr3_source_id"]) == [1, 2, 3, 4, 5]
    assert set(gaia.core_dr4(rows)["dr4_source_id"]) == {1001, 1002, 1003, 1004, 1005}
    # the cache answers; a new number costs only its own query
    asked.clear()
    rows = gaia.load_core([1, 2, 3, 4, 5, 6])
    assert asked == [[6]] and len(rows) == 6 and not list(tmp_path.rglob("*.tmp*"))


def test_field_within_200_pc_from_dr4(tmp_path, monkeypatch):
    dr3 = pd.DataFrame({
        "source_id": [str(v) for v in (31, 32, 33)], "ra": ["10.0", "20.0", "30.0"], "dec": "0.0",
        "parallax": ["7.0", "8.0", "9.0"], "parallax_error": "0.1", "pmra": "0.0", "pmdec": "0.0", "ruwe": "1.0",
        "phot_g_mean_mag": "14.0", "bp_rp": "2.0", "nu_eff_used_in_astrometry": "1.5", "pseudocolour": "", "ecl_lat": "5.0",
        "astrometric_params_solved": "31",
    })
    near = gaia.normalise_dr4(gaia._numeric(pd.DataFrame({
        "source_id": ["131", "777"], "dr3_source_id": ["31", ""], "angular_distance": ["2.0", ""],
        "probable_match": ["true", ""], "magnitude_difference": ["0.01", ""], "ra": ["10.0", "40.0"], "dec": ["0.0", "0.0"],
        "parallax": ["10.5", "30.0"], "parallax_error": ["0.05", "0.1"], "pmra": "0.0", "pmdec": "0.0", "ruwe": "1.0",
        "phot_g_mean_mag": "14.0", "bp_rp": "2.0", "nu_eff_used_in_astrometry": "1.5", "pseudocolour": "", "ecl_lat": "5.0",
        "ref_epoch": "2017.5", "tentative_parallax_bias": "-0.02", "unreliable_astrometry": "false",
        "radial_velocity": ["12.0", ""], "radial_velocity_error": ["0.5", ""],
    })))
    monkeypatch.setattr(gaia, "fetch_xmatch", lambda *a, **k: gaia._numeric(dr3.copy()))
    monkeypatch.setattr(gaia, "load_near", lambda refresh=False: near)
    f = gaia.load_field(rel=gaia.DR4).set_index("dr4_source_id")
    # DR3's 31 moved inside 100 pc with DR4 (and takes its radial velocity); 777 only DR4 has; 32 and 33
    # have no DR4 counterpart and stay with DR3's values
    assert f.loc[131, "source_id"] == 31 and f.loc[131, "radial_velocity"] == 12.0 and f.loc[777, "source_id"] == -1
    kept = f.loc[-1].set_index("source_id")
    assert sorted(kept.index) == [32, 33] and set(kept["ref_epoch"]) == {2016.0}
    assert gaia.load_field(rel=gaia.DR3)["source_id"].tolist() == [31, 32, 33]


def test_rows_by_number_are_those_asked_for(tmp_path, monkeypatch):
    # the cache keeps every number asked for so far; a call gets the rows of its own numbers only
    asked = []

    def tap_sync(url, q, **k):
        ids = [int(v) for v in q.split("IN (")[1].rstrip(")").split(",")]
        asked.append(ids)
        return pd.DataFrame({"source_id": [str(v) for v in ids], **{c: "1.0" for c in gaia.NUMERIC}})

    monkeypatch.setattr(gaia, "tap_sync", tap_sync)
    assert sorted(gaia.fetch_ids([1, 2, 3], cache=tmp_path)["source_id"]) == [1, 2, 3]
    assert sorted(gaia.fetch_ids([3, 4], cache=tmp_path, workers=2)["source_id"]) == [3, 4]
    assert asked == [[1, 2, 3], [4]]
