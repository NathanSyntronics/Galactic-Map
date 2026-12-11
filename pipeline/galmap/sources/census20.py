"""The 20 pc census of stars and brown dwarfs (Kirkpatrick et al. 2024, ApJS 271, 55).

Table 4 lists every known object within 20 pc, decomposed hierarchically into systems and
components. Rows are ordered depth-first; the number of leading dashes in DefaultName gives
the depth ("alpha Cen AB & Proxima Cen" > "--alpha Cen AB" > "----alpha Cen A").
We return one row per *leaf* (an individual object or an unresolved multiple), with
missing astrometry inherited from the nearest ancestor, plus the non-leaf rows' Gaia/HIP ids
so that catalogue entries describing an unresolved pair can be replaced by the leaves.
"""

from __future__ import annotations

import logging
import re

import numpy as np
import pandas as pd

from ..download import CACHE_DIR, exact_int64, fetch

log = logging.getLogger(__name__)

URL = "https://exoplanetarchive.ipac.caltech.edu/data/Contributed/20pcCensus/Kirkpatrick2024_20pcCensus_Table4_Parameters.csv"
FILE = CACHE_DIR / "census20" / "Kirkpatrick2024_20pcCensus_Table4_Parameters.csv"

SOURCE_INFO = {
    "key": "census20",
    "title": "The 20 pc census of stars and brown dwarfs",
    "citation": "Kirkpatrick J. D. et al. 2024, ApJS 271, 55 (doi:10.3847/1538-4365/ad24e2); "
    "machine-readable table via the NASA Exoplanet Archive.",
    "url": "https://exoplanetarchive.ipac.caltech.edu/docs/20pcCensus.html",
    "license": "Published table (AAS); cite the paper",
}

# catalogue-designation columns that may serve as names (in display priority order)
NAME_COLUMNS = [
    "Wolf", "Ross", "L", "LP", "Giclas", "LHS", "LFT", "LTT", "NLTT", "LSPM", "SCR", "UPM", "APMPM", "LEHPM",
    "WT", "SIPS", "PM ", "PM J", "WD", "LAWD", "EGGR", "BD", "CD", "CPD", "2MASS", "WISE", "Karmn",
]


def _num(s: pd.Series) -> pd.Series:
    v = pd.to_numeric(s.str.strip().replace("", np.nan), errors="coerce")
    # -999 marks a missing value (only exactly that: proper motions can be below -998 mas/yr)
    return v.where(v != -999.0)


def _prefixed_int(s: pd.Series, prefix: str) -> pd.Series:
    out = s.str.extract(rf"^{prefix}\s*(\d+)\s*$")[0]
    return exact_int64(out)


def _sexagesimal(ra: pd.Series, dec: pd.Series) -> tuple[np.ndarray, np.ndarray]:
    """'00 09 10.68518', '59 08 59.2120' -> degrees (NaN if unparsable)."""

    def parse(v: str, hours: bool) -> float:
        parts = v.replace("=", "").strip().split()
        if len(parts) != 3:
            return np.nan
        try:
            sign = -1.0 if parts[0].startswith("-") else 1.0
            d, m, sec = abs(float(parts[0])), float(parts[1]), float(parts[2])
        except ValueError:
            return np.nan
        val = sign * (d + m / 60 + sec / 3600)
        return val * 15.0 if hours else val

    return (
        np.array([parse(v, True) for v in ra], dtype=float),
        np.array([parse(v, False) for v in dec], dtype=float),
    )


# For objects without a measured parallax the census notes often give an estimate:
# "Expected parallax is 64.2 mas", "Estimates are distance 17.6 pc", "d~19.9 pc", "at ~20 pc".
_EST_PLX = re.compile(r"[Ee]xpected parallax is (?:>=|≥|~)?\s*([\d.]+) mas")
_EST_DIST = re.compile(r"(?:\bd\s*~\s*|[Dd]istance(?: estimate)?(?: for [^.;()]*?)?(?: is)?\s+~?|\bat\s*~\s*)(\d+(?:\.\d+)?)\s*pc")
EST_REL_ERR = 0.15  # typical uncertainty of the spectrophotometric distances


def estimated_parallax(note: str) -> float:
    """Parallax (mas) implied by an estimate in the census notes, or NaN."""
    if not isinstance(note, str):
        return np.nan
    m = _EST_PLX.search(note)
    if m:
        return float(m.group(1))
    m = _EST_DIST.search(note)
    if m and 1.0 < float(m.group(1)) < 40.0:
        return 1000.0 / float(m.group(1))
    return np.nan


def _inherit(df: pd.DataFrame, parent: np.ndarray, cols: list[str]) -> None:
    """Rows lacking cols[0] take all of cols from their nearest ancestor that has it."""
    key = cols[0]
    vals = {c: df[c].to_numpy(dtype=float).copy() for c in cols}
    for i in range(len(df)):
        if np.isnan(vals[key][i]):
            p = parent[i]
            while p >= 0 and np.isnan(vals[key][p]):
                p = parent[p]
            if p >= 0:
                for c in cols:
                    vals[c][i] = vals[c][p]
    for c in cols:
        df[c] = vals[c]


def gaia_ids(refresh: bool = False) -> np.ndarray:
    """The Gaia (E)DR3 numbers the census gives (so that the Gaia download includes them)."""
    raw = pd.read_csv(fetch(URL, FILE, refresh=refresh), dtype=str, keep_default_na=False, encoding="utf-8", usecols=["Gaia"])
    return _prefixed_int(raw["Gaia"], r"Gaia [DE]*R\d").dropna().astype("int64").to_numpy()


#: the Gaia rows a build hands to load (`gaia`): those of the census's Gaia numbers and of the stars
#: with a larger parallax than this (mas; about 33 pc), among which load finds objects by position
NEAR_PLX = 30.0
#: a census row without a Gaia number takes the values of the Gaia DR4 star within this distance
#: (arcsec, at DR4's epoch) whose parallax agrees with its own (within 15 % + 3 mas, or 4 sigma)
DR4_MATCH_ARCSEC = 3.0


def _take_gaia_dr4(df: pd.DataFrame, raw: pd.DataFrame, gaia: pd.DataFrame | None) -> None:
    """Census rows take Gaia DR4's values where DR4 measures their parallax more precisely: the census
    took most of its parallaxes from Gaia EDR3 or DR2 (column PlxPMRef). `gaia`: Gaia rows with DR4's
    values (dr4_source_id; gaia.overlay_dr4's and gaia.load_near's) of the census's Gaia numbers and
    of the stars around it. In turn:

    1. a row with a Gaia number takes its DR4 star's position, parallax and proper motion;
    2. a row with its own parallax but no Gaia number (Hipparcos, ground-based or Gaia DR2 values
       without a number) those of the DR4 star at its position (DR4_MATCH_ARCSEC, a parallax that
       agrees; of several the most precise; no star a Gaia number of the census names);
    3. a row whose parallax the census adopted from another row of its system (PlxPMRef marked "*",
       the same parallax and error) the DR4 parallax that row took.

    Both errors are inflated by the RUWE (the census's by its own, where its parallax is Gaia's), and
    DR4's parallax is corrected for its bias. Such rows are marked (gaia_dr4); every row gets Gaia's
    radial velocity, DR4's where it has one, else the census's (DR3's), as rv."""
    n = len(df)
    df["gaia_dr4"] = False
    rv = _num(raw["Gaia_RV"]).to_numpy(float).copy() if "Gaia_RV" in raw else np.full(n, np.nan)
    if gaia is None or "dr4_source_id" not in gaia or not len(gaia):
        df["rv"] = rv
        return
    from ..coords import propagate, unit_vectors

    d4 = pd.to_numeric(gaia["dr4_source_id"], errors="coerce").fillna(-1).to_numpy(np.int64)
    g = gaia[d4 >= 0].drop_duplicates("dr4_source_id").reset_index(drop=True)
    plx4 = g["parallax"].to_numpy(float) - np.nan_to_num(g["parallax_zp"].to_numpy(float))
    err4 = g["parallax_error"].to_numpy(float) * np.maximum(1.0, np.nan_to_num(g["ruwe"].to_numpy(float), nan=1.0))
    usable = np.isfinite(plx4) & (plx4 > 0) & np.isfinite(err4) & (err4 > 0)
    ref = raw["PlxPMRef"].str.strip() if "PlxPMRef" in raw else pd.Series("", index=raw.index)
    ruwe_c = _num(raw["RUWE"]).to_numpy(float) if "RUWE" in raw else np.full(n, np.nan)
    plx_c, err_c0 = df["plx"].to_numpy(float).copy(), df["plx_err"].to_numpy(float).copy()
    err_c = err_c0 * np.where(ref.str.startswith("Gaia").to_numpy(bool), np.maximum(1.0, np.nan_to_num(ruwe_c, nan=1.0)), 1.0)
    took = np.full(n, -1)  # the row of g whose values a census row took

    # 1. by Gaia number
    gid = df["gaia"]
    pos = pd.Series(np.arange(len(g)), index=g["source_id"].to_numpy(np.int64))
    pos = pos[(pos.index >= 0) & ~pos.index.duplicated()]
    idx = np.nonzero((gid.notna() & gid.isin(pos.index)).to_numpy(bool))[0]
    j = pos.loc[gid.iloc[idx].astype("int64").to_numpy()].to_numpy()
    better = usable[j] & ~(np.isfinite(err_c[idx]) & (err_c[idx] <= err4[j]))
    took[idx[better]] = j[better]
    by_number = int(better.sum())

    # 2. by position: rows with their own parallax (not adopted) and coordinates but no Gaia number
    named = np.isin(g["source_id"].to_numpy(np.int64), gid.dropna().astype("int64").to_numpy())
    cand = np.nonzero(gid.isna().to_numpy() & ~ref.str.endswith("*").to_numpy(bool) & np.isfinite(plx_c)
                      & df["ra"].notna().to_numpy() & df["dec"].notna().to_numpy())[0]
    free = np.nonzero(usable & ~named)[0]
    by_position = 0
    if len(cand) and len(free):
        from scipy.spatial import cKDTree

        ep4 = np.nan_to_num(g["ref_epoch"].to_numpy(float), nan=2017.5)
        gra, gdec = propagate(g["ra"].to_numpy(float)[free], g["dec"].to_numpy(float)[free], g["pmra"].to_numpy(float)[free],
                              g["pmdec"].to_numpy(float)[free], 2017.5 - ep4[free])
        cra, cdec = propagate(df["ra"].to_numpy(float)[cand], df["dec"].to_numpy(float)[cand], df["pmra"].to_numpy(float)[cand],
                              df["pmdec"].to_numpy(float)[cand], 2017.5 - df["epoch"].fillna(2000.0).to_numpy(float)[cand])
        cu, gu = unit_vectors(cra, cdec), unit_vectors(gra, gdec)
        near = cKDTree(gu).query_ball_point(cu, r=np.radians(DR4_MATCH_ARCSEC / 3600.0))
        pairs = []
        for k, i in enumerate(cand):
            best = None
            for m in near[k]:
                jj = free[m]
                tol = max(0.15 * plx_c[i] + 3.0, 4.0 * np.hypot(err4[jj], np.nan_to_num(err_c[i], nan=0.0)))
                if abs(plx4[jj] - plx_c[i]) <= tol and (best is None or err4[jj] < err4[best[1]]):
                    best = (float(np.linalg.norm(cu[k] - gu[m])), jj)
            if best is not None and not (np.isfinite(err_c[i]) and err_c[i] <= err4[best[1]]):
                pairs.append((best[0], int(i), best[1]))
        used: set[int] = set()
        for _, i, jj in sorted(pairs):
            if jj not in used:
                used.add(jj)
                took[i] = jj
                by_position += 1

    rows = np.nonzero(took >= 0)[0]
    sub = g.iloc[took[rows]]
    for col, vals in (("ra", sub["ra"]), ("dec", sub["dec"]), ("epoch", sub["ref_epoch"].fillna(2017.5)), ("plx", plx4[took[rows]]),
                      ("plx_err", err4[took[rows]]), ("pmra", sub["pmra"]), ("pmdec", sub["pmdec"])):
        arr = df[col].to_numpy(float).copy()
        arr[rows] = np.asarray(vals, float)
        df[col] = arr
    if "radial_velocity" in sub:
        rv4 = sub["radial_velocity"].to_numpy(float)
        rv[rows] = np.where(np.isfinite(rv4), rv4, rv[rows])
    flag = np.zeros(n, bool)
    flag[rows] = True

    # 3. parallaxes the census adopted from another row of the system follow that row
    copies = 0
    system = df["system_row"].to_numpy()
    src_key = {}
    for i in rows:
        src_key.setdefault((system[i], plx_c[i], err_c0[i]), i)
    p, e = df["plx"].to_numpy(float).copy(), df["plx_err"].to_numpy(float).copy()
    for i in np.nonzero(ref.str.endswith("*").to_numpy(bool) & ~flag & np.isfinite(plx_c))[0]:
        k = src_key.get((system[i], plx_c[i], err_c0[i]))
        if k is not None:
            p[i], e[i], flag[i] = p[k], e[k], True
            copies += 1
    df["plx"], df["plx_err"], df["gaia_dr4"], df["rv"] = p, e, flag, rv
    log.info("20 pc census: Gaia DR4's values (more precise than the census's) for %d objects by their Gaia number, %d by "
             "their position, %d parallaxes adopted from those", by_number, by_position, copies)


def load(refresh: bool = False, gaia: pd.DataFrame | None = None) -> pd.DataFrame:
    """The census, one row per census row (systems and their components), its values Gaia DR4's where
    DR4 measures a star more precisely (`gaia`: the rows of gaia.load with DR4's values, see
    _take_gaia_dr4); components of tight systems at one common distance."""
    path = fetch(URL, FILE, refresh=refresh)
    raw = pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8")
    raw = raw[raw["DefaultName"].str.strip() != ""].reset_index(drop=True)
    dashes = raw["DefaultName"].str.extract(r"^(-*)")[0].str.len().to_numpy()
    depth = dashes // 2
    n = len(raw)
    is_leaf = np.ones(n, bool)
    is_leaf[:-1] = depth[1:] <= depth[:-1]
    # parent index of every row (depth-first order)
    parent = np.full(n, -1)
    stack: list[int] = []
    for i in range(n):
        while stack and depth[stack[-1]] >= depth[i]:
            stack.pop()
        parent[i] = stack[-1] if stack else -1
        stack.append(i)
    root = np.arange(n)
    for i in range(n):
        r = i
        while parent[r] >= 0:
            r = parent[r]
        root[i] = r

    df = pd.DataFrame(
        {
            "census_row": np.arange(n),
            "census_name": raw["DefaultName"].str.lstrip("-").str.strip(),
            "depth": depth,
            "is_leaf": is_leaf,
            "parent_row": parent,
            "system_row": root,
            "n_comps_row": pd.to_numeric(raw["#CompsOnThisRow"], errors="coerce"),
            "common_name": raw["CommonName"].str.strip().replace("", pd.NA),
            "bayer_flamsteed": raw["Bayer/Flamsteed"].str.strip().replace("", pd.NA),
            "gaia": _prefixed_int(raw["Gaia"], r"Gaia [DE]*R\d"),
            "hip": _prefixed_int(raw["HIP"], "HIP"),
            "hd_name": raw["HD"].str.strip().replace("", pd.NA),
            "hr_name": raw["HR"].str.strip().replace("", pd.NA),
            "gj": raw["GJ"].str.strip().replace("", pd.NA),
            "var_name": raw["V*"].str.strip().replace("", pd.NA),
            "tyc": raw["TYC"].str.replace("TYC", "").str.strip().replace("", pd.NA),
            "ra": _num(raw["RA (deg)"]),
            "dec": _num(raw["Dec (deg)"]),
            "epoch": _num(raw["Epoch"]),
            "plx": _num(raw["Parallax (mas)"]),
            "plx_err": _num(raw["Parallax_unc (mas)"]),
            "pmra": _num(raw["PMRA (mas/yr)"]),
            "pmdec": _num(raw["PMDec (mas/yr)"]),
            "spt_opt": raw["SpecTypeOpt"].str.strip().replace("", pd.NA),
            "spt_nir": raw["SpecTypeNIR"].str.strip().replace("", pd.NA),
            "teff": _num(raw["Teff (K)"]),
            "mass": _num(raw["AdoptedInitialMass (Msun)"]),
            "wd_name": raw["WD"].str.strip().replace("", pd.NA),
            "gmag": _num(raw["G (mag)"]),
            "bp": _num(raw["G_BP (mag)"]),
            "rp": _num(raw["G_RP (mag)"]),
            "jmag": _num(raw["J2MASS (mag)"]).fillna(_num(raw["JMKO (mag)"])),
            "n_planets": _num(raw["#Planets"]),
        }
    )
    # decimal coordinates are missing for many rows; fall back to the sexagesimal columns
    sra, sdec = _sexagesimal(raw["SexagesimalRA"], raw["SexagesimalDec"])
    missing = df["ra"].isna().to_numpy()
    df.loc[missing, "ra"] = sra[missing]
    df.loc[missing, "dec"] = sdec[missing]
    df.loc[missing & df["epoch"].isna().to_numpy(), "epoch"] = 2000.0
    # (before the components inherit their systems' values and tight systems share one distance)
    _take_gaia_dr4(df, raw, gaia)

    # other catalogue names as a list
    names = []
    for i in range(n):
        lst = []
        for c in NAME_COLUMNS:
            v = raw.at[i, c].strip() if c in raw else ""
            if v:
                lst.extend(x.strip() for x in v.split("|") if x.strip())
        names.append(lst)
    df["catalog_names"] = names

    # inherit astrometry from the nearest ancestor that has it
    df["plx_estimated"] = 0.0
    _inherit(df, parent, ["ra", "dec", "epoch", "pmra", "pmdec"])
    est = raw["GeneralNotes"].map(estimated_parallax).to_numpy(float) if "GeneralNotes" in raw else np.full(n, np.nan)
    # a trigonometric parallax that is unusable ("poorly constrained") gives way to the estimate
    p0, e0 = df["plx"].to_numpy(float), df["plx_err"].to_numpy(float)
    poor = np.isfinite(p0) & ((p0 <= 0) | (e0 / np.where(p0 > 0, p0, 1.0) > 0.5)) & np.isfinite(est)
    df.loc[poor, "plx"] = est[poor]
    df.loc[poor, "plx_err"] = EST_REL_ERR * est[poor]
    df.loc[poor, "plx_estimated"] = 1.0
    own_plx = df["plx"].notna().to_numpy().copy()
    _inherit(df, parent, ["plx", "plx_err", "plx_estimated"])
    # still no parallax: use the estimate from the notes (and pass it on to the components)
    use = np.isnan(df["plx"].to_numpy(float)) & np.isfinite(est)
    df.loc[use, "plx"] = est[use]
    df.loc[use, "plx_err"] = EST_REL_ERR * est[use]
    df.loc[use, "plx_estimated"] = 1.0
    own_plx |= use
    _inherit(df, parent, ["plx", "plx_err", "plx_estimated"])
    df["plx_estimated"] = df["plx_estimated"] > 0
    _unify_tight_systems(df, parent, own_plx)
    log.info("20 pc census: %d objects placed by an estimated distance", int((df["plx_estimated"] & df["is_leaf"]).sum()))

    _propagate_to_primary_leaf(df, parent)

    sun = df["census_name"].eq("Sun")
    df = df[~sun].copy()
    df["system_size"] = df.groupby("system_row")["is_leaf"].transform("sum")
    df["bp_rp"] = df["bp"] - df["rp"]
    spt = df["spt_nir"].fillna(df["spt_opt"])
    # optical types are preferred for stars, near-infrared types for L/T/Y dwarfs
    spt = np.where(df["spt_opt"].notna() & ~df["spt_opt"].fillna("").str.match(r"^\s*[LTY]"), df["spt_opt"], spt)
    df["spect"] = pd.Series(spt, index=df.index).replace("", pd.NA)
    bd_type = df["spect"].fillna("").str.match(r"^\s*(sd|esd|d)?[LTY]\d")
    df["brown_dwarf"] = bd_type | (df["spect"].isna() & (df["teff"] < 2200))
    df["white_dwarf"] = df["wd_name"].notna() | df["spect"].fillna("").str.match(r"^\s*D[ABOQZCX]")
    log.info(
        "20 pc census: %d rows, %d leaves, %d brown dwarfs, %d white dwarfs",
        len(df), int(df["is_leaf"].sum()), int((df["brown_dwarf"] & df["is_leaf"]).sum()), int((df["white_dwarf"] & df["is_leaf"]).sum()),
    )
    return df.reset_index(drop=True)


def _leaf_component(name: str) -> str | None:
    m = re.search(r"\s([A-H][a-c]?)$", name)
    return m.group(1) if m else None


def _propagate_to_primary_leaf(df: pd.DataFrame, parent: np.ndarray) -> None:
    """Names and HIP numbers given only on a system row ("alpha CMi AB": Procyon (A), * alf CMi,
    HIP 37279) are moved to the component they belong to: the one named in a "(A)"-style marker,
    otherwise the first (primary) leaf below the system row."""
    n = len(df)
    children: dict[int, list[int]] = {}
    for i in range(n):
        if parent[i] >= 0:
            children.setdefault(int(parent[i]), []).append(i)

    def leaves_below(i: int) -> list[int]:
        out, stack = [], [i]
        while stack:
            k = stack.pop()
            ch = children.get(k)
            if not ch:
                out.append(k)
            else:
                stack.extend(reversed(ch))
        return out

    is_leaf = df["is_leaf"].to_numpy()
    moved = 0
    for i in np.nonzero(~is_leaf)[0]:
        leaves = leaves_below(int(i))
        if not leaves:
            continue
        cn = df.at[i, "common_name"]
        target = leaves[0]
        if isinstance(cn, str):
            m = re.search(r"\(([A-H][a-c]?)\)\s*$", cn)
            if m:
                for lf in leaves:
                    if _leaf_component(df.at[lf, "census_name"]) == m.group(1):
                        target = lf
                        break
        for col in ("common_name", "bayer_flamsteed", "var_name", "hd_name", "hr_name"):
            v = df.at[i, col]
            if isinstance(v, str) and not isinstance(df.at[target, col], str):
                df.at[target, col] = v
                moved += 1
        h = df.at[i, "hip"]
        if pd.notna(h) and pd.isna(df.at[target, "hip"]) and not (df["hip"] == h).fillna(False).to_numpy(bool)[leaves].any():
            df.at[target, "hip"] = h
    log.debug("census: %d system-level names moved to components", moved)


TIGHT_SYSTEM_AU = 2000.0


def _unify_tight_systems(df: pd.DataFrame, parent: np.ndarray, own_plx: np.ndarray) -> None:
    """Components of a tight system (all leaves within TIGHT_SYSTEM_AU in projection) are placed at
    one common distance. Their individual parallaxes are often perturbed by the orbital motion or
    mix Hipparcos and Gaia values, which would put components a few au apart light-years apart in
    depth (Wolf 424 A/B: 231.1 vs 223.5 mas). The common value is the error-weighted mean when the
    measured parallaxes agree, otherwise the system row's own measurement or the most precise one."""
    n = len(df)
    children: dict[int, list[int]] = {}
    for i in range(n):
        if parent[i] >= 0:
            children.setdefault(int(parent[i]), []).append(i)
    is_leaf = df["is_leaf"].to_numpy()
    ra, dec = df["ra"].to_numpy(float), df["dec"].to_numpy(float)
    plx, err = df["plx"].to_numpy(float).copy(), df["plx_err"].to_numpy(float).copy()
    est = df["plx_estimated"].to_numpy(bool).copy()

    def leaves_below(i: int) -> list[int]:
        out, stack = [], [i]
        while stack:
            k = stack.pop()
            ch = children.get(k)
            if not ch:
                out.append(k)
            else:
                stack.extend(ch)
        return out

    unified = 0

    def visit(i: int) -> None:
        nonlocal unified
        leaves = [k for k in leaves_below(i) if is_leaf[k]]
        if len(leaves) >= 2 and np.isfinite(ra[leaves]).all():
            u = np.stack([np.cos(np.radians(dec[leaves])) * np.cos(np.radians(ra[leaves])),
                          np.cos(np.radians(dec[leaves])) * np.sin(np.radians(ra[leaves])),
                          np.sin(np.radians(dec[leaves]))], axis=1)
            sep = np.degrees(np.arccos(np.clip(u @ u.T, -1, 1))).max() * 3600.0
            p_med = np.nanmedian(plx[leaves])
            if np.isfinite(p_med) and p_med > 0 and sep * 1000.0 / p_med < TIGHT_SYSTEM_AU:
                meas = [k for k in leaves if own_plx[k] and not est[k] and np.isfinite(err[k]) and err[k] > 0]
                if meas:
                    p, e = plx[meas], err[meas]
                    w = 1.0 / e**2
                    mean = float((w * p).sum() / w.sum())
                    chi2 = float((((p - mean) / e) ** 2).sum()) / max(len(meas) - 1, 1)
                    if chi2 <= 4.0:
                        val, verr = mean, float(1.0 / np.sqrt(w.sum()))
                    elif own_plx[i] and np.isfinite(plx[i]) and np.isfinite(err[i]):
                        val, verr = plx[i], err[i]
                    else:
                        k = meas[int(np.argmin(e))]
                        val, verr = plx[k], err[k]
                    changed = [k for k in leaves if plx[k] != val]
                    plx[leaves], err[leaves], est[leaves] = val, verr, False
                    unified += len(changed)
                return
        for c in children.get(i, []):
            visit(c)

    for i in np.nonzero(parent < 0)[0]:
        visit(int(i))
    df["plx"], df["plx_err"], df["plx_estimated"] = plx, err, est
    log.info("20 pc census: %d components of tight systems moved to their system's common distance", unified)


def strip_component_note(name: str | None) -> str | None:
    """'Rigil Kentaurus (A)' -> 'Rigil Kentaurus'."""
    if not isinstance(name, str):
        return None
    return re.sub(r"\s*\([A-Za-z]{1,3}\)\s*$", "", name).strip() or None
