"""Gaia DR3 astrometry and photometry, and the Hipparcos new reduction, from the Gaia archive.

AT-HYG has Gaia DR3 ids and distances but no parallax errors, Gaia positions or BP-RP colours.
We fetch them
  * for the official Tycho-2 / Hipparcos cross-matches, in source_id range chunks small enough
    for synchronous TAP queries,
  * for all other Gaia ids that AT-HYG assigns (lists of ids per query),
  * for all stars of the Gaia Catalogue of Nearby Stars (joined on the server with the copy of
    GCNS in the archive), so that every Gaia parallax gets the same zero-point correction,
and the Hipparcos new reduction (van Leeuwen 2007) as the fallback for bright stars whose Gaia
solution is poor.

Gaia DR4 (docs/GAIA_DR4.md) gives the stars beyond 200 pc with parallaxes better than 1 % (unless
GALMAP_GAIA_RELEASE=dr3 or `build --gaia-release dr3`): its rows are normalised to the columns of
DR3 (normalise_dr4) and keep their DR3 number wherever the archive's dr3_neighbourhood table names
a probable match, so that a star keeps its designation.
"""

from __future__ import annotations

import logging
import os
import shutil
import time
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy as np
import pandas as pd
import requests

from ..download import CACHE_DIR, SourceError, exact_int64, tap_sync

log = logging.getLogger(__name__)

GAIA_TAP = "https://gea.esac.esa.int/tap-server/tap"
MAXREC = 1_000_000
CHUNK_ROWS = 25_000
#: a piece that comes back short anyway is asked for again in halves, down to pieces of this size
MIN_SPLIT_ROWS = 1_000
MAX_SOURCE_ID = 6_917_528_997_577_384_320  # 2^35 * 12 * 4^12 (largest HEALPix level-12 index + 1)
COLUMNS = (
    "g.source_id, g.ra, g.dec, g.parallax, g.parallax_error, g.pmra, g.pmdec, g.ruwe, "
    "g.phot_g_mean_mag, g.bp_rp, g.nu_eff_used_in_astrometry, g.pseudocolour, g.ecl_lat, "
    "g.astrometric_params_solved"
)

TABLES = {
    "tycho2": "gaiadr3.tycho2tdsc_merge_best_neighbour",
    "hipparcos2": "gaiadr3.hipparcos2_best_neighbour",
    "gcns": "external.gaiaedr3_gcns_main_1",
    "gcns_table": "external.gaiaedr3_gcns_main_1",
}
# All Gaia DR3 stars in the shell beyond the GCNS (100 pc) out to about 200 pc (652 ly) whose
# parallax is measured to better than about 11 % (the final cut, after the zero point and the
# RUWE inflation of the error, is made in merge.add_gaia_field).
FIELD_MIN_PLX = 4.9
FIELD_MAX_PLX = 10.2
FIELD_WHERE = (
    f"g.parallax > {FIELD_MIN_PLX} AND g.parallax < {FIELD_MAX_PLX} AND g.parallax_over_error > 9 "
    "AND g.visibility_periods_used >= 10"
)
# All Gaia DR3 stars beyond the field (200 pc) whose parallax is measured to better than about 1 %
# (the final cut, after the zero point and the RUWE inflation of the error, is made by the bulk
# selection bulk.PRECISE): some 4.6 million, mostly within 1 to 2 kpc.
PRECISE_MAX_PLX = 5.1
PRECISE_WHERE = f"g.parallax < {PRECISE_MAX_PLX} AND g.parallax_over_error > 90 AND g.visibility_periods_used >= 10"
COUNTS = {
    "field200": "SELECT COUNT(*) AS n FROM gaiadr3.gaia_source AS g "
    f"WHERE g.source_id >= {{lo}} AND g.source_id < {{hi}} AND {FIELD_WHERE}",
    "precise": "SELECT COUNT(*) AS n FROM gaiadr3.gaia_source AS g "
    f"WHERE g.source_id >= {{lo}} AND g.source_id < {{hi}} AND {PRECISE_WHERE}",
}
QUERIES = {
    "field200": (
        "SELECT {cols} FROM gaiadr3.gaia_source AS g "
        f"WHERE g.source_id >= {{lo}} AND g.source_id < {{hi}} AND {FIELD_WHERE}"
    ),
    "precise": (
        "SELECT {cols} FROM gaiadr3.gaia_source AS g "
        f"WHERE g.source_id >= {{lo}} AND g.source_id < {{hi}} AND {PRECISE_WHERE}"
    ),
    "gcns": (
        "SELECT {cols} FROM external.gaiaedr3_gcns_main_1 AS x "
        "JOIN gaiadr3.gaia_source AS g ON g.source_id = x.source_id "
        "WHERE x.source_id >= {lo} AND x.source_id < {hi}"
    ),
    # the GCNS table itself (sources.gcns, when the CDS does not answer), in the CDS file's column names
    "gcns_table": (
        "SELECT x.source_id, x.ra, x.dec, x.parallax AS plx, x.parallax_error AS plx_err, x.pmra, x.pmdec, "
        "x.phot_g_mean_mag AS gmag, x.phot_bp_mean_mag AS bpmag, x.phot_rp_mean_mag AS rpmag, x.ruwe, "
        "x.gcns_prob, x.wd_prob, x.dist_50 AS dist50, x.dist_16 AS dist16, x.dist_84 AS dist84, "
        "x.name_2mass, x.j_m_2mass AS jmag FROM external.gaiaedr3_gcns_main_1 AS x "
        "WHERE x.source_id >= {lo} AND x.source_id < {hi}"
    ),
    "tycho2": (
        "SELECT x.original_ext_source_id AS tyc, {cols} FROM gaiadr3.tycho2tdsc_merge_best_neighbour AS x "
        "JOIN gaiadr3.gaia_source AS g ON g.source_id = x.source_id "
        "WHERE x.source_id >= {lo} AND x.source_id < {hi}"
    ),
    "hipparcos2": (
        "SELECT x.original_ext_source_id AS hip, {cols} FROM gaiadr3.hipparcos2_best_neighbour AS x "
        "JOIN gaiadr3.gaia_source AS g ON g.source_id = x.source_id "
        "WHERE x.source_id >= {lo} AND x.source_id < {hi}"
    ),
}




@dataclass(frozen=True)
class Release:
    """A Gaia data release as the pipeline reads it."""

    key: str  # "dr3": the cache files' prefix (gaia_dr3_precise.parquet)
    schema: str  # the archive's schema ("gaiadr3")
    label: str  # the designation prefix ("Gaia DR3")
    epoch: float  # the reference epoch of the positions (Julian years, TCB)
    #: the parallax zero point: "lindegren" (Lindegren et al. 2021, computed here) or the name of a column
    zero_point: str
    #: the table of probable matches with DR3 (None: DR3 itself)
    dr3_neighbourhood: str | None = None


DR3 = Release("dr3", "gaiadr3", "Gaia DR3", 2016.0, "lindegren")
#: Gaia DR4 as its draft data model (2026-06-26) describes it: positions at J2017.5, the parallax
#: bias to subtract in each row, no astrometric_params_solved, its own source_ids
DR4 = Release("dr4", "gaiadr4", "Gaia DR4", 2017.5, "tentative_parallax_bias", "gaiadr4.dr3_neighbourhood")
RELEASES = {r.key: r for r in (DR3, DR4)}
#: the release of the stars beyond 200 pc unless a build says otherwise
RELEASE_ENV = "GALMAP_GAIA_RELEASE"


def release(key: str | None = None) -> Release:
    """The release named by `key`, else by the environment variable GALMAP_GAIA_RELEASE, else DR4."""
    key = (key or os.environ.get(RELEASE_ENV) or DR4.key).strip().lower()
    if key not in RELEASES:
        raise ValueError(f"unknown Gaia release {key!r} (one of {', '.join(RELEASES)})")
    return RELEASES[key]


#: the columns of a DR4 row of the precise query: those of DR3 without astrometric_params_solved,
#: the epoch, the parallax bias, the astrometry flags, and each probable DR3 counterpart
DR4_COLUMNS = (
    "g.source_id, g.ra, g.dec, g.parallax, g.parallax_error, g.pmra, g.pmdec, g.ruwe, "
    "g.phot_g_mean_mag, g.bp_rp, g.nu_eff_used_in_astrometry, g.pseudocolour, g.ecl_lat, "
    "g.ref_epoch, g.tentative_parallax_bias, g.unreliable_astrometry, g.astrometry_origin, "
    "n.dr3_source_id, n.angular_distance, n.magnitude_difference, n.probable_match"
)
#: DR4's gaia_source gives the solutions of its other pipelines (the source environment, crowded
#: fields, the non-single-star models) no visibility periods (0), although they have plenty (13 or
#: more in every source sampled in December 2026): the condition holds for the standard solutions
#: only, else all those stars would be missing
PRECISE_WHERE_DR4 = (
    f"g.parallax < {PRECISE_MAX_PLX} AND g.parallax_over_error > 90 "
    "AND (g.visibility_periods_used >= 10 OR g.astrometry_origin <> 'all_source_astrometry')"
)
#: binaries with an acceleration solution: gaia_source has no parallax for them, their astrometry
#: is in this table (the orbit solutions' is in gaia_source too)
NSS_ACCELERATION = "nss_acceleration_astro"
ACC_WHERE = (
    f"g.astrometry_origin = '{NSS_ACCELERATION}' AND t.parallax < {PRECISE_MAX_PLX} "
    "AND t.parallax / t.parallax_error > 90"
)
#: the columns of the acceleration query: its astrometry from the binary table, the rest as DR4_COLUMNS
DR4_ACC_COLUMNS = (
    "t.source_id, t.ra, t.dec, t.parallax, t.parallax_error, t.pmra, t.pmdec, "
    "g.phot_g_mean_mag, g.bp_rp, g.nu_eff_used_in_astrometry, g.pseudocolour, g.ecl_lat, "
    "g.ref_epoch, g.tentative_parallax_bias, g.unreliable_astrometry, g.astrometry_origin, "
    "n.dr3_source_id, n.angular_distance, n.magnitude_difference, n.probable_match"
)
DR4_COUNTS = {
    "precise": f"SELECT COUNT(*) AS n FROM {DR4.schema}.gaia_source AS g "
    f"WHERE g.source_id >= {{lo}} AND g.source_id < {{hi}} AND {PRECISE_WHERE_DR4}",
    "precise_acc": f"SELECT COUNT(*) AS n FROM {DR4.schema}.{NSS_ACCELERATION} AS t "
    f"JOIN {DR4.schema}.gaia_source AS g ON g.source_id = t.source_id "
    f"WHERE t.source_id >= {{lo}} AND t.source_id < {{hi}} AND {ACC_WHERE}",
}
#: (a source with several DR3 neighbours comes once per neighbour: such queries are checked by
#: the number of distinct source_ids, see _fetch_range)
DR4_QUERIES = {
    "precise": (
        f"SELECT {{cols}} FROM {DR4.schema}.gaia_source AS g "
        f"LEFT OUTER JOIN {DR4.dr3_neighbourhood} AS n ON n.source_id = g.source_id "
        f"WHERE g.source_id >= {{lo}} AND g.source_id < {{hi}} AND {PRECISE_WHERE_DR4}"
    ),
    "precise_acc": (
        f"SELECT {{cols}} FROM {DR4.schema}.{NSS_ACCELERATION} AS t "
        f"JOIN {DR4.schema}.gaia_source AS g ON g.source_id = t.source_id "
        f"LEFT OUTER JOIN {DR4.dr3_neighbourhood} AS n ON n.source_id = t.source_id "
        f"WHERE t.source_id >= {{lo}} AND t.source_id < {{hi}} AND {ACC_WHERE}"
    ),
}
#: Gaia DR4 within about 200 pc (docs/GAIA_DR4.md): every source above the field's smallest
#: parallax measured to better than about 11 % (FIELD_WHERE's download margin, without its upper
#: limit, so that the GCNS's 100 pc are in it too): standard solutions that DR4 does not mark
#: unreliable, with at least 10 visibility periods, and the binaries' orbit solutions (which have
#: neither flag nor periods). Not the solutions of the source environment and of crowded fields,
#: which carry no reliability flag and are mostly spurious this close (in one piece towards the
#: Galactic Centre 7,400 faint ones against 4,800 reliable standard solutions, December 2026); a
#: DR3 star whose counterpart is one of them keeps its DR3 values (add_dr3_coverage).
NEAR_WHERE_DR4 = (
    f"g.parallax > {FIELD_MIN_PLX} AND g.parallax_over_error > 9 AND ("
    "(g.astrometry_origin = 'all_source_astrometry' AND g.unreliable_astrometry = 'false' "
    "AND g.visibility_periods_used >= 10) "
    "OR g.astrometry_origin = 'nss_two_body_orbit' OR g.astrometry_origin = 'nss_multiple_orbits')"
)
#: the binaries with an acceleration solution within about 200 pc (as ACC_WHERE)
NEAR_ACC_WHERE = (
    f"g.astrometry_origin = '{NSS_ACCELERATION}' AND t.parallax > {FIELD_MIN_PLX} "
    "AND t.parallax / t.parallax_error > 9"
)
#: DR4's radial velocity (km/s), in the rows within 200 pc and of the catalogue stars
RV_COLUMNS = "g.radial_velocity, g.radial_velocity_error"
DR4_COUNTS["near"] = (
    f"SELECT COUNT(*) AS n FROM {DR4.schema}.gaia_source AS g "
    f"WHERE g.source_id >= {{lo}} AND g.source_id < {{hi}} AND {NEAR_WHERE_DR4}"
)
DR4_COUNTS["near_acc"] = (
    f"SELECT COUNT(*) AS n FROM {DR4.schema}.{NSS_ACCELERATION} AS t "
    f"JOIN {DR4.schema}.gaia_source AS g ON g.source_id = t.source_id "
    f"WHERE t.source_id >= {{lo}} AND t.source_id < {{hi}} AND {NEAR_ACC_WHERE}"
)
DR4_QUERIES["near"] = (
    f"SELECT {{cols}} FROM {DR4.schema}.gaia_source AS g "
    f"LEFT OUTER JOIN {DR4.dr3_neighbourhood} AS n ON n.source_id = g.source_id "
    f"WHERE g.source_id >= {{lo}} AND g.source_id < {{hi}} AND {NEAR_WHERE_DR4}"
)
DR4_QUERIES["near_acc"] = (
    f"SELECT {{cols}} FROM {DR4.schema}.{NSS_ACCELERATION} AS t "
    f"JOIN {DR4.schema}.gaia_source AS g ON g.source_id = t.source_id "
    f"LEFT OUTER JOIN {DR4.dr3_neighbourhood} AS n ON n.source_id = t.source_id "
    f"WHERE t.source_id >= {{lo}} AND t.source_id < {{hi}} AND {NEAR_ACC_WHERE}"
)
DR4_COLS = {
    "precise": DR4_COLUMNS,
    "precise_acc": DR4_ACC_COLUMNS,
    "near": f"{DR4_COLUMNS}, {RV_COLUMNS}",
    "near_acc": f"{DR4_ACC_COLUMNS}, {RV_COLUMNS}",
}
#: what the readiness check (`python -m galmap.sources.gaia check dr4`) looks for in the archive
DR4_REQUIRED = {
    f"{DR4.schema}.gaia_source": [c.split(".", 1)[1] for c in f"{DR4_COLUMNS}, {RV_COLUMNS}".split(", ") if c.startswith("g.")]
    + ["visibility_periods_used", "parallax_over_error"],
    DR4.dr3_neighbourhood: [c.split(".", 1)[1] for c in DR4_COLUMNS.split(", ") if c.startswith("n.")] + ["source_id"],
    f"{DR4.schema}.{NSS_ACCELERATION}": [c.split(".", 1)[1] for c in DR4_ACC_COLUMNS.split(", ") if c.startswith("t.")],
}


IDS_PER_QUERY = 2000
NUMERIC = (
    "ra", "dec", "parallax", "parallax_error", "pmra", "pmdec", "ruwe", "phot_g_mean_mag", "bp_rp",
    "nu_eff_used_in_astrometry", "pseudocolour", "ecl_lat", "astrometric_params_solved",
)
DR4_NUMERIC = ("ref_epoch", "tentative_parallax_bias", "angular_distance", "magnitude_difference",
               "radial_velocity", "radial_velocity_error")
HIP_COLUMNS = "hip, ra, dec, plx, e_plx, pm_ra, pm_de, hp_mag, b_v"


#: the status a range query raises at once: the archive's time limit (the piece is halved instead)
NO_RETRY = (408,)


def _timed_out(err: Exception) -> bool:
    """The archive stopped the query at its time limit (60 s for anonymous queries, also asynchronous
    ones, in December 2026): it answers 408."""
    return getattr(getattr(err, "response", None), "status_code", None) == 408


def _count(name: str, lo: int, hi: int, rel: Release = DR3) -> int:
    if rel is not DR3:
        q = DR4_COUNTS[name].format(lo=lo, hi=hi)
    elif name in COUNTS:
        q = COUNTS[name].format(lo=lo, hi=hi)
    else:
        q = f"SELECT COUNT(*) AS n FROM {TABLES[name]} AS x WHERE x.source_id >= {lo} AND x.source_id < {hi}"
    return int(tap_sync(GAIA_TAP, q, timeout=300, no_retry=NO_RETRY)["n"].iloc[0])


def _fetch_range(name: str, lo: int, hi: int, rel: Release = DR3) -> pd.DataFrame:
    """Fetch one source_id range, splitting it until each piece is small enough to arrive complete.

    The anonymous Gaia TAP service silently truncates large synchronous results, so every
    piece is checked against a COUNT(*) of the same range (for DR4, whose rows come once per DR3
    neighbour, by the number of distinct sources; the pieces are kept smaller for the extra rows).
    A piece that comes back short anyway is asked for again in halves (on 2026-12-04 the archive
    cut off pieces of 19,000 rows at 16,385, which the same query got in full a few hours later);
    a piece of at most MIN_SPLIT_ROWS that is still short stops the build. A query the archive
    stops at its time limit (408) is asked for again in halves, as many times as it takes.
    """
    try:
        n = _count(name, lo, hi, rel)
    except requests.HTTPError as err:
        if not _timed_out(err) or hi - lo <= 1:
            raise
        log.info("Gaia %s %s range [%d, %d): the count took too long, asking in halves", rel.label, name, lo, hi)
        return _halves(name, lo, hi, rel)
    if n == 0:
        return pd.DataFrame()
    limit = CHUNK_ROWS if rel is DR3 else CHUNK_ROWS // 2
    if n > limit and hi - lo > 1:
        return _halves(name, lo, hi, rel)
    if rel is DR3:
        q = QUERIES[name].format(cols=COLUMNS, lo=lo, hi=hi)
    else:
        q = DR4_QUERIES[name].format(cols=DR4_COLS[name], lo=lo, hi=hi)
    try:
        df = tap_sync(GAIA_TAP, q, timeout=900, maxrec=MAXREC, no_retry=NO_RETRY)
    except requests.HTTPError as err:
        if not _timed_out(err) or hi - lo <= 1:
            raise
        log.info("Gaia %s %s range [%d, %d): %d sources took too long, asking in halves", rel.label, name, lo, hi, n)
        return _halves(name, lo, hi, rel)
    got = len(df) if rel is DR3 else (df["source_id"].nunique() if len(df) else 0)
    if got < n and len(df) < MAXREC and n > MIN_SPLIT_ROWS and hi - lo > 1:
        log.warning("Gaia %s %s range [%d, %d): got %d of %d sources, asking again in halves", rel.label, name, lo, hi, got, n)
        return _halves(name, lo, hi, rel)
    if got != n or len(df) >= MAXREC:
        raise RuntimeError(f"Gaia {rel.label} {name} range [{lo}, {hi}): got {got} sources, expected {n}")
    return df


def _halves(name: str, lo: int, hi: int, rel: Release) -> pd.DataFrame:
    mid = lo + (hi - lo) // 2
    return pd.concat([_fetch_range(name, lo, mid, rel), _fetch_range(name, mid, hi, rel)], ignore_index=True)


#: where downloads stop (Unix time): the GitHub workflow sets it so that a long first download
#: leaves the job time for the rest; what arrived is cached and the next run goes on from there
DEADLINE_ENV = "GALMAP_DOWNLOAD_DEADLINE"


class DownloadIncomplete(SourceError):
    """A chunked download stopped at the deadline (DEADLINE_ENV); the next run continues it."""


def _deadline() -> float | None:
    v = os.environ.get(DEADLINE_ENV, "").strip()
    return float(v) if v else None


def _run_parts(todo: list[int], get: Callable[[int], None], workers: int, deadline: float | None, what: str, total: int) -> None:
    """get(i) for every part in `todo`, with `workers` at once; none is started after the deadline."""
    late = lambda: deadline is not None and time.time() > deadline  # noqa: E731
    left = list(todo)
    if workers <= 1:
        while left and not late():
            get(left.pop(0))
    else:
        with ThreadPoolExecutor(max_workers=workers) as ex:
            running = set()
            while left or running:
                while left and len(running) < workers and not late():
                    running.add(ex.submit(get, left.pop(0)))
                if not running:
                    break
                done, running = wait(running, return_when=FIRST_COMPLETED)
                for f in done:
                    f.result()  # (the first error stops the download; the others finish)
    if left:
        raise DownloadIncomplete(f"{what}: {total - len(left)} of {total} pieces by the deadline; the next run goes on")


def fetch_xmatch(
    name: str,
    chunks: int,
    cache: Path | None = None,
    refresh: bool = False,
    rel: Release = DR3,
    post: Callable[[pd.DataFrame], pd.DataFrame] | None = None,
    part_post: Callable[[pd.DataFrame], pd.DataFrame] | None = None,
    out: Path | None = None,
    workers: int = 1,
) -> pd.DataFrame:
    """A query over the whole source_id range in `chunks` pieces, cached as gaia_<release>_<name>.parquet
    (or `out`), after `part_post` on each piece and `post` on the whole (e.g. normalise_dr4); the
    pieces are kept until the table is complete. `workers` pieces are asked for at once; after the
    deadline (DEADLINE_ENV) no new piece is started, and DownloadIncomplete is raised."""
    cache = cache or CACHE_DIR / "gaia"
    out = out or cache / f"gaia_{rel.key}_{name}.parquet"
    if out.exists() and not refresh:
        return pd.read_parquet(out)
    part_dir = cache / (f"{name}_parts" if rel is DR3 else f"{rel.key}_{name}_parts")
    part_dir.mkdir(parents=True, exist_ok=True)
    edges = [int(v) for v in np.linspace(0, MAX_SOURCE_ID, chunks + 1)]
    parts = [part_dir / f"part{i:03d}.csv" for i in range(chunks)]

    def get(i: int) -> None:
        df = _fetch_range(name, edges[i], edges[i + 1], rel)
        # (written whole or not at all: a run stopped meanwhile leaves no piece that looks complete)
        tmp = parts[i].with_name(parts[i].name + ".tmp")
        df.to_csv(tmp, index=False)
        tmp.replace(parts[i])
        log.info("gaia %s %s chunk %d/%d: %d rows", rel.key, name, i + 1, chunks, len(df))

    todo = [i for i in range(chunks) if refresh or not parts[i].exists()]
    if len(todo) < chunks:
        log.info("gaia %s %s: %d of %d chunks cached", rel.key, name, chunks - len(todo), chunks)
    _run_parts(todo, get, workers, _deadline(), f"Gaia {rel.label} {name}", chunks)
    frames = []
    for part in parts:
        try:
            df = pd.read_csv(part, dtype=str, keep_default_na=False)
        except pd.errors.EmptyDataError:  # a range without sources
            continue
        if len(df) and part_post is not None:
            df = part_post(df)
        if len(df):
            frames.append(df)
    if not frames:
        df = pd.DataFrame({"source_id": pd.Series(dtype="int64")})
    else:
        # (part_post gives numeric columns already)
        df = pd.concat(frames, ignore_index=True)
        df = df if part_post is not None else _numeric(df)
    if "hip" in df:
        df["hip"] = pd.to_numeric(df["hip"]).astype("Int64")
    if post is not None:
        df = post(df)
    df.to_parquet(out, index=False)
    shutil.rmtree(part_dir, ignore_errors=True)  # the parquet file now holds everything
    return df


def _numeric(df: pd.DataFrame) -> pd.DataFrame:
    if not pd.api.types.is_integer_dtype(df["source_id"]):
        df["source_id"] = exact_int64(df["source_id"])
    if "dr3_source_id" in df:
        if pd.api.types.is_integer_dtype(df["dr3_source_id"]):  # (numeric already)
            df["dr3_source_id"] = df["dr3_source_id"].fillna(-1)
        else:
            ok = df["dr3_source_id"].astype(str).str.fullmatch(r"\d+")
            df["dr3_source_id"] = exact_int64(df["dr3_source_id"].where(ok, "-1"))
    for c in NUMERIC + DR4_NUMERIC:
        if c in df:
            df[c] = pd.to_numeric(df[c], errors="coerce")
    return df


def fetch_ids(ids, cache: Path | None = None, refresh: bool = False, workers: int = 1) -> pd.DataFrame:
    """gaia_source rows for a list of source_ids (ids that do not exist in DR3 are simply absent),
    `workers` queries at once.

    Results are cached together with the list of ids already asked for, so a changed id list only
    costs the queries for the new ids.
    """
    cache = cache or CACHE_DIR / "gaia"
    out = cache / "gaia_dr3_by_id.parquet"
    asked_file = cache / "gaia_dr3_by_id_asked.npy"
    ids = np.unique(np.asarray(ids, dtype=np.int64))
    have = pd.read_parquet(out) if out.exists() and not refresh else None
    asked = np.load(asked_file) if asked_file.exists() and have is not None else np.array([], dtype=np.int64)
    todo = np.setdiff1d(ids, asked)
    if len(todo):
        blocks = [todo[k : k + IDS_PER_QUERY] for k in range(0, len(todo), IDS_PER_QUERY)]
        got: list[pd.DataFrame | None] = [None] * len(blocks)

        def get(i: int) -> None:
            chunk = blocks[i]
            q = f"SELECT {COLUMNS} FROM gaiadr3.gaia_source AS g WHERE g.source_id IN ({','.join(str(int(v)) for v in chunk)})"
            df = tap_sync(GAIA_TAP, q, timeout=900, maxrec=MAXREC)
            if len(df) > len(chunk):
                raise RuntimeError(f"Gaia id query returned {len(df)} rows for {len(chunk)} ids")
            got[i] = _numeric(df) if len(df) else None
            log.info("gaia ids %d/%d: %d rows", min((i + 1) * IDS_PER_QUERY, len(todo)), len(todo), len(df))

        _run_parts(list(range(len(blocks))), get, workers, None, "Gaia DR3 sources by number", len(blocks))
        frames = ([] if have is None else [have]) + [f for f in got if f is not None]
        have = pd.concat(frames, ignore_index=True).drop_duplicates("source_id").reset_index(drop=True)
        cache.mkdir(parents=True, exist_ok=True)
        have.to_parquet(out, index=False)
        np.save(asked_file, np.union1d(asked, todo))
    if have is None:
        return pd.DataFrame(columns=["source_id", *NUMERIC])
    # (the cache holds the rows of every number asked for so far: only those of `ids`)
    return have[have["source_id"].isin(ids)].reset_index(drop=True)


def load_hipparcos(refresh: bool = False) -> pd.DataFrame:
    """Hipparcos new reduction (van Leeuwen 2007): hip, ra, dec (deg, epoch 1991.25), plx, e_plx (mas), ..."""
    out = CACHE_DIR / "gaia" / "hipparcos2007.parquet"
    if out.exists() and not refresh:
        return pd.read_parquet(out)
    frames = []
    for lo in range(0, 125_000, 25_000):
        hi = lo + 25_000
        cnt = int(tap_sync(GAIA_TAP, f"SELECT COUNT(*) AS n FROM public.hipparcos_newreduction WHERE hip >= {lo} AND hip < {hi}")["n"].iloc[0])
        df = tap_sync(GAIA_TAP, f"SELECT {HIP_COLUMNS} FROM public.hipparcos_newreduction WHERE hip >= {lo} AND hip < {hi}", timeout=900, maxrec=MAXREC)
        if len(df) != cnt:
            raise RuntimeError(f"Hipparcos range [{lo}, {hi}): got {len(df)} rows, expected {cnt}")
        frames.append(df)
    df = pd.concat(frames, ignore_index=True)
    for c in df.columns:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    df["hip"] = df["hip"].astype("int64")
    out.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(out, index=False)
    log.info("Hipparcos new reduction: %d stars", len(df))
    return df


def load_field(refresh: bool = False, rel: Release | None = None) -> pd.DataFrame:
    """Gaia stars between about 100 and 200 pc with precise parallaxes (see FIELD_WHERE), with the
    parallax zero point in 'parallax_zp'. With DR4 (`rel`, default release()): DR4's stars within
    200 pc (load_near, so the 100 pc of the GCNS too) and the stars of the DR3 field that no DR4
    star of the selection stands for (add_dr3_coverage: kept with DR3's values), in DR3's columns;
    which rows pass the selection is merge.field_selection's choice, as in the build (without an
    upper parallax limit for DR4's rows)."""
    rel = rel or release()
    df = fetch_xmatch("field200", chunks=128, refresh=refresh)
    df["parallax_zp"] = parallax_zero_point(df)
    log.info("Gaia DR3 field stars 100-200 pc: %d", len(df))
    if rel is DR3:
        return df
    from .. import merge  # (merge does not read this module)

    near = load_near(refresh)
    keep4 = merge.field_selection(near, max_plx=np.inf)[0]
    keep3 = merge.field_selection(df)[0]
    return add_dr3_coverage(near, df, keep4, keep3)


#: source_id chunks of the DR4 query within 200 pc and of its acceleration query
NEAR_CHUNKS = 256
NEAR_ACC_CHUNKS = 64
#: the version of load_near's table: a cached table of an older one is made anew from the cached
#: rows of the queries (2: the acceleration solutions' DR3 neighbours measured anew; 3: and those of
#: the sources without a DR3 neighbour, with TIGHT_MAS)
NEAR_VERSION = 3


def load_near(refresh: bool = False) -> pd.DataFrame:
    """Gaia DR4 within about 200 pc (NEAR_WHERE_DR4, NEAR_ACC_WHERE) in DR3's columns: one row per DR4
    source with its DR3 number (normalise_dr4; -1: none), each star once (drop_duplicates), with
    DR4's radial velocity. The DR3 neighbours of the acceleration solutions without a probable match
    and of the sources without any DR3 neighbour are measured anew (remeasure). Cached as
    gaia_dr4_near_v3.parquet (NEAR_VERSION; its two queries' rows as gaia_dr4_near_rows.parquet and
    gaia_dr4_near_acc_rows.parquet)."""
    cache = CACHE_DIR / "gaia"
    out = cache / f"gaia_{DR4.key}_near_v{NEAR_VERSION}.parquet"
    if out.exists() and not refresh:
        return pd.read_parquet(out)
    workers = int(os.environ.get(WORKERS_ENV, DR4_WORKERS))

    def query(name: str, chunks: int) -> pd.DataFrame:
        return fetch_xmatch(name, chunks, refresh=refresh, rel=DR4, part_post=reduce_dr4,
                            out=cache / f"gaia_{DR4.key}_{name}_rows.parquet", workers=workers)

    main = query("near", NEAR_CHUNKS)
    acc = query("near_acc", NEAR_ACC_CHUNKS)
    t = pd.concat([main, acc], ignore_index=True).drop_duplicates("source_id").reset_index(drop=True)
    is_acc = (t["source_id"].isin(acc["source_id"]) & ~t["source_id"].isin(main["source_id"])).to_numpy()
    del main, acc
    t = remeasure(t, is_acc | (t["dr3_loose"].to_numpy(np.int64) < 0), workers)
    near = drop_duplicates(normalise_dr4(t))
    near.to_parquet(out, index=False)
    # (the tables of the older versions)
    for old in [cache / f"gaia_{DR4.key}_near.parquet", *cache.glob(f"gaia_{DR4.key}_near_v*.parquet")]:
        if old != out:
            old.unlink(missing_ok=True)
    return near


#: DR3 numbers per query of load_core (2,000 take the archive about 10 s, December 2026)
CORE_IDS_PER_QUERY = 2000
#: the columns of load_core's query: the DR3 neighbour and the DR4 source's values
CORE_COLUMNS = (
    "n.dr3_source_id, n.angular_distance, n.magnitude_difference, n.probable_match, "
    "g.source_id, g.ra, g.dec, g.parallax, g.parallax_error, g.pmra, g.pmdec, g.ruwe, "
    "g.phot_g_mean_mag, g.bp_rp, g.nu_eff_used_in_astrometry, g.pseudocolour, g.ecl_lat, "
    f"g.ref_epoch, g.tentative_parallax_bias, g.unreliable_astrometry, g.astrometry_origin, {RV_COLUMNS}"
)


def _core_query(ids: np.ndarray) -> pd.DataFrame:
    """The DR4 sources around the DR3 sources `ids` (their rows of dr3_neighbourhood) with their
    values; binaries with an acceleration solution take their astrometry from that table."""
    q = (f"SELECT {CORE_COLUMNS} FROM {DR4.dr3_neighbourhood} AS n "
         f"JOIN {DR4.schema}.gaia_source AS g ON g.source_id = n.source_id "
         f"WHERE n.dr3_source_id IN ({','.join(str(int(v)) for v in ids)})")
    df = tap_sync(GAIA_TAP, q, timeout=900, maxrec=MAXREC)
    if not len(df):
        return df
    acc = df["astrometry_origin"].astype(str) == NSS_ACCELERATION
    if acc.any():
        aid = sorted(set(df.loc[acc, "source_id"].astype(str)))
        t = tap_sync(GAIA_TAP, f"SELECT t.source_id, t.ra, t.dec, t.parallax, t.parallax_error, t.pmra, t.pmdec "
                               f"FROM {DR4.schema}.{NSS_ACCELERATION} AS t WHERE t.source_id IN ({','.join(aid)})",
                     timeout=900, maxrec=MAXREC)
        if len(t):
            t = t.set_index(t["source_id"].astype(str))
            rows = df.index[acc & df["source_id"].astype(str).isin(t.index)]
            for c in ("ra", "dec", "parallax", "parallax_error", "pmra", "pmdec"):
                df.loc[rows, c] = t.loc[df.loc[rows, "source_id"].astype(str), c].to_numpy()
    return df


def load_core(ids, refresh: bool = False) -> pd.DataFrame:
    """The rows of DR4's dr3_neighbourhood (with the DR4 sources' values, _core_query) of the Gaia DR3
    sources `ids` of the catalogue stars, asked for by their numbers (a cross-match of ranges takes
    the archive longer than it allows); core_dr4 picks each one's counterpart. Cached as
    gaia_dr4_core.parquet with the numbers asked for (gaia_dr4_core_asked.npy), so that new numbers
    cost only their queries; the pieces of a download stopped at the deadline (DownloadIncomplete)
    are kept, and the next run goes on."""
    cache = CACHE_DIR / "gaia"
    out = cache / f"gaia_{DR4.key}_core.parquet"
    asked_file = cache / f"gaia_{DR4.key}_core_asked.npy"
    part_dir = cache / f"{DR4.key}_core_parts"
    ids = np.unique(np.asarray(ids, dtype=np.int64))
    ids = ids[ids >= 0]
    if refresh:
        shutil.rmtree(part_dir, ignore_errors=True)
    have = pd.read_parquet(out) if out.exists() and not refresh else None
    asked = np.load(asked_file) if have is not None and asked_file.exists() else np.array([], np.int64)
    parts = sorted(part_dir.glob("part?????.npy")) if part_dir.exists() else []
    done = np.unique(np.concatenate([asked, *[np.load(f) for f in parts]])) if parts else asked
    todo = np.setdiff1d(ids, done)
    if len(todo):
        part_dir.mkdir(parents=True, exist_ok=True)
        k0 = 1 + max((int(f.stem[4:]) for f in parts), default=-1)
        blocks = [todo[i : i + CORE_IDS_PER_QUERY] for i in range(0, len(todo), CORE_IDS_PER_QUERY)]
        log.info("Gaia DR4 values of the catalogue stars: %d of %d DR3 numbers to ask for, in %d queries", len(todo), len(ids), len(blocks))

        def get(i: int) -> None:
            df = _core_query(blocks[i])
            base = part_dir / f"part{k0 + i:05d}"
            # (the numbers last: a piece counts as asked once both files are whole)
            df.to_csv(base.with_suffix(".csv.tmp"), index=False)
            base.with_suffix(".csv.tmp").replace(base.with_suffix(".csv"))
            np.save(base.with_suffix(".tmp.npy"), blocks[i])
            base.with_suffix(".tmp.npy").replace(base.with_suffix(".npy"))
            if (i + 1) % 50 == 0 or i + 1 == len(blocks):
                log.info("Gaia DR4 values of the catalogue stars: query %d of %d", i + 1, len(blocks))

        workers = int(os.environ.get(WORKERS_ENV, DR4_WORKERS))
        _run_parts(list(range(len(blocks))), get, workers, _deadline(), "Gaia DR4 values of the catalogue stars", len(blocks))
        parts = sorted(part_dir.glob("part?????.npy"))
    if parts:
        frames = [] if have is None else [have]
        for f in parts:
            try:
                df = pd.read_csv(f.with_suffix(".csv"), dtype=str, keep_default_na=False)
            except pd.errors.EmptyDataError:  # numbers without a DR4 neighbour
                continue
            if len(df):
                frames.append(_core_rows(df))
        have = pd.concat(frames, ignore_index=True) if frames else _core_rows(pd.DataFrame(columns=[c.split(".")[1] for c in CORE_COLUMNS.split(", ")]))
        cache.mkdir(parents=True, exist_ok=True)
        have.to_parquet(out, index=False)
        np.save(asked_file, np.union1d(done, ids))
        shutil.rmtree(part_dir, ignore_errors=True)
    elif have is None:
        have = _core_rows(pd.DataFrame(columns=[c.split(".")[1] for c in CORE_COLUMNS.split(", ")]))
    return have


def _core_rows(df: pd.DataFrame) -> pd.DataFrame:
    """load_core's rows, numeric (the probable match and the reliability as flags)."""
    t = _numeric(df.copy())
    t["source_id"] = t["source_id"].astype("int64")
    t["dr3_source_id"] = t["dr3_source_id"].astype("int64")
    for c in ("probable_match", "unreliable_astrometry"):
        t[c] = _truthy(t[c]) if c in t else False
    return t.drop(columns=[c for c in ("astrometry_origin",) if c in t])


def _pairs(t: pd.DataFrame, by: str) -> pd.DataFrame:
    """Of load_core's rows `t` each DR3 number's nearest (column `by`), of these each DR4 source's nearest."""
    t = t.sort_values(["dr3_source_id", by], kind="stable").drop_duplicates("dr3_source_id")
    return t.sort_values(["source_id", by], kind="stable").drop_duplicates("source_id")


def core_dr4(rows: pd.DataFrame, dr3: pd.DataFrame | None = None) -> pd.DataFrame:
    """For each DR3 number of load_core's rows its nearest probable DR4 match (a DR4 source that is
    the probable match of several DR3 sources goes to the nearest of them), in DR3's columns
    (normalise_dr4's, with source_id the DR3 number and dr4_source_id the DR4 one); DR3 numbers
    without one are left out. With the DR3 rows (`dr3`, their positions at J2016.0), a number
    without a probable match takes its nearest DR4 neighbour within LOOSE_MAS of about the same
    brightness (or within TIGHT_MAS) that is no other number's counterpart, the distance measured
    anew (dr3_distance: the archive measures the binaries with an acceleration solution without
    their proper motion)."""
    prob = rows["probable_match"].astype(bool).to_numpy()
    t = _pairs(rows[prob], "angular_distance")
    if dr3 is not None and len(rows):
        pos = dr3.drop_duplicates("source_id").set_index("source_id")
        sid3 = rows["dr3_source_id"].to_numpy(np.int64)
        known = np.isin(sid3, pos.index.to_numpy(np.int64))
        d = np.full(len(rows), np.inf)
        p = pos.loc[sid3[known]]
        r = rows[known]
        d[known] = dr3_distance(r["ra"], r["dec"], r["pmra"], r["pmdec"], r["ref_epoch"], p["ra"], p["dec"])
        free = ~np.isin(sid3, t["dr3_source_id"].to_numpy(np.int64)) & ~rows["source_id"].isin(t["source_id"]).to_numpy()
        loose = ~prob & _near_enough(d, rows["magnitude_difference"].to_numpy(float)) & free
        more = _pairs(rows[loose].assign(dr3_d=d[loose]), "dr3_d").drop(columns="dr3_d")
        log.info("Gaia DR4 values of the catalogue stars: %d DR3 sources with a probable DR4 match, %d more with a "
                 "neighbour measured anew", len(t), len(more))
        t = pd.concat([t, more], ignore_index=True)
    t = t.reset_index(drop=True)
    out = pd.DataFrame({"source_id": t["dr3_source_id"].to_numpy(np.int64), "dr4_source_id": t["source_id"].to_numpy(np.int64)})
    _dr4_values(t, out)
    # (a solution DR4 gives no parallax bias: see overlay_dr4)
    bias = pd.to_numeric(t[DR4.zero_point], errors="coerce").to_numpy(float) if DR4.zero_point in t else np.zeros(len(t))
    out["dr4_no_bias"] = ~np.isfinite(bias)
    return out


#: the columns overlay_dr4 takes from DR4 (with dr4_source_id)
OVERLAY_COLUMNS = (
    "ra", "dec", "parallax", "parallax_error", "pmra", "pmdec", "ruwe", "phot_g_mean_mag", "bp_rp",
    "nu_eff_used_in_astrometry", "pseudocolour", "ecl_lat", "astrometric_params_solved", "parallax_zp",
    "ref_epoch", "radial_velocity", "radial_velocity_error",
)


#: a DR4 solution without a parallax bias (DR4 gives the solutions of its source-environment
#: pipeline neither a bias nor a RUWE nor a reliability flag) stands for a catalogue star only where
#: it agrees with DR3's own parallax within this many sigma: such solutions of close pairs can be far
#: off (HR 7637: 67.17 +- 0.03 mas against Hipparcos's 45.04 +- 0.99, its companion's negative)
NO_BIAS_SIGMA = 3.0


def check_no_bias(dr4: pd.DataFrame, no_bias: np.ndarray, dr3: pd.DataFrame, refresh: bool = False, workers: int = 1) -> pd.DataFrame:
    """normalise_dr4's rows `dr4` without those of `no_bias` (solutions without a parallax bias: DR4's
    source-environment pipeline's) whose parallax DR3 does not confirm: their DR3 counterpart's
    (from `dr3`, else asked for by number, fetch_ids) agrees within NO_BIAS_SIGMA (errors inflated
    by the RUWE), or they have none. Such solutions of faint sources and close pairs can be far off
    with tiny formal errors."""
    idx = np.nonzero(np.asarray(no_bias, bool))[0]
    if not len(idx):
        return dr4
    sid = dr4["source_id"].to_numpy(np.int64)[idx]
    cols = ["source_id", "parallax", "parallax_error", "ruwe", "parallax_zp"]
    have = dr3[dr3["source_id"].isin(sid)][cols]
    ask = np.setdiff1d(sid[sid >= 0], have["source_id"].to_numpy(np.int64))
    if len(ask):
        more = fetch_ids(ask, refresh=refresh, workers=workers)
        more = more[more["source_id"].isin(ask)].copy()
        more["parallax_zp"] = parallax_zero_point(more)
        have = pd.concat([have, more[cols]], ignore_index=True)
    ref = have.drop_duplicates("source_id").set_index("source_id")
    known = np.isin(sid, ref.index.to_numpy(np.int64))
    p3, e3 = np.full(len(idx), np.nan), np.full(len(idx), np.nan)
    r = ref.loc[sid[known]]
    p3[known] = r["parallax"].to_numpy(float) - np.nan_to_num(r["parallax_zp"].to_numpy(float), nan=-0.017)
    e3[known] = r["parallax_error"].to_numpy(float) * np.maximum(1.0, np.nan_to_num(r["ruwe"].to_numpy(float), nan=1.0))
    sub = dr4.iloc[idx]
    p4 = sub["parallax"].to_numpy(float) - np.nan_to_num(sub["parallax_zp"].to_numpy(float))
    e4 = sub["parallax_error"].to_numpy(float) * np.maximum(1.0, np.nan_to_num(sub["ruwe"].to_numpy(float), nan=1.0))
    agree = np.isfinite(p3) & np.isfinite(e3) & (np.abs(p4 - p3) <= NO_BIAS_SIGMA * np.hypot(e3, e4))
    log.info("Gaia DR4: %d solutions without a parallax bias, %d of them confirmed by DR3's parallax; %d left out "
             "(%d without a DR3 parallax)", len(idx), int(agree.sum()), int((~agree).sum()), int((~np.isfinite(p3)).sum()))
    return dr4.drop(index=dr4.index[idx[~agree]]).reset_index(drop=True)


def overlay_dr4(df: pd.DataFrame, core: pd.DataFrame) -> pd.DataFrame:
    """The DR3 rows `df` (gaia.load's) with DR4's values (core_dr4) where DR4 measures the parallax
    more precisely: its error, inflated by the RUWE as merge.gaia_parallax does, is smaller (DR4's
    unreliable astrometry never; a solution without a parallax bias only where it agrees with DR3's
    parallax, NO_BIAS_SIGMA). The DR3 number stays; dr4_source_id says whose values a row has (-1:
    DR3's), ref_epoch their epoch; DR4's radial velocity comes with DR4's values."""
    out = df.copy()
    out["dr4_source_id"] = np.int64(-1)
    out["ref_epoch"] = DR3.epoch
    out["radial_velocity"] = np.nan
    out["radial_velocity_error"] = np.nan
    c = core.drop_duplicates("source_id").set_index("source_id")
    sid = out["source_id"].to_numpy(np.int64)
    idx = np.nonzero(np.isin(sid, c.index.to_numpy(np.int64)))[0]
    sub = c.loc[sid[idx]]

    def inflated(err, ruwe) -> np.ndarray:
        return np.asarray(err, float) * np.maximum(1.0, np.nan_to_num(np.asarray(ruwe, float), nan=1.0))

    e3 = inflated(out["parallax_error"].to_numpy(float)[idx], out["ruwe"].to_numpy(float)[idx])
    e4 = inflated(sub["parallax_error"], sub["ruwe"])
    ok4 = (sub["astrometric_params_solved"].to_numpy() != 0) & np.isfinite(sub["parallax"].to_numpy(float)) & np.isfinite(e4) & (e4 > 0)
    no_bias = sub["dr4_no_bias"].to_numpy(bool) if "dr4_no_bias" in sub else np.zeros(len(sub), bool)
    p3 = out["parallax"].to_numpy(float)[idx] - np.nan_to_num(out["parallax_zp"].to_numpy(float)[idx])
    p4 = sub["parallax"].to_numpy(float) - np.nan_to_num(sub["parallax_zp"].to_numpy(float))
    agree = np.isfinite(p3) & np.isfinite(e3) & (np.abs(p4 - p3) <= NO_BIAS_SIGMA * np.hypot(e3, e4))
    better = ok4 & ~(np.isfinite(e3) & (e3 <= e4))
    refused = better & no_bias & ~agree
    better &= ~refused
    rows = idx[better]
    for col in (*OVERLAY_COLUMNS, "dr4_source_id"):
        if col in sub:
            arr = out[col].to_numpy().copy()
            arr[rows] = sub[col].to_numpy()[better]
            out[col] = arr
    log.info("Gaia DR4 values of the catalogue stars: %d of %d DR3 sources have a DR4 counterpart, %d of them "
             "with a more precise parallax (these take DR4's values; %d solutions without a parallax bias among them, "
             "%d more refused: they do not agree with DR3's parallax)", len(idx), len(out), len(rows), int((better & no_bias).sum()),
             int(refused.sum()))
    return out


#: source_id chunks of the precise query (each split further until it arrives complete)
PRECISE_CHUNKS = 512


#: source_id chunks of DR4's acceleration query (fewer stars per range than the main query)
ACC_CHUNKS = 256
#: pieces asked for at once in a DR4 download (environment variable GALMAP_GAIA_WORKERS)
WORKERS_ENV = "GALMAP_GAIA_WORKERS"
DR4_WORKERS = 3


#: the version of the combined table beyond 200 pc: a cached table of an older one is made anew from
#: the cached rows of the queries (2: the solutions without a parallax bias checked, check_no_bias)
PRECISE_VERSION = 2


def load_precise(refresh: bool = False, rel: Release | None = None) -> Path:
    """Gaia stars beyond 200 pc with a parallax better than about 1 % (see PRECISE_WHERE) of the
    release `rel` (default: release()), downloaded once into the archive cache; returns the Parquet
    file (bulk.precise_source reads it chunk by chunk, so that the millions of rows are never held
    as one table). For DR4 that is combine_dr4's table (gaia_dr4_precise_v2.parquet, PRECISE_VERSION),
    in DR3's columns, of its two queries (the second one the binaries with an acceleration solution)
    and of the DR3 selection."""
    rel = rel or release()
    if rel is DR3:
        fetch_xmatch("precise", chunks=PRECISE_CHUNKS, refresh=refresh, rel=rel)
        return CACHE_DIR / "gaia" / f"gaia_{rel.key}_precise.parquet"
    out = CACHE_DIR / "gaia" / f"gaia_{rel.key}_precise_v{PRECISE_VERSION}.parquet"
    if out.exists() and not refresh:
        return out
    cache = CACHE_DIR / "gaia"
    workers = int(os.environ.get(WORKERS_ENV, DR4_WORKERS))

    def query(name: str, chunks: int, file: str) -> pd.DataFrame:
        return fetch_xmatch(name, chunks, refresh=refresh, rel=rel, part_post=reduce_dr4,
                            out=cache / f"gaia_{rel.key}_{file}.parquet", workers=workers)

    # (no references kept here, so that combine_dr4 frees its inputs as it goes: memory)
    combine_dr4(query("precise", PRECISE_CHUNKS, "precise_main"), query("precise_acc", ACC_CHUNKS, "precise_acc"),
                pd.read_parquet(load_precise(refresh, DR3)), refresh=refresh, workers=workers).to_parquet(out, index=False)
    # (the tables of the older versions)
    for old in [cache / f"gaia_{rel.key}_precise.parquet", *cache.glob(f"gaia_{rel.key}_precise_v*.parquet")]:
        if old != out:
            old.unlink(missing_ok=True)
    return out


def combine_dr4(main: pd.DataFrame, acc: pd.DataFrame, dr3: pd.DataFrame, refresh: bool = False, workers: int = 1) -> pd.DataFrame:
    """The stars beyond 200 pc from Gaia DR4 (docs/GAIA_DR4.md), each star once, in DR3's columns:
    the rows of both queries (reduce_dr4) with their DR3 numbers (normalise_dr4), the solutions
    without a parallax bias only where DR3 confirms them (check_no_bias), without second entries of
    stars measured twice (drop_duplicates), and with the stars of the DR3 selection (dr3,
    gaia_dr3_precise) that no DR4 star of the selection stands for (add_dr3_coverage). Which rows
    pass the selection is bulk.PRECISE's choice, as in the build."""
    from .. import bulk  # (bulk reads this module)

    n_main, n_acc = len(main), len(acc)
    t = pd.concat([main, acc], ignore_index=True).drop_duplicates("source_id")
    # each table is let go as soon as the next one is made (millions of rows: memory)
    del main, acc
    no_bias = ~np.isfinite(pd.to_numeric(t[DR4.zero_point], errors="coerce").to_numpy(float)) if DR4.zero_point in t else np.zeros(len(t), bool)
    dr4 = normalise_dr4(t)
    del t
    if "parallax_zp" not in dr3 or dr3["parallax_zp"].isna().all():
        dr3 = dr3.assign(parallax_zp=parallax_zero_point(dr3))
    dr4 = drop_duplicates(check_no_bias(dr4, no_bias, dr3, refresh, workers))
    keep4 = bulk.PRECISE.keep(dr4)[0]
    keep3 = bulk.PRECISE.keep(dr3)[0]
    out = add_dr3_coverage(dr4, dr3, keep4, keep3)
    log.info("Gaia DR4: %d rows (%d from DR4: %d from gaia_source, %d with an acceleration solution), %d of them in the selection",
             len(out), len(dr4), n_main, n_acc, int(bulk.PRECISE.keep(out)[0].sum()))
    return out


# ------------------------------------------------------------------ Gaia DR4


def _truthy(v: pd.Series) -> np.ndarray:
    """A boolean column as the archive's CSV writes it ('true', 'True', 't', '1'; empty: False)."""
    if v.dtype == bool:
        return v.to_numpy()
    return v.astype(str).str.strip().str.lower().isin(["true", "t", "1", "1.0"]).to_numpy()


#: a DR4 source without a probable match takes the DR3 number of its nearest neighbour within this
#: distance (mas, positions at J2016.0) of about the same brightness (|ΔG| at most LOOSE_DG), unless
#: another DR4 source has that number: the probable-match window (60 mas) leaves out a few stars
#: that DR3 has, most of them close binaries whose position DR4 measures differently
LOOSE_MAS = 250.0
LOOSE_DG = 0.5
#: ... or within this distance (mas) whatever the two magnitudes: Gaia cannot tell two sources this
#: close apart, and DR3 gives some sources no G magnitude (the archive makes none of their DR4
#: counterparts a probable match) or one that DR4 measures quite differently
TIGHT_MAS = 60.0
#: two entries closer than this (mas) of about the same brightness (|ΔG| at most DUP_DG) and parallax
#: (within DUP_DPLX of the larger), or closer than TIGHT_MAS with about the same parallax, are one
#: star measured twice: the better measured one is kept
DUP_MAS = 120.0
DUP_DG = 0.5
DUP_DPLX = 0.1
#: a star of the DR3 selection that no DR4 star of the selection stands for (by its DR3 number) is
#: the same star as a DR4 star without a DR3 number within this distance (mas, the DR3 position
#: moved to J2017.5) of about the same brightness and parallax (or within TIGHT_MAS of about the same
#: parallax), which then takes its DR3 number; otherwise it is kept from DR3
COVER_MAS = 250.0
#: DR4's dr3_neighbourhood measures how far a binary with an acceleration solution is from its DR3
#: neighbours without the binary's proper motion (gaia_source has none for it: the solution is in
#: nss_acceleration_astro), off by its motion over 1.5 years, and makes none of them its probable
#: match (December 2026): these distances are measured anew (remeasure; core_dr4 for the catalogue
#: stars), the neighbours of ACC_IDS_PER_QUERY sources per query
ACC_IDS_PER_QUERY = 2000

#: the columns of the archive's rows that reduce_dr4 turns into the DR3 counterpart columns
_NEIGHBOUR_COLUMNS = ("dr3_source_id", "angular_distance", "magnitude_difference", "probable_match")


def _near_enough(d: np.ndarray, dg: np.ndarray) -> np.ndarray:
    """Whether DR3 neighbours at the distances `d` (mas) with the magnitude differences `dg` may be a
    DR4 source's counterpart without being its probable match (LOOSE_MAS, LOOSE_DG, TIGHT_MAS)."""
    d = np.nan_to_num(np.asarray(d, float), nan=np.inf)
    dg = np.abs(np.nan_to_num(np.asarray(dg, float), nan=np.inf))
    return ((d <= LOOSE_MAS) & (dg <= LOOSE_DG)) | (d <= TIGHT_MAS)


def reduce_dr4(df: pd.DataFrame) -> pd.DataFrame:
    """One row per DR4 source of a DR4 query's rows (which come once per DR3 neighbour), numeric:
    its nearest probable DR3 match (dr3_probable, at dr3_probable_d mas) and its nearest neighbour
    within LOOSE_MAS of about the same brightness, or within TIGHT_MAS, that is no probable match
    (dr3_loose, at dr3_loose_d mas); -1 (and inf) where there is none. unreliable_astrometry becomes
    a flag."""
    t = _numeric(df.copy())
    t["source_id"] = t["source_id"].astype("int64")
    n = len(t)
    dr3 = t["dr3_source_id"].to_numpy(dtype=np.int64) if "dr3_source_id" in t else np.full(n, -1, np.int64)
    probable = _truthy(t["probable_match"]) if "probable_match" in t else np.zeros(n, bool)
    dist = t["angular_distance"].to_numpy(float) if "angular_distance" in t else np.full(n, np.nan)
    dg = t["magnitude_difference"].to_numpy(float) if "magnitude_difference" in t else np.full(n, np.nan)
    d = np.nan_to_num(dist, nan=np.inf)
    prob = (dr3 >= 0) & probable
    loose = (dr3 >= 0) & ~probable & _near_enough(d, dg)
    t["dr3_probable"], t["dr3_probable_d"] = np.where(prob, dr3, -1), np.where(prob, d, np.inf)
    t["dr3_loose"], t["dr3_loose_d"] = np.where(loose, dr3, -1), np.where(loose, d, np.inf)
    own = t.drop(columns=[c for c in (*_NEIGHBOUR_COLUMNS, "astrometry_origin") if c in t])
    out = own.drop_duplicates("source_id").drop(columns=["dr3_probable", "dr3_probable_d", "dr3_loose", "dr3_loose_d"])
    for c in ("probable", "loose"):
        best = own.sort_values(["source_id", f"dr3_{c}_d"], kind="stable").drop_duplicates("source_id")
        out = out.merge(best[["source_id", f"dr3_{c}", f"dr3_{c}_d"]], on="source_id", how="left")
    if "unreliable_astrometry" in out:
        out["unreliable_astrometry"] = _truthy(out["unreliable_astrometry"])
    return out.reset_index(drop=True)


def _first_claims(ids: np.ndarray, dist: np.ndarray, rows: np.ndarray) -> np.ndarray:
    """Of the rows claiming the same id, the nearest (ties: the first): their positions in `rows`."""
    if not len(rows):
        return rows
    order = rows[np.lexsort((dist[rows], ids[rows]))]
    first = np.ones(len(order), bool)
    first[1:] = ids[order][1:] != ids[order][:-1]
    return order[first]


def resolve_dr3(t: pd.DataFrame) -> np.ndarray:
    """The DR3 number of each row of reduce_dr4 (-1: none): its probable match, where a DR3 source
    that is the probable match of several DR4 sources (a DR3 source resolved into two) goes to the
    nearest of them; then, for a row still without one, its loose neighbour, if no other row has
    that number (the nearest claimant again)."""
    out = np.full(len(t), -1, np.int64)
    p, pd_ = t["dr3_probable"].to_numpy(np.int64), t["dr3_probable_d"].to_numpy(float)
    won = _first_claims(p, pd_, np.nonzero(p >= 0)[0])
    out[won] = p[won]
    lo, ld = t["dr3_loose"].to_numpy(np.int64), t["dr3_loose_d"].to_numpy(float)
    cand = np.nonzero((out < 0) & (lo >= 0))[0]
    cand = cand[~np.isin(lo[cand], out[out >= 0])]
    won = _first_claims(lo, ld, cand)
    out[won] = lo[won]
    return out


def dr3_distance(ra, dec, pmra, pmdec, epoch, ra3, dec3) -> np.ndarray:
    """The distance (mas) of DR4 positions (at `epoch`, where missing DR4's; moved to J2016.0 with
    their proper motions) from DR3 positions (J2016.0)."""
    from ..coords import angular_sep_deg, propagate

    ep = np.nan_to_num(np.asarray(epoch, dtype=float), nan=DR4.epoch)
    r, d = propagate(ra, dec, pmra, pmdec, DR3.epoch - ep)
    return angular_sep_deg(r, d, ra3, dec3) * 3.6e6


def remeasure(rows: pd.DataFrame, which: np.ndarray, workers: int = 1) -> pd.DataFrame:
    """reduce_dr4's rows, those of `which` (a mask; none with a probable DR3 match) with their loose
    DR3 neighbour (dr3_loose, dr3_loose_d) measured anew, ACC_IDS_PER_QUERY sources per query: the
    nearest DR3 neighbour within LOOSE_MAS of about the same brightness or within TIGHT_MAS, the
    distance at J2016.0 (dr3_distance)."""
    t = rows.reset_index(drop=True).copy()
    todo = np.nonzero(np.asarray(which, bool) & (t["dr3_probable"].to_numpy(np.int64) < 0))[0] if len(t) else np.array([], np.int64)
    if not len(todo):
        return t
    sid = t["source_id"].to_numpy(np.int64)
    blocks = [sid[todo][i : i + ACC_IDS_PER_QUERY] for i in range(0, len(todo), ACC_IDS_PER_QUERY)]
    frames: list[pd.DataFrame] = []

    def get(i: int) -> None:
        q = (f"SELECT n.source_id, n.dr3_source_id, n.magnitude_difference, d.ra AS dr3_ra, d.dec AS dr3_dec "
             f"FROM {DR4.dr3_neighbourhood} AS n JOIN {DR3.schema}.gaia_source AS d ON d.source_id = n.dr3_source_id "
             f"WHERE n.source_id IN ({','.join(str(int(v)) for v in blocks[i])})")
        frames.append(tap_sync(GAIA_TAP, q, timeout=900, maxrec=MAXREC))

    _run_parts(list(range(len(blocks))), get, workers, None, "Gaia DR4 sources' DR3 neighbours", len(blocks))
    n = pd.concat([f for f in frames if len(f)], ignore_index=True) if any(len(f) for f in frames) else pd.DataFrame(
        columns=["source_id", "dr3_source_id", "magnitude_difference", "dr3_ra", "dr3_dec"])
    n4 = pd.to_numeric(n["source_id"]).to_numpy(np.int64)
    n3 = pd.to_numeric(n["dr3_source_id"]).to_numpy(np.int64)
    p = t.iloc[todo].set_index("source_id").loc[n4]
    d = dr3_distance(p["ra"], p["dec"], p["pmra"], p["pmdec"], p["ref_epoch"],
                     pd.to_numeric(n["dr3_ra"]).to_numpy(float), pd.to_numeric(n["dr3_dec"]).to_numpy(float))
    ok = _near_enough(d, pd.to_numeric(n["magnitude_difference"], errors="coerce").to_numpy(float))
    best = (pd.DataFrame({"source_id": n4[ok], "dr3": n3[ok], "d": d[ok]})
            .sort_values(["source_id", "d"], kind="stable").drop_duplicates("source_id").set_index("source_id"))
    lo, ld = t["dr3_loose"].to_numpy(np.int64).copy(), t["dr3_loose_d"].to_numpy(float).copy()
    before = int((lo[todo] >= 0).sum())
    lo[todo], ld[todo] = -1, np.inf
    hit = todo[np.isin(sid[todo], best.index.to_numpy(np.int64))]
    lo[hit] = best.loc[sid[hit], "dr3"].to_numpy(np.int64)
    ld[hit] = best.loc[sid[hit], "d"].to_numpy(float)
    t["dr3_loose"], t["dr3_loose_d"] = lo, ld
    log.info("Gaia DR4: %d sources without a probable DR3 match measured anew: %d with a DR3 neighbour (before: %d)",
             len(todo), len(hit), before)
    return t


def dr3_counterparts(df: pd.DataFrame) -> pd.DataFrame:
    """One row per DR4 source of a DR4 query's rows, with its DR3 number in dr3_source_id (-1: none;
    see reduce_dr4 and resolve_dr3)."""
    t = reduce_dr4(df)
    t["dr3_source_id"] = resolve_dr3(t)
    return t


def normalise_dr4(df: pd.DataFrame) -> pd.DataFrame:
    """Rows of the DR4 precise queries (or reduce_dr4's rows) in the columns the pipeline reads from DR3:

    * source_id: the DR3 number of the same star (resolve_dr3), -1 where there is none; the DR4
      number in dr4_source_id (a star without a DR3 number is designated by it, "Gaia DR4 ...");
    * astrometric_params_solved (not in DR4): 95 with a pseudocolour (six parameters), else 31; 0
      (left out by every selection) where unreliable_astrometry is true;
    * parallax_zp: DR4's tentative_parallax_bias (to subtract from the parallax), where missing the
      median of the others;
    * ref_epoch: the epoch of the row's position (J2017.5; derive.positions moves it to J2016.0)."""
    t = df if "dr3_probable" in df else reduce_dr4(df)
    dr3 = resolve_dr3(t)
    out = pd.DataFrame({"source_id": dr3, "dr4_source_id": t["source_id"].to_numpy(np.int64)})
    _dr4_values(t, out)
    loose = int(((dr3 >= 0) & (t["dr3_probable"].to_numpy(np.int64) != dr3)).sum())
    log.info("Gaia DR4: %d sources, %d with their DR3 number (%d by a neighbour that is no probable match), %d unreliable",
             len(out), int((dr3 >= 0).sum()), loose, int((out["astrometric_params_solved"] == 0).sum()))
    return out


def _dr4_values(t: pd.DataFrame, out: pd.DataFrame) -> None:
    """DR4 rows' values in DR3's columns, into `out` (rows in the same order): see normalise_dr4;
    with DR4's radial velocity where the rows have one."""
    for c in ("ra", "dec", "parallax", "parallax_error", "pmra", "pmdec", "ruwe", "phot_g_mean_mag", "bp_rp",
              "nu_eff_used_in_astrometry", "pseudocolour", "ecl_lat"):
        out[c] = pd.to_numeric(t[c], errors="coerce").to_numpy(float) if c in t else np.nan
    sol = np.where(np.isfinite(out["pseudocolour"].to_numpy(float)), 95, 31)
    if "unreliable_astrometry" in t:
        sol = np.where(_truthy(t["unreliable_astrometry"]), 0, sol)
    out["astrometric_params_solved"] = sol
    zp = pd.to_numeric(t[DR4.zero_point], errors="coerce") if DR4.zero_point in t else pd.Series(np.nan, index=t.index)
    fill = float(np.nanmedian(zp)) if np.isfinite(zp).any() else 0.0
    out["parallax_zp"] = zp.fillna(fill).to_numpy(float)
    epoch = pd.to_numeric(t["ref_epoch"], errors="coerce") if "ref_epoch" in t else pd.Series(np.nan, index=t.index)
    out["ref_epoch"] = epoch.fillna(DR4.epoch).to_numpy(float)
    for c in ("radial_velocity", "radial_velocity_error"):
        if c in t:
            out[c] = pd.to_numeric(t[c], errors="coerce").to_numpy(float)


def _groups(n: int, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Component labels of the graph of n nodes and the edges a-b."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    m = coo_matrix((np.ones(len(a), np.int8), (a, b)), shape=(n, n))
    return connected_components(m, directed=False)[1]


def drop_duplicates(df: pd.DataFrame) -> pd.DataFrame:
    """The DR4 rows without the second entries of stars measured twice (DUP_MAS): of each group of
    entries closer than that, of about the same brightness and parallax (or closer than TIGHT_MAS,
    of about the same parallax), only the best measured one (the highest parallax over error) stays,
    taking a DR3 number one of the others had."""
    if len(df) < 2:
        return df
    from scipy.spatial import cKDTree

    from ..coords import unit_vectors

    u = unit_vectors(df["ra"].to_numpy(float), df["dec"].to_numpy(float))
    ok = np.isfinite(u).all(axis=1)
    idx = np.nonzero(ok)[0]
    pairs = cKDTree(u[idx]).query_pairs(np.radians(DUP_MAS / 3.6e6), output_type="ndarray")
    if not len(pairs):
        return df
    a, b = idx[pairs[:, 0]], idx[pairs[:, 1]]
    g, plx = df["phot_g_mean_mag"].to_numpy(float), df["parallax"].to_numpy(float)
    sep = np.degrees(np.linalg.norm(u[a] - u[b], axis=1)) * 3.6e6
    bright = (np.abs(g[a] - g[b]) <= DUP_DG) | (sep <= TIGHT_MAS)
    same = bright & (np.abs(plx[a] - plx[b]) <= DUP_DPLX * np.maximum(plx[a], plx[b]))
    a, b = a[same], b[same]
    if not len(a):
        return df
    members = np.unique(np.concatenate([a, b]))
    labels = _groups(len(df), a, b)[members]
    quality = np.nan_to_num(plx / df["parallax_error"].to_numpy(float), nan=-np.inf)[members]
    order = np.lexsort((-quality, labels))  # each group's best first
    lab, mem = labels[order], members[order]
    first = np.ones(len(mem), bool)
    first[1:] = lab[1:] != lab[:-1]
    best, drop = mem[first], mem[~first]
    sid = df["source_id"].to_numpy(np.int64).copy()
    # a DR3 number of a dropped entry goes to its group's best one, where that has none
    group_best = dict(zip(lab[first].tolist(), best.tolist()))
    for lb, m in zip(lab[~first].tolist(), drop.tolist()):
        k = group_best[lb]
        if sid[k] < 0 and sid[m] >= 0:
            sid[k] = sid[m]
    out = df.assign(source_id=sid).drop(index=df.index[drop]).reset_index(drop=True)
    log.info("Gaia DR4: %d entries of %d stars measured twice dropped", len(drop), len(best))
    return out


def add_dr3_coverage(dr4: pd.DataFrame, dr3: pd.DataFrame, keep4: np.ndarray, keep3: np.ndarray) -> pd.DataFrame:
    """dr4 with the stars of the DR3 selection it lacks: a DR3 row that passes the selection (keep3)
    whose number no DR4 row that passes it (keep4) has is the same star as such a DR4 row without a
    DR3 number within COVER_MAS of about the same brightness and parallax (which takes its number),
    or else kept as it is (dr4_source_id -1, its position at J2016.0, DR3's zero point)."""
    from scipy.spatial import cKDTree

    from ..coords import unit_vectors

    sid4 = dr4["source_id"].to_numpy(np.int64).copy()
    have = np.unique(sid4[keep4 & (sid4 >= 0)])
    sid3 = dr3["source_id"].to_numpy(np.int64)
    cand = np.nonzero(keep3 & ~np.isin(sid3, have))[0]
    free = np.nonzero(keep4 & (sid4 < 0))[0]
    matched = np.zeros(len(cand), bool)
    if len(cand) and len(free):
        dt = DR4.epoch - DR3.epoch
        c = dr3.iloc[cand]
        dec = c["dec"].to_numpy(float) + np.nan_to_num(c["pmdec"].to_numpy(float)) * dt / 3.6e6
        cosd = np.maximum(np.cos(np.radians(dec)), 1e-6)
        ra = c["ra"].to_numpy(float) + np.nan_to_num(c["pmra"].to_numpy(float)) * dt / 3.6e6 / cosd
        tree = cKDTree(unit_vectors(dr4["ra"].to_numpy(float)[free], dr4["dec"].to_numpy(float)[free]))
        d, j = tree.query(unit_vectors(ra, dec), distance_upper_bound=np.radians(COVER_MAS / 3.6e6))
        hit = np.nonzero(np.isfinite(d))[0]
        k = free[j[hit]]
        g4, p4 = dr4["phot_g_mean_mag"].to_numpy(float)[k], dr4["parallax"].to_numpy(float)[k]
        g3, p3 = c["phot_g_mean_mag"].to_numpy(float)[hit], c["parallax"].to_numpy(float)[hit]
        dmas = np.degrees(d[hit]) * 3.6e6
        same = ((np.abs(g4 - g3) <= LOOSE_DG) | (dmas <= TIGHT_MAS)) & (np.abs(p4 - p3) <= DUP_DPLX * np.maximum(p4, p3))
        hit, k, d = hit[same], k[same], d[hit][same]
        # each DR4 row takes one DR3 number: the nearest candidate's
        order = np.lexsort((d, k))
        first = np.ones(len(order), bool)
        first[1:] = k[order][1:] != k[order][:-1]
        hit, k = hit[order][first], k[order][first]
        sid4[k] = sid3[cand[hit]]
        matched[hit] = True
    add = dr3.iloc[cand[~matched]].copy()
    add["dr4_source_id"] = np.int64(-1)
    add["ref_epoch"] = DR3.epoch
    log.info("Gaia DR4: %d stars of the DR3 selection without a DR4 counterpart by number; %d of them found "
             "by position, %d kept from DR3", len(cand), int(matched.sum()), len(add))
    out = pd.concat([dr4.assign(source_id=sid4), add], ignore_index=True)
    out["dr4_source_id"] = out["dr4_source_id"].astype(np.int64)
    out["astrometric_params_solved"] = out["astrometric_params_solved"].astype(np.int64)
    return out


def missing_columns(columns: pd.DataFrame, required: dict[str, list[str]] = DR4_REQUIRED) -> dict[str, list[str]]:
    """The required columns that a TAP_SCHEMA.columns listing (table_name, column_name) lacks, per table."""
    have: dict[str, set[str]] = {}
    for t, c in zip(columns["table_name"].astype(str).str.lower(), columns["column_name"].astype(str).str.lower()):
        have.setdefault(t, set()).add(c)
    out = {}
    for table, cols in required.items():
        miss = [c for c in cols if c.lower() not in have.get(table.lower(), set())]
        if miss:
            out[table] = miss
    return out


def check_release(rel: Release = DR4) -> dict[str, list[str]]:
    """Asks the archive whether the release's tables and columns are there; returns what is missing
    (empty: ready)."""
    required = DR4_REQUIRED if rel is DR4 else {f"{DR3.schema}.gaia_source": [c.split(".", 1)[1] for c in COLUMNS.split(", ")]}
    names = ", ".join(f"'{t}'" for t in required)
    cols = tap_sync(GAIA_TAP, f"SELECT table_name, column_name FROM TAP_SCHEMA.columns WHERE table_name IN ({names})", timeout=120, retries=2)
    return missing_columns(cols, required)


def load(refresh: bool = False, extra_ids=None, rel: Release | None = None) -> pd.DataFrame:
    """Gaia DR3 rows (unique source_ids) for the Tycho-2 and Hipparcos cross-matches, the GCNS stars
    and any further ids (AT-HYG's own Gaia ids), with the parallax zero point in 'parallax_zp'. With
    DR4 (`rel`, default release()) a row takes DR4's values where DR4 measures its parallax more
    precisely (overlay_dr4: dr4_source_id, ref_epoch, DR4's radial velocity)."""
    tyc = fetch_xmatch("tycho2", chunks=48, refresh=refresh)
    hip = fetch_xmatch("hipparcos2", chunks=4, refresh=refresh)
    gcns = fetch_xmatch("gcns", chunks=16, refresh=refresh)
    cols = ["source_id", *NUMERIC]
    parts = [tyc[cols], hip[cols], gcns[cols]]
    if extra_ids is not None:
        known = pd.concat([p["source_id"] for p in parts]).to_numpy(dtype=np.int64)
        missing = np.setdiff1d(np.asarray(extra_ids, dtype=np.int64), known)
        if len(missing):
            parts.append(fetch_ids(missing, refresh=refresh)[cols])
    both = pd.concat(parts, ignore_index=True).drop_duplicates("source_id").reset_index(drop=True)
    both["parallax_zp"] = parallax_zero_point(both)
    log.info("Gaia DR3: %d sources (%d Tycho-2, %d Hipparcos, %d GCNS cross-matches)", len(both), len(tyc), len(hip), len(gcns))
    if (rel or release()) is not DR3:
        both = overlay_dr4(both, core_dr4(load_core(both["source_id"], refresh), both))
    return both


def parallax_zero_point(df: pd.DataFrame) -> np.ndarray:
    """Gaia DR3 parallax zero point (Lindegren et al. 2021) per source; subtract it from the parallax.

    Falls back to the global QSO median of -0.017 mas outside the calibrated range.
    """
    zp = np.full(len(df), -0.017)
    try:
        from zero_point import zpt  # gaiadr3-zeropoint package
    except ImportError:  # pragma: no cover - optional dependency
        log.warning("gaiadr3-zeropoint not installed; using the global -0.017 mas zero point")
        return zp
    zpt.load_tables()
    g = df["phot_g_mean_mag"].to_numpy(float)
    nu = df["nu_eff_used_in_astrometry"].to_numpy(float)
    pc = df["pseudocolour"].to_numpy(float)
    el = df["ecl_lat"].to_numpy(float)
    sol = df["astrometric_params_solved"].to_numpy(float)
    ok = np.isfinite(g) & np.isfinite(el) & np.isin(sol, (31, 95)) & (g > 6) & (g < 21)
    ok &= np.where(sol == 31, (nu > 1.1) & (nu < 1.9), (pc > 1.24) & (pc < 1.72))
    if ok.any():
        import warnings

        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            vals = zpt.get_zpt(g[ok], np.nan_to_num(nu[ok]), np.nan_to_num(pc[ok]), el[ok], sol[ok].astype(int), _warnings=False)
        vals = np.asarray(vals, dtype=float)
        good = np.isfinite(vals)
        idx = np.nonzero(ok)[0]
        zp[idx[good]] = vals[good]
    return zp


def main(argv: list[str] | None = None) -> int:
    """`python -m galmap.sources.gaia check dr4`: is the release in the archive (exit code 0)?"""
    import argparse

    ap = argparse.ArgumentParser(description="Gaia archive helpers")
    sub = ap.add_subparsers(dest="cmd", required=True)
    chk = sub.add_parser("check", help="whether a release's tables and columns are in the archive")
    chk.add_argument("release", nargs="?", default=DR4.key, choices=sorted(RELEASES))
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    rel = RELEASES[args.release]
    try:
        missing = check_release(rel)
    except Exception as err:  # the archive does not answer
        print(f"{rel.label}: the Gaia archive does not answer ({err})")
        return 2
    if not missing:
        print(f"{rel.label}: all tables and columns the pipeline reads are in the archive")
        return 0
    for table, cols in missing.items():
        print(f"{rel.label}: {table} lacks {', '.join(cols)}")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
