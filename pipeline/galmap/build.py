"""Build the star data for the web app.

    cd pipeline && python -m galmap.build --out ../public/data

Steps: download catalogues -> merge -> positions -> physics -> systems -> names -> octree.
"""

from __future__ import annotations

import argparse
import gc
import logging
import os
import re
import time
from pathlib import Path

import numpy as np
import pandas as pd
import requests

from . import bulk, derive, merge, naming, systems, trace
from .download import CACHE_DIR, SourceError, fetch
from .flags import Desig, Flag, Rank
from .names import GREEK, designation_key, letters_conflict, split_component
from .octree import write_dataset
from .photometry import MAMAJEK_URL, Photometry, load_mamajek
from .sources import athyg, census20, exoplanets, gaia, gcns, hyg, iau, simbad, wikidata
from . import binaries, planets
from . import hosts as planet_hosts

log = logging.getLogger("galmap.build")

MAMAJEK_FILE = CACHE_DIR / "mamajek" / "EEM_dwarf_UBVIJHK_colors_Teff.txt"
MAMAJEK_INFO = {
    "key": "mamajek",
    "title": "A Modern Mean Dwarf Stellar Color and Effective Temperature Sequence",
    "citation": "Pecaut M. J. & Mamajek E. E. 2013, ApJS 208, 9; E. Mamajek, table version 2022.04.16 "
    "(used for colour-temperature and bolometric corrections).",
    "url": MAMAJEK_URL,
}
GAIA_INFO = {
    "key": "gaia",
    "title": "Gaia Data Release 3",
    "citation": "Gaia Collaboration, Vallenari A. et al. 2023, A&A 674, A1. This work has made use of data from the "
    "European Space Agency (ESA) mission Gaia (https://www.cosmos.esa.int/gaia), processed by the Gaia Data "
    "Processing and Analysis Consortium (DPAC). Parallax zero point: Lindegren et al. 2021, A&A 649, A4.",
    "url": "https://www.cosmos.esa.int/web/gaia/dr3",
    "license": "CC BY-SA 3.0 IGO",
}

#: what stops a download of Gaia DR4 data (the deadline, an archive that does not answer): that part
#: of the stars then comes from DR3 (build)
DR4_UNAVAILABLE = (SourceError, requests.RequestException)

#: (the Gaia values of the stars, where DR4 measures them more precisely; the stars beyond 200 pc with
#: parallaxes better than 1 %; the citation is the one announced for DR4)
GAIA_DR4_INFO = {
    "key": "gaia_dr4",
    "title": "Gaia Data Release 4 (astrometry and radial velocities where more precise than DR3; stars only DR4 has)",
    "citation": "Gaia Collaboration 2026, Gaia Data Release 4. This work has made use of data from the European Space "
    "Agency (ESA) mission Gaia (https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis "
    "Consortium (DPAC). Parallax bias: the tentative_parallax_bias of Gaia DR4; designations of DR3 through the "
    "archive's dr3_neighbourhood table.",
    "url": "https://www.cosmos.esa.int/web/gaia/dr4",
    "license": "CC BY-SA 3.0 IGO",
}

HIPPARCOS_INFO = {
    "key": "hipparcos",
    "title": "Hipparcos, the New Reduction of the Raw Data",
    "citation": "van Leeuwen F. 2007, A&A 474, 653 (parallaxes of bright stars whose Gaia DR3 solution is poor).",
    "url": "https://doi.org/10.1051/0004-6361:20078357",
}


def sun_row() -> pd.DataFrame:
    return pd.DataFrame(
        [
            {
                "src": 0,
                "ra": 0.0,
                "dec": 0.0,
                "epoch": 2016.0,
                "plx": np.inf,
                "plx_err": 0.0,
                "plx_src": "sun",
                "pmra": 0.0,
                "pmdec": 0.0,
                "vmag": -26.74,
                "spect": "G2V",
                "teff_cat": 5772.0,
                "is_sun": True,
                "census_name": "Sun",
            }
        ]
    )


def _designation_strings(s: pd.DataFrame, ext: dict[int, dict]):
    """(row, designation) pairs of everything a star is called in our sources: SIMBAD identifiers,
    census names, Gliese numbers, Wikidata titles and labels."""
    cols = {c: s[c].to_numpy(dtype=object) for c in ("simbad_main_id", "census_name", "common_name", "hd_name", "hr_name", "census_gj", "gj") if c in s}
    cat = s["catalog_names"].to_numpy(dtype=object) if "catalog_names" in s else None
    for c, arr in cols.items():
        for i in np.nonzero(pd.notna(arr))[0]:
            v = arr[i]
            if isinstance(v, str):
                for part in v.split("|") if c == "common_name" else [v]:
                    yield int(i), part
    if cat is not None:
        for i, v in enumerate(cat):
            if isinstance(v, (list, tuple, np.ndarray)):
                for x in v:
                    if isinstance(x, str):
                        yield i, x
    for i, e in ext.items():
        for x in e.get("simbad") or []:
            yield i, x
        for key in ("wiki_en", "label_en"):
            if isinstance(e.get(key), str):
                yield i, e[key]


def _first_word(d: str) -> str | None:
    """Cheap pre-filter key of a designation: its first word, Greek letters spelled out."""
    m = re.match(r"^(?:V?\*+\s*)?([A-Za-z]+)", d.strip())
    if not m:
        return None
    w = m.group(1).lower()
    return GREEK[w][0].lower() if w in GREEK else w


def external_names(s: pd.DataFrame, iau_names: pd.DataFrame, ext: dict[int, dict] | None = None) -> dict[int, dict]:
    """Attach the IAU (WGSN) names: ext[row]["iau"].

    By HIP number; otherwise by the WGSN designation, matched against HR / HD numbers and against
    every designation of a star (SIMBAD identifiers, census names, Gliese numbers, Wikidata titles
    and labels; normalised with names.designation_key, so 'WASP-17' finds 'WASP 17' and
    'LHS 3844' finds the census star). Each IAU name goes to one star: among several candidates
    (components or duplicate rows) the one whose component letter fits the designation, then the
    system primary."""
    ext = {} if ext is None else ext
    n = len(s)
    flags = s["flags"].to_numpy(np.int64) if "flags" in s else np.zeros(n, np.int64)

    def index(col: str) -> dict[int, list[int]]:
        out: dict[int, list[int]] = {}
        if col in s:
            for i, v in enumerate(s[col].to_numpy(dtype=object)):
                if pd.notna(v):
                    out.setdefault(int(v), []).append(i)
        return out

    by_hip, by_hr, by_hd = index("hip"), index("hr"), index("hd")
    entries = []
    for name, h, d in zip(iau_names["name"], iau_names["hip"], iau_names["designation"]):
        d = str(d).strip() if isinstance(d, str) else ""
        entries.append((name, int(h) if pd.notna(h) else None, d, designation_key(d) if d and d != "-" else None))
    wanted: set[str] = set()
    for *_, k in entries:
        if k:
            wanted.update((k, k + "a", k + "aa"))
    first_words = {_first_word(d) for _, _, d, k in entries if k}
    by_key: dict[str, list[int]] = {}
    for i, x in _designation_strings(s, ext):
        if _first_word(x) in first_words:
            k = designation_key(x)
            if k in wanted:
                lst = by_key.setdefault(k, [])
                if i not in lst:
                    lst.append(i)

    def pick(rows: list[int], d: str) -> int:
        letter = split_component(d)[1]
        row_letter = s["census_name"].to_numpy(dtype=object) if "census_name" in s else None

        def score(i: int) -> tuple:
            own = None
            if row_letter is not None and isinstance(row_letter[i], str):
                own = split_component(row_letter[i])[1]
            return (
                1 if letters_conflict(own, letter) else 0,
                1 if "iau" in ext.get(i, {}) else 0,
                0 if flags[i] & Flag.SYSTEM_PRIMARY else 1,
                i,
            )

        return min(rows, key=score)

    counts = {"HIP": 0, "HR/HD": 0, "designation": 0}
    for name, h, d, k in entries:
        rows, how = [], ""
        if h is not None and h in by_hip:
            rows, how = by_hip[h], "HIP"
        else:
            m = re.fullmatch(r"(HR|HD)\s*(\d+)", d)
            if m and int(m.group(2)) in (by_hr if m.group(1) == "HR" else by_hd):
                rows, how = (by_hr if m.group(1) == "HR" else by_hd)[int(m.group(2))], "HR/HD"
            elif k:
                for kk in (k, k + "a", k + "aa"):
                    if by_key.get(kk):
                        rows, how = by_key[kk], "designation"
                        break
        if not rows:
            continue
        i = pick(rows, d)
        if "iau" in ext.get(i, {}):
            continue
        ext.setdefault(i, {})["iau"] = name
        counts[how] += 1
    log.info(
        "IAU names attached: %d by HIP, %d by HR/HD, %d by designation (%d not found)",
        counts["HIP"], counts["HR/HD"], counts["designation"], len(entries) - sum(counts.values()),
    )
    return ext


def _write_debug_table(s: pd.DataFrame) -> None:
    """Nearby stars with their merged attributes, for inspection (pipeline/build/stars_100pc.parquet)."""
    cols = [c for c in (
        "x", "y", "z", "dist_pc", "dist_err", "plx", "plx_err", "plx_src", "ra", "dec", "epoch", "gaia", "hip", "hd",
        "tyc", "gj", "census_name", "common_name", "proper", "simbad_main_id", "simbad_otype", "spect", "teff", "absmag",
        "logl", "flags", "system_id", "name_rank", "name_en", "name_de", "desig_cat", "desig_str",
    ) if c in s]
    d = s.loc[s["dist_pc"] < 100, cols].copy()
    for c in d.columns:
        if d[c].dtype == object:
            d[c] = d[c].astype(str)
    out = Path(__file__).resolve().parents[1] / "build"
    out.mkdir(exist_ok=True)
    d.to_parquet(out / "stars_100pc.parquet", index=False)


def build(
    out: Path,
    refresh: bool = False,
    capacity: int = 4096,
    limit: int | None = None,
    use_simbad: bool = True,
    field: bool = True,
    field_bulk: bool = False,
    precise: bool = True,
    bulk_files: Path | None = None,
    bulk_selection: bulk.Selection | None = None,
    work_dir: Path | None = None,
    max_bucket: int | None = None,
    gaia_release: str | None = None,
) -> dict:
    """The whole dataset. The core catalogue is merged in memory; bulk Gaia stars (the stars beyond
    200 pc with parallaxes better than 1 % with `precise`, the 100-200 pc field with `field_bulk`,
    ESA bulk files with `bulk_files`) are derived chunk by chunk and streamed into the out-of-core
    octree writer (docs/SCALING.md). `gaia_release` ("dr3", "dr4"; default: the environment
    variable GALMAP_GAIA_RELEASE, else DR4) is the Gaia release of the stars beyond 200 pc
    (docs/GAIA_DR4.md); everything else stays Gaia DR3."""
    t0 = time.time()
    rel = gaia.release(gaia_release)

    def incomplete(part: str, err: Exception) -> gaia.Release:
        # a first download that did not end by the deadline goes on in the next run (and one the
        # archive did not answer, after all its retries); until then that part of the stars comes
        # from DR3, so that the site can still be built
        text = f"{rel.label} is not downloaded completely yet ({err}): {part} come from Gaia DR3 this time"
        log.warning(text)
        if os.environ.get("GITHUB_ACTIONS") == "true":
            # (an annotation on the run's summary page)
            print(f"::warning title=Gaia DR4 not complete::{text.replace('%', '%25')}", flush=True)
        return gaia.DR3

    # the release of the stars beyond 200 pc, of the catalogue stars' Gaia values, of the Gaia stars within 200 pc
    rel_far = rel_core = rel_near = rel
    if precise and rel is not gaia.DR3:
        try:
            gaia.load_precise(refresh, rel)
        except DR4_UNAVAILABLE as err:
            rel_far = incomplete("the stars beyond 200 pc", err)
    phot = Photometry(load_mamajek(fetch(MAMAJEK_URL, MAMAJEK_FILE, refresh=refresh)))

    a = athyg.load(refresh)
    if limit:
        a = a.sample(n=min(limit, len(a)), random_state=1).sort_index()
    # (AT-HYG's Gaia numbers and the census's: the census takes DR4's values where more precise)
    ids = np.union1d(a["gaia"].dropna().astype("int64").to_numpy(), census20.gaia_ids(refresh))
    try:
        g = gaia.load(refresh, extra_ids=ids, rel=rel_core)
    except DR4_UNAVAILABLE as err:
        rel_core = incomplete("the Gaia values of the catalogue stars", err)
        g = gaia.load(refresh, extra_ids=ids, rel=rel_core)
    a = merge.link_gaia(a, g)
    s = merge.athyg_rows(a, hyg.load(refresh), gaia.load_hipparcos(refresh))
    s = s[~s["is_sun"].astype(bool)]
    s = merge.merge_gcns(s, gcns.load(refresh), g)
    # (the census's stars and those around it: the census takes DR4's values where more precise)
    g_census = g[g["source_id"].isin(census20.gaia_ids(refresh)).to_numpy() | (g["parallax"].to_numpy(float) > census20.NEAR_PLX)].copy()
    del a, g  # the full AT-HYG and Gaia tables are no longer needed (memory)
    gc.collect()
    # bulk sources: (name, chunk iterator factory, selection)
    sources_bulk: list[tuple[str, object, bulk.Selection]] = []
    if field and field_bulk:
        rel_near = gaia.DR3  # (the field through the bulk path is DR3's)
        sources_bulk.append(("gaia_field", lambda: bulk.field_source(refresh), bulk.FIELD))
    elif field:
        try:
            near = gaia.load_field(refresh, rel_near)
        except DR4_UNAVAILABLE as err:
            rel_near = incomplete("the Gaia stars within 200 pc", err)
            near = gaia.load_field(refresh, rel_near)
        # (with DR4 also the stars inside 100 pc that the GCNS lacks: no upper parallax limit)
        s = merge.add_gaia_field(s, near, **({"max_plx": np.inf} if rel_near is not gaia.DR3 else {}))
        trace.rows(s, "after the Gaia field")
        if "dr4_source_id" in near:
            g_census = pd.concat([g_census, near[near["parallax"].to_numpy(float) > census20.NEAR_PLX]], ignore_index=True)
        del near
        gc.collect()
    if precise:
        # beyond the field (or, without it, the GCNS)
        sel_p = bulk.Selection(**{**bulk.PRECISE.kwargs(), "max_plx": bulk.PRECISE.max_plx if field else 10.0})
        sources_bulk.append(("gaia_precise", lambda: bulk.precise_source(refresh, release=rel_far), sel_p))
    if bulk_files:
        sel = bulk_selection or bulk.Selection(min_plx=1.0, max_plx=bulk.FIELD.min_plx if field else 10.0)
        sources_bulk.append(("gaia_files", lambda: bulk.files_source(bulk_files), sel))
    # Gaia rows next to catalogue rows without Gaia astrometry join the core, so that the dedupe
    # below treats them as when they are all in the core
    for _name, src, sel in sources_bulk:
        promoted = bulk.prepass(src(), sel, s)
        if len(promoted):
            s = merge.add_gaia_field(s, promoted, **sel.kwargs())
    s = merge.dedupe_against_gaia(s)
    trace.rows(s, "after the dedupe")
    s = merge.merge_census(s, census20.load(refresh, gaia=g_census))
    trace.rows(s, "after the census")
    s = pd.concat([s, sun_row()], ignore_index=True)
    s["is_sun"] = s["is_sun"].fillna(False).astype(bool)
    s["src"] = s["src"].fillna(0).astype(np.int64)
    # the hosts of known planets that no catalogue above has (Kepler, TESS, microlensing, ...)
    try:
        s = planet_hosts.add_hosts(s, planets.load(refresh))
    except Exception as err:  # the map works without them (their planets then have no star)
        log.warning("NASA Exoplanet Archive unavailable, no planet hosts added: %s", err)
    for c in ("brown_dwarf", "white_dwarf"):
        s[c] = s[c].fillna(False).astype(bool)
    s = derive.positions(s)
    trace.rows(s, "after positions")

    # SIMBAD: identifiers, object types and spectral types for everything within ~100 pc
    sb_idents: dict[int, list[str]] = {}
    lookups = bulk.Lookups()
    try:
        if not use_simbad:
            raise RuntimeError("disabled with --no-simbad")
        basic, ident = simbad.load(refresh)
        # the stars within 100 pc that SIMBAD's parallax selection misses, by their Gaia numbers
        try:
            more_b, more_i = simbad.load_by_gaia(simbad.missed(s, ident), refresh)
            basic = pd.concat([basic, more_b], ignore_index=True).drop_duplicates("oid").reset_index(drop=True)
            ident = pd.concat([ident, more_i], ignore_index=True).drop_duplicates().reset_index(drop=True)
            log.info("SIMBAD: %d more objects by the Gaia numbers of stars within 100 pc", len(more_b))
        except Exception as err:  # the names of the stars SIMBAD's selection has stay
            log.warning("SIMBAD by Gaia number unavailable: %s", err)
        sb_idents, sb_info = simbad.attach(s, basic, ident)
        if sources_bulk:
            lookups.simbad = simbad.SimbadByGaia(basic, ident, taken=set(int(v) for v in sb_info["simbad_oid"].dropna()))
        s = pd.concat([s, sb_info], axis=1)
        trace.rows(s, "after SIMBAD")
        # double stars beyond 100 pc: their WDS numbers by HIP and Gaia number
        try:
            more = simbad.wds_of(s, simbad.load_wds(refresh))
            missing = s["wds"].isna().to_numpy() & pd.notna(more)
            s.loc[missing, "wds"] = more[missing]
            log.info("SIMBAD: WDS numbers of %d more stars (beyond 100 pc)", int(missing.sum()))
        except Exception as err:  # the systems within 100 pc are found without them
            log.warning("SIMBAD WDS numbers unavailable: %s", err)
        no_spt = s["spect"].isna() & s["simbad_sp_type"].notna()
        s.loc[no_spt, "spect"] = s.loc[no_spt, "simbad_sp_type"]
        otype = s["simbad_otype"].astype(object)
        s["brown_dwarf"] = s["brown_dwarf"] | otype.isin(["BD*"]).to_numpy()
        s["white_dwarf"] = s["white_dwarf"] | otype.isin(["WD*"]).to_numpy()
        log.info("SIMBAD: spectral types added to %d stars", int(no_spt.sum()))
    except Exception as err:  # names are a bonus; the map works without SIMBAD
        log.warning("SIMBAD unavailable, continuing without it: %s", err)
        s["simbad_main_id"] = None

    s = derive.physics(s, phot)
    s = systems.assign_systems(s)
    derive.place(s, systems.common_distances(s))
    # members of a system move together (their own velocities differ by their orbits)
    systems.common_velocities(s)
    if "rv_known" in s:
        s["flags"] = s["flags"].to_numpy(np.int64) | np.where(s["rv_known"].fillna(False).to_numpy(bool), Flag.RV_KNOWN, 0)
    # components at one position: separated by their orbits where ORB6 has them
    try:
        binaries.separate(s, binaries.load(refresh))
    except Exception as err:  # the map works without it (the pairs stay together)
        log.warning("ORB6 unavailable, close pairs stay at one position: %s", err)
    ext: dict[int, dict] = {}
    for i, lst in sb_idents.items():
        ext.setdefault(i, {})["simbad"] = lst
    # Wikipedia article titles (via Wikidata) decide which of several names is the common one
    try:
        for i, v in wikidata.attach(s, wikidata.load(refresh), sb_idents).items():
            ext.setdefault(i, {}).update({k: x for k, x in v.items() if x})
    except Exception as err:
        log.warning("Wikidata unavailable, continuing without it: %s", err)
    # IAU names last: their designations are also matched against the SIMBAD and Wikidata names
    ext = external_names(s, iau.load(refresh), ext)
    s = naming.assign_names(s, ext)
    trace.rows(s, "after naming")
    planet_hosts.name_hosts(s)
    sun = s["is_sun"].to_numpy()
    s.loc[sun, ["name_rank", "name_en", "name_de", "desig_cat", "desig_str"]] = [Rank.IAU, "Sun", "Sonne", Desig.STRING, "Sun"]
    s.loc[sun, ["x", "y", "z", "dist_err"]] = 0.0
    try:
        hosts = exoplanets.load(refresh)
        matched: list = []
        host_names: list = []
        s["planets"] = exoplanets.attach(s, hosts, matched, host_names)
        s["planet_host"] = host_names[0]
        if sources_bulk:
            lookups.planets = exoplanets.by_gaia(hosts, matched[0])
    except Exception as err:  # a bonus layer; the map works without it
        log.warning("NASA Exoplanet Archive unavailable, continuing without planets: %s", err)
        s["planets"] = 0
    sys_table = systems.system_table(s)
    _write_debug_table(s)

    def counts(t: pd.DataFrame) -> dict:
        return {
            "stars": int(len(t)),
            "named": int((t["name_rank"] <= Rank.NAMED_MAX).sum()),
            "brownDwarfs": int(((t["flags"] & Flag.BROWN_DWARF) != 0).sum()),
            "whiteDwarfs": int(((t["flags"] & Flag.WHITE_DWARF) != 0).sum()),
            "within20pc": int((t["dist_pc"] < 20).sum()),
            "within100pc": int((t["dist_pc"] < 100).sum()),
            "within200pc": int((t["dist_pc"] < 200).sum()),
            "planetHosts": int((t["planets"] > 0).sum()),
            "planets": int(t["planets"].sum()),
        }

    stats = counts(s)
    stats["systems"] = int(len(sys_table))
    sources = []
    for info, flag in (
        (census20.SOURCE_INFO, Flag.SRC_CENSUS20),
        (gcns.SOURCE_INFO, Flag.SRC_GCNS),
        (athyg.SOURCE_INFO, Flag.SRC_ATHYG),
        (hyg.SOURCE_INFO, None),
        (GAIA_INFO, None),
        *([(GAIA_DR4_INFO, None)] if gaia.DR4 in (rel_far if precise else None, rel_core, rel_near if field else None) else []),
        (HIPPARCOS_INFO, None),
        (iau.SOURCE_INFO, None),
        (simbad.SOURCE_INFO, None),
        (wikidata.SOURCE_INFO, None),
        (exoplanets.SOURCE_INFO, None),
        (binaries.SOURCE_INFO, None),
        (MAMAJEK_INFO, None),
    ):
        entry = dict(info)
        if flag is not None:
            entry["used"] = int(((s["flags"] & flag) != 0).sum())
        sources.append(entry)
    params = {
        "maxDistancePc": derive.MAX_DIST_PC,
        "maxRelativeDistanceError": derive.MAX_REL_ERR,
        "censusLimitPc": merge.CENSUS_LIMIT_PC,
        "wideBinaryMaxSepAu": systems.MAX_SEP_AU,
        "gaiaFieldMinParallaxMas": merge.FIELD_MIN_PLX,
        "gaiaFieldMaxRelativeError": merge.FIELD_MAX_REL_ERR,
        "gaiaReleaseBeyond200pc": rel_far.label if precise else None,
        "gaiaReleaseWithin200pc": rel_near.label if field else None,
        "gaiaReleaseCatalogueStars": rel_core.label,
    }
    bulk_iter = None
    if sources_bulk:
        skip = bulk.SortedIds(s["gaia"].dropna().astype("int64").to_numpy())
        bulk_stats = bulk.BulkStats()

        def add_counts(rows: pd.DataFrame) -> None:
            for k, v in counts(rows).items():
                stats[k] += v

        def stream():
            for name, src, sel in sources_bulk:
                log.info("bulk source %s: %s", name, sel.describe())
                yield from bulk.chunks(src(), sel, phot, skip, lookups, bulk_stats, on_chunk=add_counts)

        bulk_iter = stream()
        params["bulk"] = [{"source": name, **sel.describe()} for name, _src, sel in sources_bulk]
    manifest = write_dataset(
        s, sys_table, out, sources=sources, params=params, stats=stats, capacity=capacity,
        bulk=bulk_iter, work_dir=work_dir, max_bucket=max_bucket,
    )
    log.info("done in %.0f s: %s", time.time() - t0, stats)
    return manifest


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[2] / "public" / "data")
    ap.add_argument("--refresh", action="store_true", help="download all catalogues again")
    ap.add_argument("--capacity", type=int, default=4096, help="stars per octree node")
    ap.add_argument("--limit", type=int, default=None, help="use only a random sample of AT-HYG (for testing)")
    ap.add_argument("--no-simbad", action="store_true", help="skip the SIMBAD name lookup")
    ap.add_argument("--no-field", action="store_true", help="skip the Gaia field stars between 100 and 200 pc")
    ap.add_argument("--field-bulk", action="store_true", help="the field stars through the bulk path (chunk by chunk, see docs/SCALING.md)")
    ap.add_argument("--no-precise", action="store_true", help="skip the Gaia stars beyond 200 pc with parallaxes better than 1 %%")
    ap.add_argument("--gaia-release", choices=sorted(gaia.RELEASES), default=None,
                    help="Gaia release of the stars beyond 200 pc (default: $GALMAP_GAIA_RELEASE, else dr4; see docs/GAIA_DR4.md)")
    ap.add_argument("--bulk-files", type=Path, default=None, help="directory of ESA GaiaSource_*.csv.gz files to add as bulk stars")
    ap.add_argument("--bulk-min-plx", type=float, default=1.0, help="bulk files: smallest parallax in mas (default 1, i.e. 1 kpc)")
    ap.add_argument("--bulk-max-rel-err", type=float, default=0.1, help="bulk files: largest relative parallax error (default 0.1)")
    ap.add_argument("--bulk-max-ruwe", type=float, default=None, help="bulk files: largest RUWE (default none)")
    ap.add_argument("--work-dir", type=Path, default=None, help="directory for the octree writer's temporary files (default: system temp)")
    ap.add_argument("--max-bucket", type=int, default=None, help="stars per bucket of the out-of-core octree writer")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    selection = None
    if args.bulk_files:
        selection = bulk.Selection(
            min_plx=args.bulk_min_plx, max_plx=bulk.FIELD.min_plx if not args.no_field else 10.0,
            max_rel_err=args.bulk_max_rel_err, max_ruwe=args.bulk_max_ruwe,
        )
    build(
        args.out, refresh=args.refresh, capacity=args.capacity, limit=args.limit,
        use_simbad=not args.no_simbad, field=not args.no_field, field_bulk=args.field_bulk, precise=not args.no_precise,
        bulk_files=args.bulk_files, bulk_selection=selection, work_dir=args.work_dir, max_bucket=args.max_bucket,
        gaia_release=args.gaia_release,
    )


if __name__ == "__main__":
    main()
