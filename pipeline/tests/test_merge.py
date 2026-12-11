import numpy as np
import pandas as pd

from galmap import merge
from galmap.flags import Flag


def athyg_frame(rows):
    base = dict(
        id=1, tyc=None, gaia=pd.NA, hyg=pd.NA, hip=pd.NA, hd=pd.NA, hr=pd.NA, gl=None, bayer=None, flam=pd.NA,
        con="Cen", proper=None, dec=0.0, pos_src="T", dist=10.0, dist_src="G_R3", spect=None, pm_src="G_R3",
        mag_src="T", pmra=0.0, pmdec=0.0, ra_deg=10.0, epoch=2000.0, gj=None, vmag=8.0, bv=0.6, is_sun=False,
    )
    df = pd.DataFrame([{**base, **r} for r in rows])
    for c in ("gaia", "hyg", "hip", "hd", "hr", "flam"):
        df[c] = df[c].astype("Int64")
    return df


def gaia_frame(rows):
    base = dict(ra=10.0, dec=0.0, parallax=100.0, parallax_error=0.05, pmra=0.0, pmdec=0.0, ruwe=1.0,
                phot_g_mean_mag=7.8, bp_rp=0.8, parallax_zp=-0.02)
    df = pd.DataFrame([{**base, **r} for r in rows])
    df["source_id"] = df["source_id"].astype("Int64")
    return df


def test_link_gaia_rejects_inconsistent_photometry():
    a = athyg_frame([
        dict(id=1, gaia=111, vmag=1.3),   # bright star linked to a G=20.9 neighbour (like alpha Cen B)
        dict(id=2, gaia=222, vmag=8.0),
    ])
    g = gaia_frame([dict(source_id=111, phot_g_mean_mag=20.9), dict(source_id=222, phot_g_mean_mag=7.8)])
    out = merge.link_gaia(a, g)
    assert list(out["gaia_status"]) == ["rejected", "ok"]
    assert np.isnan(out.loc[0, "g_parallax"]) and out.loc[1, "g_parallax"] == 100.0


def test_link_gaia_shared_id_keeps_best_match():
    a = athyg_frame([dict(id=1, gaia=333, vmag=8.0), dict(id=2, gaia=333, vmag=11.5)])
    g = gaia_frame([dict(source_id=333, phot_g_mean_mag=7.8)])
    out = merge.link_gaia(a, g)
    assert list(out["gaia_status"]) == ["ok", "loser"]


def hyg_frame():
    return pd.DataFrame({"hyg": pd.array([], dtype="Int64"), "hyg_var": [], "hyg_base": [], "hyg_comp": pd.array([], dtype="Int64"), "hyg_proper": []})


def test_athyg_rows_use_gaia_parallax_with_zero_point():
    a = athyg_frame([dict(id=1, gaia=222, dist=9.0)])
    g = gaia_frame([dict(source_id=222, parallax=100.0, parallax_zp=-0.02)])
    rows = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    assert abs(rows.loc[0, "plx"] - 100.02) < 1e-9
    assert rows.loc[0, "plx_src"] == "gaia" and rows.loc[0, "epoch"] == 2016.0


def gcns_frame(rows):
    base = dict(ra=10.0, dec=0.0, plx=50.0, plx_err=0.02, pmra=0.0, pmdec=0.0, gmag=12.0, bpmag=13.0, rpmag=11.0,
                ruwe=1.0, gcns_prob=1.0, wd_prob=0.0, dist50=0.02, dist16=0.02, dist84=0.02, name_2mass=None, jmag=9.0, bp_rp=2.0)
    df = pd.DataFrame([{**base, **r} for r in rows])
    df["source_id"] = df["source_id"].astype("Int64")
    return df


def test_merge_gcns_updates_and_appends():
    a = athyg_frame([dict(id=1, gaia=222)])
    g = gaia_frame([dict(source_id=222)])
    s = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    out = merge.merge_gcns(s, gcns_frame([dict(source_id=222, plx=99.0), dict(source_id=999, plx=40.0)]))
    assert len(out) == 2
    # the row already present keeps its zero-point corrected Gaia DR3 parallax
    assert abs(out.loc[0, "plx"] - 100.02) < 1e-9 and out.loc[0, "src"] & Flag.SRC_GCNS and out.loc[0, "src"] & Flag.SRC_ATHYG
    assert out.loc[1, "gaia"] == 999 and out.loc[1, "src"] == Flag.SRC_GCNS
    # new GCNS rows get a zero point too (global value without the Gaia table)
    assert abs(out.loc[1, "plx"] - 40.017) < 1e-9


def test_merge_gcns_uses_dr3_zero_point_from_gaia_table():
    a = athyg_frame([dict(id=1, gaia=222)])
    g = gaia_frame([dict(source_id=222), dict(source_id=999, parallax=40.0, parallax_zp=-0.03, ruwe=2.0, parallax_error=0.1)])
    s = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    out = merge.merge_gcns(s, gcns_frame([dict(source_id=999, plx=40.0)]), g)
    assert abs(out.loc[1, "plx"] - 40.03) < 1e-9 and abs(out.loc[1, "plx_err"] - 0.2) < 1e-9  # error inflated by RUWE


def hip_frame(rows):
    return pd.DataFrame([{**dict(ra=10.0, dec=0.0, pm_ra=0.0, pm_de=0.0, hp_mag=8.0, b_v=0.6), **r} for r in rows])


def test_rejected_gaia_link_never_supplies_the_distance():
    # AT-HYG's distance came from the rejected (faint, unrelated) Gaia source
    a = athyg_frame([dict(id=1, gaia=111, vmag=10.3, dist=360.0, dist_src="G_R3", hip=1512), dict(id=2, gaia=112, vmag=10.3, dist=360.0)])
    g = gaia_frame([dict(source_id=111, phot_g_mean_mag=19.6, parallax=2.77), dict(source_id=112, phot_g_mean_mag=19.6, parallax=2.77)])
    rows = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame(), hip_frame([dict(hip=1512, plx=17.0, e_plx=1.2)]))
    assert rows.loc[0, "plx"] == 17.0 and rows.loc[0, "plx_src"] == "hip" and pd.isna(rows.loc[0, "gaia"])
    assert np.isnan(rows.loc[1, "plx"])  # no other distance: unusable


def test_hipparcos_preferred_over_high_ruwe_gaia():
    a = athyg_frame([dict(id=1, gaia=222, hip=7, vmag=3.6), dict(id=2, gaia=223, hip=8, vmag=8.0)])
    g = gaia_frame([dict(source_id=222, parallax=24.02, parallax_error=0.19, ruwe=2.56, phot_g_mean_mag=3.5),
                    dict(source_id=223, parallax=24.02, parallax_error=0.05, ruwe=1.0)])
    rows = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame(), hip_frame([dict(hip=7, plx=27.10, e_plx=0.20), dict(hip=8, plx=25.0, e_plx=0.5)]))
    assert rows.loc[0, "plx_src"] == "hip" and rows.loc[0, "plx"] == 27.10
    assert rows.loc[0, "gaia"] == 222  # still the same Gaia source for all later matching
    assert rows.loc[1, "plx_src"] == "gaia"


def test_shared_gaia_id_gliese_row_is_merged_into_winner():
    a = athyg_frame([
        dict(id=1, gaia=333, tyc="1272-658-1", vmag=8.0),
        dict(id=2, gaia=333, vmag=8.6, gj="GJ 3275", ra_deg=10.001, epoch=1991.2),  # Gliese entry of the same star
    ])
    g = gaia_frame([dict(source_id=333, phot_g_mean_mag=7.8)])
    rows = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    assert len(rows) == 1 and rows.loc[0, "gj"] == "GJ 3275" and rows.loc[0, "tyc"] == "1272-658-1"


def test_dedupe_merges_catalogue_row_into_gaia_row():
    a = athyg_frame([dict(id=1, gaia=pd.NA, gj="GJ 1003", dist=21.1, dist_src="GJ", ra_deg=10.002, epoch=1991.2, vmag=12.0, tyc=None)])
    s = merge.athyg_rows(merge.link_gaia(a, gaia_frame([dict(source_id=1)])), hyg_frame())
    out = merge.merge_gcns(s, gcns_frame([dict(source_id=555, plx=47.4, ra=10.0, gmag=11.2, bp_rp=2.3)]))
    out = merge.dedupe_against_gaia(out)
    assert len(out) == 1 and out.loc[0, "gaia"] == 555 and out.loc[0, "gj"] == "GJ 1003"


def test_catalogue_row_without_a_distance_gives_its_names_to_the_gaia_row():
    # a Tycho/HD star whose catalogue distance is unusable (Gaia DR3 measured no parallax) and the
    # Gaia DR4 row of the same star 0.36" away: its numbers move there; another one 3" off stays
    a = athyg_frame([
        dict(id=1, tyc="455-2021-1", hd=173195, dist=np.nan, dist_src="NONE", ra_deg=10.0001, vmag=8.9),
        dict(id=2, tyc="455-9999-1", hd=999999, dist=np.nan, dist_src="NONE", ra_deg=20.0 + 3 / 3600, vmag=8.9),
    ])
    s = merge.athyg_rows(merge.link_gaia(a, gaia_frame([dict(source_id=1)])), hyg_frame())
    out = merge.merge_gcns(s, gcns_frame([dict(source_id=555, plx=50.3, ra=10.0, gmag=8.47, bp_rp=1.43),
                                          dict(source_id=556, plx=50.3, ra=20.0, gmag=8.47, bp_rp=1.43)]))
    out = merge.dedupe_against_gaia(out).set_index("gaia")
    assert out.loc[555, "hd"] == 173195 and out.loc[555, "tyc"] == "455-2021-1"
    assert pd.isna(out.loc[556, "hd"])


def census_frame(rows):
    base = dict(
        census_row=0, census_name="X", depth=0, is_leaf=True, parent_row=-1, system_row=0, n_comps_row=1,
        common_name=None, bayer_flamsteed=None, gaia=pd.NA, hip=pd.NA, hd_name=None, hr_name=None, gj=None,
        var_name=None, tyc=None, ra=10.0, dec=0.0, epoch=2016.0, plx=100.0, plx_err=0.01, pmra=0.0, pmdec=0.0,
        spt_opt=None, spt_nir=None, teff=np.nan, mass=np.nan, wd_name=None, gmag=np.nan, bp=np.nan, rp=np.nan,
        jmag=np.nan, n_planets=np.nan, catalog_names=[], system_size=1, bp_rp=np.nan, spect=None,
        brown_dwarf=False, white_dwarf=False,
    )
    df = pd.DataFrame([{**base, **r} for r in rows])
    df["gaia"] = df["gaia"].astype("Int64")
    df["hip"] = df["hip"].astype("Int64")
    return df


def test_merge_census_replaces_unresolved_pair_and_drops_phantoms():
    a = athyg_frame([
        dict(id=1, gaia=500, ra_deg=50.0, dec=10.0),            # Gaia sees an unresolved pair
        dict(id=2, gaia=pd.NA, dist=3.0, dist_src="H", ra_deg=200.0, dec=-30.0, hip=42),  # phantom neighbour
        dict(id=3, gaia=600, ra_deg=100.0, dec=5.0),             # a single census star
    ])
    g = gaia_frame([dict(source_id=500, ra=50.0, dec=10.0), dict(source_id=600, ra=100.0, dec=5.0)])
    s = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    c = census_frame([
        dict(census_row=0, census_name="Pair AB", is_leaf=False, system_row=0, gaia=500, ra=50.0, dec=10.0, system_size=2),
        dict(census_row=1, census_name="Pair A", depth=1, parent_row=0, system_row=0, ra=50.0, dec=10.0, system_size=2),
        dict(census_row=2, census_name="Pair B", depth=1, parent_row=0, system_row=0, ra=50.0, dec=10.0, system_size=2,
             spect="L5", brown_dwarf=True),
        dict(census_row=3, census_name="Single", system_row=3, gaia=600, ra=100.0, dec=5.0, plx=101.0),
    ])
    out = merge.merge_census(s, c)
    names = sorted(n for n in out["census_name"] if isinstance(n, str))
    assert names == ["Pair A", "Pair B", "Single"]
    # the unresolved Gaia row (id 1) was replaced by the two components, the phantom was dropped
    assert len(out) == 3
    single = out[out["census_name"] == "Single"].iloc[0]
    assert single["plx"] == 101.0 and single["src"] & Flag.SRC_CENSUS20 and single["src"] & Flag.SRC_ATHYG
    assert out[out["census_name"] == "Pair B"].iloc[0]["brown_dwarf"]


def test_census_numbers_keep_large_negative_values():
    import pandas as pd

    from galmap.sources.census20 import _num

    v = _num(pd.Series(["-8123.70", "-999.000", "", "12.5"]))
    assert v.iloc[0] == -8123.7
    assert v.iloc[1:3].isna().all()
    assert v.iloc[3] == 12.5



def test_census_position_match_respects_component_letters_and_hip_owners():
    a = athyg_frame([
        dict(id=1, gaia=pd.NA, dist=12.5, dist_src="H", hip=500, ra_deg=60.0, dec=20.0, gj="GJ 325 B", tyc="1-2-1"),
        dict(id=2, gaia=700, ra_deg=80.0, dec=-10.0, hip=1295, gj="GJ 1006 A"),   # carries the HIP of another census object
    ])
    g = gaia_frame([dict(source_id=700, ra=80.0, dec=-10.0, parallax=70.0)])
    s = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    c = census_frame([
        dict(census_row=0, census_name="HD 75632 AB", is_leaf=False, system_row=0, ra=60.0, dec=20.0, plx=80.0, system_size=2),
        dict(census_row=1, census_name="HD 75632 Ab", depth=1, parent_row=0, system_row=0, ra=60.0, dec=20.0, plx=80.0, system_size=2),
        dict(census_row=2, census_name="G 32-7", system_row=2, gaia=700, ra=80.0, dec=-10.0, plx=70.0),
        dict(census_row=3, census_name="G 32-6 A", system_row=3, hip=1295, ra=80.01, dec=-10.0, plx=70.0),
    ])
    out = merge.merge_census(s, c)
    ab = out[out["census_name"] == "HD 75632 Ab"].iloc[0]
    assert ab["gj"] != "GJ 325 B"  # the B row is not taken by component Ab
    g327 = out[out["census_name"] == "G 32-7"].iloc[0]
    g326 = out[out["census_name"] == "G 32-6 A"].iloc[0]
    assert pd.isna(g327["hip"]) and g326["hip"] == 1295 and g326["gj"] == "GJ 1006 A"
    assert (out["hip"] == 1295).sum() == 1


def test_census_confirmation_uses_the_full_20_pc():
    a = athyg_frame([dict(id=1, gaia=pd.NA, dist=19.6, dist_src="GJ", ra_deg=200.0, dec=-30.0, gj="GJ 3758")])
    s = merge.athyg_rows(merge.link_gaia(a, gaia_frame([dict(source_id=1)])), hyg_frame())
    out = merge.merge_census(s, census_frame([dict(census_row=0, census_name="Single", gaia=pd.NA, ra=10.0, dec=5.0)]))
    assert list(out["census_name"].fillna("")) == ["Single"]


def test_tight_census_components_share_one_distance():
    from galmap.sources.census20 import _unify_tight_systems

    df = pd.DataFrame({
        "is_leaf": [False, True, True, True],
        "ra": [10.0, 10.0, 10.0003, 30.0],
        "dec": [5.0, 5.0, 5.0, 5.0],
        "plx": [227.0, 231.12, 223.48, 50.0],
        "plx_err": [1.0, 0.51, 0.47, 0.1],
        "plx_estimated": [False, False, False, False],
    })
    parent = np.array([-1, 0, 0, -1])
    _unify_tight_systems(df, parent, np.array([True, True, True, True]))
    # inconsistent component parallaxes: the system row's own measurement is adopted
    assert list(df["plx"]) == [227.0, 227.0, 227.0, 50.0]


def test_imprecise_system_member_moves_to_system_distance():
    from galmap.systems import common_distances

    s = pd.DataFrame({
        "system_id": [0, 0, -1],
        "plx": [12.05, 14.69, 10.0],
        "plx_err": [0.02, 1.60, 0.1],
        "x": [83.0, 59.9, 1.0], "y": [0.0, 0.01, 99.0], "z": [0.0, 0.0, 0.0],
    })
    changed = common_distances(s)
    assert 1 in list(changed) and abs(s.loc[1, "plx"] - 12.05) < 0.01 and abs(s.loc[0, "plx"] - 12.05) < 0.01
    assert s.loc[2, "plx"] == 10.0
    # a member whose own measurement contradicts the system distance (> 2 sigma) keeps it
    s2 = s.assign(plx=[12.05, 16.69, 10.0], plx_err=[0.02, 1.60, 0.1])
    common_distances(s2)
    assert s2.loc[1, "plx"] == 16.69



def test_census_component_takes_row_without_usable_parallax():
    # xi UMa B: AT-HYG's Gaia-derived distance is unusable (link rejected), but the row's identifiers
    # belong to the census component
    a = athyg_frame([dict(id=1, gaia=pd.NA, dist=8.73, dist_src="G_R3", hd=98230, gj="GJ 423 B", ra_deg=169.5452, dec=31.5291)])
    s = merge.athyg_rows(merge.link_gaia(a, gaia_frame([dict(source_id=1)])), hyg_frame())
    assert np.isnan(s.loc[0, "plx"])
    c = census_frame([dict(census_row=0, census_name="xi UMa Ba", gaia=pd.NA, ra=169.5452, dec=31.5291, plx=114.49)])
    out = merge.merge_census(s, c)
    assert len(out) == 1 and out.loc[0, "hd"] == 98230 and out.loc[0, "plx"] == 114.49


def test_gaia_field_stars_are_added_once_and_only_with_precise_parallaxes():
    a = athyg_frame([dict(id=1, gaia=222)])
    s = merge.athyg_rows(merge.link_gaia(a, gaia_frame([dict(source_id=222, parallax=7.0)])), hyg_frame())
    base = dict(ra=10.0, dec=0.0, parallax=7.0, parallax_error=0.1, pmra=0.0, pmdec=0.0, ruwe=1.0, phot_g_mean_mag=15.0,
                bp_rp=2.0, parallax_zp=-0.02, astrometric_params_solved=31)
    field = pd.DataFrame([
        {**base, "source_id": 222},                              # already present (AT-HYG/Tycho)
        {**base, "source_id": 333},                              # new red dwarf at 143 pc
        {**base, "source_id": 444, "parallax_error": 0.6},      # 8.6 % error, but RUWE 1.5 makes it 12.9 %
        {**base, "source_id": 555, "parallax": 4.95},            # beyond 200 pc after the zero point? 4.97 < 5
        {**base, "source_id": 666, "parallax": 12.0},            # inside 100 pc: GCNS territory
    ])
    field.loc[2, "ruwe"] = 1.5
    field["source_id"] = field["source_id"].astype("Int64")
    out = merge.add_gaia_field(s, field)
    assert sorted(int(v) for v in out["gaia"].dropna()) == [222, 333]
    new = out[out["gaia"] == 333].iloc[0]
    assert new["src"] == Flag.SRC_GAIA and abs(new["plx"] - 7.02) < 1e-9


def test_catalogue_stars_take_their_gaia_rows_dr4_values():
    # Gaia rows with DR4's values (gaia.overlay_dr4): their epoch, the flag and DR4's radial velocity
    a = athyg_frame([dict(id=1, gaia=222), dict(id=2, gaia=333, ra_deg=20.0)])
    g = gaia_frame([dict(source_id=222, ref_epoch=2017.5, dr4_source_id=4222, radial_velocity=-12.5),
                    dict(source_id=333, ra=20.0, ref_epoch=2016.0, dr4_source_id=-1, radial_velocity=np.nan)])
    rows = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    assert rows.loc[0, "epoch"] == 2017.5 and rows.loc[0, "src"] == Flag.SRC_ATHYG | Flag.GAIA_DR4
    assert rows.loc[0, "rv"] == -12.5 and rows.loc[0, "rv_gaia"]
    assert rows.loc[1, "epoch"] == 2016.0 and rows.loc[1, "src"] == Flag.SRC_ATHYG and np.isnan(rows.loc[1, "rv"])
    # a new GCNS row takes them from the Gaia table too
    g2 = pd.concat([g, gaia_frame([dict(source_id=999, ra=30.0, parallax=40.0, ruwe=1.1, ref_epoch=2017.5,
                                        dr4_source_id=4999, radial_velocity=3.0)])], ignore_index=True)
    out = merge.merge_gcns(rows, gcns_frame([dict(source_id=999, ra=30.0, plx=40.0, ruwe=1.4)]), g2)
    new = out[out["gaia"] == 999].iloc[0]
    assert new["epoch"] == 2017.5 and new["src"] == Flag.SRC_GCNS | Flag.GAIA_DR4
    assert new["rv"] == 3.0 and new["rv_gaia"] and new["ruwe"] == 1.1


def test_census_values_replace_dr4_values():
    a = athyg_frame([dict(id=3, gaia=600, ra_deg=100.0, dec=5.0)])
    g = gaia_frame([dict(source_id=600, ra=100.0, dec=5.0, ref_epoch=2017.5, dr4_source_id=4600, radial_velocity=1.0)])
    s = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    assert s.loc[0, "src"] & Flag.GAIA_DR4
    out = merge.merge_census(s, census_frame([dict(census_row=3, census_name="Single", system_row=3, gaia=600, ra=100.0, dec=5.0, plx=101.0)]))
    single = out[out["census_name"] == "Single"].iloc[0]
    assert single["plx"] == 101.0 and single["epoch"] == 2016.0 and not single["src"] & Flag.GAIA_DR4


def test_dr4_field_takes_the_stars_inside_100_pc_the_catalogue_lacks():
    a = athyg_frame([dict(id=1, gaia=222)])
    s = merge.athyg_rows(merge.link_gaia(a, gaia_frame([dict(source_id=222, parallax=7.0)])), hyg_frame())
    base = dict(ra=10.0, dec=0.0, parallax=7.0, parallax_error=0.1, pmra=0.0, pmdec=0.0, ruwe=1.0, phot_g_mean_mag=15.0,
                bp_rp=2.0, parallax_zp=-0.02, astrometric_params_solved=31, ref_epoch=2017.5, radial_velocity=np.nan)
    field = pd.DataFrame([
        {**base, "source_id": 222, "dr4_source_id": 4222},                            # in the catalogue already
        {**base, "source_id": 666, "dr4_source_id": 4666, "parallax": 12.0},          # inside 100 pc, no GCNS star
        {**base, "source_id": -1, "dr4_source_id": 4777, "parallax": 30.0, "radial_velocity": -5.0},  # only DR4 has it
        {**base, "source_id": -1, "dr4_source_id": 4888, "parallax": 30.0, "astrometric_params_solved": 0},  # unreliable
        {**base, "source_id": 888, "dr4_source_id": -1, "ref_epoch": 2016.0},          # a DR3 star DR4 lacks
    ])
    out = merge.add_gaia_field(s, field, max_plx=np.inf)
    assert sorted(int(v) for v in out["gaia"].dropna()) == [222, 666, 888]
    dr4_only = out[out["gaia_dr4"] == 4777].iloc[0]
    assert dr4_only["src"] == Flag.SRC_GAIA | Flag.GAIA_DR4 and dr4_only["epoch"] == 2017.5
    assert dr4_only["rv"] == -5.0 and dr4_only["rv_gaia"]
    kept = out[out["gaia"] == 888].iloc[0]
    assert kept["src"] == Flag.SRC_GAIA and kept["epoch"] == 2016.0


def test_census_objects_take_gaia_dr4_values_where_more_precise():
    from galmap.sources.census20 import _take_gaia_dr4

    df = pd.DataFrame({
        "gaia": pd.array([11, 12, 13, 14, pd.NA], dtype="Int64"),
        "ra": [1.0, 2.0, 3.0, 4.0, 5.0], "dec": 0.0, "epoch": 2016.0,
        "plx": [100.0, 60.0, np.nan, 80.0, 70.0], "plx_err": [0.05, 0.5, np.nan, 0.01, 0.1],
        "pmra": 0.0, "pmdec": 0.0, "system_row": [0, 1, 2, 3, 4],
    })
    raw = pd.DataFrame({
        # 11: Gaia EDR3 with RUWE 2 (error 0.1 then); 12: a Spitzer parallax; 13: none of its own; 14: more
        # precise than DR4; the last one has no Gaia number
        "PlxPMRef": ["Gaia EDR3", "Kirkpatrick2021a", "", "Gaia EDR3", "Gaia EDR3"],
        "RUWE": ["2.0", "", "", "1.0", "1.0"], "Gaia_RV": ["", "", "-3.5", "", "7.0"],
    })
    g = pd.DataFrame({
        "source_id": np.array([11, 12, 13, 14], np.int64), "dr4_source_id": np.array([111, 112, 113, 114], np.int64),
        "ra": [1.1, 2.1, 3.1, 4.1], "dec": 0.5, "parallax": [100.2, 61.0, 45.0, 80.1], "parallax_error": [0.06, 0.3, 0.2, 0.02],
        "ruwe": 1.0, "parallax_zp": -0.02, "pmra": 9.0, "pmdec": 8.0, "ref_epoch": 2017.5,
        "radial_velocity": [12.0, np.nan, np.nan, np.nan],
    })
    _take_gaia_dr4(df, raw, g)
    assert list(df["gaia_dr4"]) == [True, True, True, False, False]
    assert abs(df.loc[0, "plx"] - 100.22) < 1e-9 and df.loc[0, "epoch"] == 2017.5 and df.loc[0, "pmra"] == 9.0
    assert df.loc[1, "plx_err"] == 0.3 and df.loc[2, "plx"] == 45.02
    assert df.loc[3, "plx"] == 80.0 and df.loc[3, "epoch"] == 2016.0
    # Gaia's radial velocities: DR4's, else the census's (DR3's)
    assert df.loc[0, "rv"] == 12.0 and df.loc[2, "rv"] == -3.5 and df.loc[4, "rv"] == 7.0 and np.isnan(df.loc[1, "rv"])


def test_census_objects_without_a_gaia_number_take_dr4_values_by_position_and_copies_follow():
    from galmap.sources.census20 import _take_gaia_dr4

    nan = np.nan
    # X AB (Hipparcos) with its components' copies of its parallax; Y (ground-based) resolved by DR4
    # into two; Z more precise than DR4; W's DR4 neighbour disagrees; V by its number, U next to V
    df = pd.DataFrame({
        "gaia": pd.array([pd.NA, pd.NA, pd.NA, pd.NA, pd.NA, pd.NA, 11, pd.NA], dtype="Int64"),
        "ra": [10.0, nan, nan, 20.0, 30.0, 40.0, 50.0, 50.0], "dec": [0.0, nan, nan, 10.0, 0.0, 0.0, 0.0, 1 / 3600],
        "epoch": [2000.0, nan, nan, 2017.5, 2017.5, 2017.5, 2017.5, 2017.5],
        "plx": [50.0, 50.0, 50.0, 66.1, 40.0, 50.0, 60.0, 60.0], "plx_err": [0.5, 0.5, 0.5, 3.8, 0.1, 0.5, 0.2, 0.5],
        "pmra": [100.0, nan, nan, 0.0, 0.0, 0.0, 0.0, 0.0], "pmdec": 0.0, "system_row": [0, 0, 0, 3, 4, 5, 6, 7],
    })
    raw = pd.DataFrame({
        "PlxPMRef": ["Hipparcos", "Hipparcos*", "Hipparcos*", "Finch2018", "Riedel2014", "Henry2006", "Gaia EDR3", "Winters2017"],
        "RUWE": "", "Gaia_RV": "",
    })
    shift = 100.0 * 17.5 / 3.6e6  # X moved to J2017.5
    g = pd.DataFrame({
        "source_id": np.array([901, -1, -1, 904, 905, 11], np.int64),
        "dr4_source_id": np.array([9901, 9902, 9903, 9904, 9905, 9911], np.int64),
        "ra": [10.0 + shift, 20.0, 20.0, 30.0, 40.0, 50.0], "dec": [0.0, 10.0 + 0.15 / 3600, 10.0 + 0.4 / 3600, 0.0, 2 / 3600, 0.0],
        "parallax": [50.3, 52.96, 52.99, 40.1, 80.0, 60.1], "parallax_error": [0.05, 0.41, 0.64, 0.2, 0.05, 0.03],
        "ruwe": 1.0, "parallax_zp": -0.02, "pmra": [100.0, 0.0, 0.0, 0.0, 0.0, 0.0], "pmdec": 0.0, "ref_epoch": 2017.5,
        "radial_velocity": nan,
    })
    _take_gaia_dr4(df, raw, g)
    assert list(df["gaia_dr4"]) == [True, True, True, True, False, False, True, False]
    assert abs(df.loc[0, "plx"] - 50.32) < 1e-9 and df.loc[0, "epoch"] == 2017.5 and abs(df.loc[0, "ra"] - (10.0 + shift)) < 1e-12
    # the components take the parallax their copy came from, not a position
    assert abs(df.loc[1, "plx"] - 50.32) < 1e-9 and df.loc[2, "plx_err"] == 0.05 and np.isnan(df.loc[1, "ra"])
    # of the two DR4 stars at Y's position the more precise one
    assert abs(df.loc[3, "plx"] - 52.98) < 1e-9 and df.loc[3, "plx_err"] == 0.41
    assert df.loc[4, "plx"] == 40.0 and df.loc[5, "plx"] == 50.0
    # V by its number; its DR4 star, U's only neighbour, is no one else's (a number of the census names it)
    assert abs(df.loc[6, "plx"] - 60.12) < 1e-9 and df.loc[7, "plx"] == 60.0


def test_census_keeps_the_dr4_stars_it_lacks():
    a = athyg_frame([dict(id=1, gaia=1, ra_deg=180.0, dec=-80.0)])
    s = merge.athyg_rows(merge.link_gaia(a, gaia_frame([dict(source_id=1, ra=180.0, dec=-80.0, parallax=1.0)])), hyg_frame())
    base = dict(source_id=-1, ra=10.0, dec=0.0, parallax=55.0, parallax_error=0.1, pmra=200.0, pmdec=0.0, ruwe=1.0, phot_g_mean_mag=12.0,
                bp_rp=2.5, parallax_zp=0.0, astrometric_params_solved=31, ref_epoch=2017.5, radial_velocity=np.nan)
    arcsec = 1 / 3600
    field = pd.DataFrame([
        {**base, "dr4_source_id": 4801},                                            # a star the census lacks
        {**base, "dr4_source_id": 4802, "ra": 20.0, "parallax": 60.0, "pmra": 0.1},  # without proper motion
        {**base, "dr4_source_id": 4807, "ra": 30.0, "parallax": 70.0},              # Duo A
        {**base, "dr4_source_id": 4803, "ra": 30.0, "dec": 0.3 * arcsec, "parallax": 70.2},  # Duo B (the census's own row)
        {**base, "source_id": 805, "dr4_source_id": 4805, "ra": 40.0, "parallax": 80.0},     # Pair A
        {**base, "dr4_source_id": 4804, "ra": 40.0, "dec": 0.5 * arcsec, "parallax": 80.1},  # its companion
        {**base, "dr4_source_id": 4806, "ra": 50.0, "parallax": 75.0, "parallax_error": 5.0},  # imprecise
    ])
    s = merge.add_gaia_field(s, field, max_plx=np.inf)
    s = s[s["gaia"].ne(1).fillna(True)].reset_index(drop=True)
    c = census_frame([
        dict(census_row=0, census_name="Duo AB", is_leaf=False, system_row=0, ra=30.0, dec=0.0, plx=70.0, pmra=200.0, epoch=2017.5, system_size=2),
        dict(census_row=1, census_name="Duo A", depth=1, parent_row=0, system_row=0, ra=30.0, dec=0.0, plx=70.0, pmra=200.0, epoch=2017.5, system_size=2),
        dict(census_row=2, census_name="Duo B", depth=1, parent_row=0, system_row=0, ra=30.0, dec=0.0, plx=70.0, pmra=200.0, epoch=2017.5, system_size=2),
        dict(census_row=3, census_name="Pair A", system_row=3, gaia=805, ra=40.0, dec=0.0, plx=80.0, pmra=200.0, epoch=2017.5),
    ])
    c["gaia_dr4"] = [True, True, True, True]
    out = merge.merge_census(s, c)
    dr4 = set(int(v) for v in out["gaia_dr4"].dropna())
    assert 4801 in dr4 and 4804 in dr4
    assert not dr4 & {4802, 4803, 4806}
    assert sorted(n for n in out["census_name"] if isinstance(n, str)) == ["Duo A", "Duo B", "Pair A"]


def test_census_objects_with_dr4_values_keep_the_flag():
    a = athyg_frame([dict(id=3, gaia=600, ra_deg=100.0, dec=5.0)])
    g = gaia_frame([dict(source_id=600, ra=100.0, dec=5.0, ref_epoch=2017.5, dr4_source_id=4600, radial_velocity=1.0)])
    s = merge.athyg_rows(merge.link_gaia(a, g), hyg_frame())
    c = census_frame([
        dict(census_row=3, census_name="Single", system_row=3, gaia=600, ra=100.0, dec=5.0, plx=101.0, epoch=2017.5),
        dict(census_row=4, census_name="New", system_row=4, ra=150.0, dec=5.0, plx=90.0, epoch=2017.5),
    ])
    c["gaia_dr4"] = [True, True]
    c["rv"] = [-2.0, 5.0]
    out = merge.merge_census(s, c)
    single = out[out["census_name"] == "Single"].iloc[0]
    assert single["src"] & Flag.GAIA_DR4 and single["src"] & Flag.SRC_CENSUS20 and single["rv"] == -2.0 and single["rv_gaia"]
    new = out[out["census_name"] == "New"].iloc[0]
    assert new["src"] == Flag.SRC_CENSUS20 | Flag.GAIA_DR4 and new["rv"] == 5.0 and new["rv_gaia"]
