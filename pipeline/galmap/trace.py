"""Following given stars through the build: with GALMAP_TRACE_GAIA (Gaia DR3 numbers, separated by
commas) every step logs their rows and the rows within TRACE_ARCSEC of them (duplicates,
companions), to find where a star loses a name or a value. Without the variable nothing is logged."""

from __future__ import annotations

import logging
import os

import numpy as np
import pandas as pd

log = logging.getLogger(__name__)

ENV = "GALMAP_TRACE_GAIA"
#: rows this close to a traced star are logged with it (arcsec, positions as the table gives them)
TRACE_ARCSEC = 10.0
COLUMNS = (
    "gaia", "hip", "hd", "tyc", "plx", "plx_err", "plx_src", "ra", "dec", "epoch", "pmra", "pmdec", "src",
    "census_row", "simbad_main_id", "simbad_match", "simbad_oid", "common_name", "name_rank", "name_en", "desig_cat",
    "desig_str",
)


def ids() -> list[int]:
    """The Gaia DR3 numbers to follow (none without the variable)."""
    return [int(v) for v in os.environ.get(ENV, "").replace(" ", "").split(",") if v.isdigit()]


def _row(s: pd.DataFrame, i: int) -> dict:
    out = {}
    for c in COLUMNS:
        if c in s:
            v = s[c].iloc[i]
            # (plain numbers in the log: 50.3, not np.float64(50.3))
            out[c] = None if v is None or (not isinstance(v, str) and pd.isna(v)) else (v.item() if hasattr(v, "item") else v)
    return out


def rows(s: pd.DataFrame, step: str) -> None:
    """Logs the traced stars' rows of table `s` at a build step."""
    want = ids()
    if not want or "gaia" not in s:
        return
    g = s["gaia"].astype("Int64")
    ra = s["ra"].to_numpy(float) if "ra" in s else None
    dec = s["dec"].to_numpy(float) if "dec" in s else None
    for n in want:
        hit = np.nonzero((g == n).fillna(False).to_numpy())[0]
        if not len(hit):
            log.info("trace %s: Gaia DR3 %d has no row (%d rows)", step, n, len(s))
            continue
        near: set[int] = set()
        if ra is not None and dec is not None:
            for i in hit:
                cosd = np.cos(np.radians(dec[i]))
                d = np.hypot((ra - ra[i]) * cosd, dec - dec[i]) * 3600.0
                near.update(int(k) for k in np.nonzero(d < TRACE_ARCSEC)[0])
        for i in sorted(set(int(k) for k in hit) | near):
            log.info("trace %s: Gaia DR3 %d%s row %d %s", step, n, "" if i in hit else " neighbour", i, _row(s, i))


def note(step: str, what: str, *args) -> None:
    """A free line of the trace (only while stars are traced)."""
    if ids():
        log.info("trace %s: " + what, step, *args)
