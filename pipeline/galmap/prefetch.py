"""Downloads every catalogue into the cache, each on its own (docs/README "Deployment").

The website workflow runs this before the build: a server that is down does not stop the others,
whatever arrives is cached (the workflow saves the cache also when the build fails), and the next
run fetches only what is still missing. The build itself still stops on any missing source.

    cd pipeline && python -m galmap.prefetch
"""

from __future__ import annotations

import gc
import logging
import time
from typing import Callable

import numpy as np

log = logging.getLogger(__name__)


def steps() -> list[tuple[str, Callable[[], object]]]:
    from . import binaries, ephemeris, galaxies, moons, nedd, planets, probes, satellites
    from .sources import athyg, census20, gaia, gcns, hyg, iau, simbad, wikidata

    def gaia_core(rel=None) -> None:
        # the cross-matches and the stars AT-HYG names by Gaia id, as the build asks for them (with
        # DR4: and DR4's values of them)
        a = athyg.load()
        ids = np.union1d(a["gaia"].dropna().astype("int64").to_numpy(), census20.gaia_ids())
        gaia.load(extra_ids=ids, rel=rel)

    def gaia_dr4() -> None:
        # (all of DR4, for a switch back from DR3)
        gaia.load_precise(rel=gaia.DR4)
        gaia.load_field(rel=gaia.DR4)
        gaia_core(gaia.DR4)

    dr4 = gaia.release() is gaia.DR4
    return [
        ("AT-HYG", athyg.load),
        ("Gaia DR3 cross-matches and their DR4 values (ESA)" if dr4 else "Gaia DR3 cross-matches (ESA)", gaia_core),
        ("Gaia DR4 within 200 pc (ESA)" if dr4 else "Gaia DR3 field 100-200 pc (ESA)", gaia.load_field),
        (f"{gaia.release().label} beyond 200 pc, parallaxes better than 1 % (ESA)", gaia.load_precise),
        ("Hipparcos 2007 (ESA)", gaia.load_hipparcos),
        ("HYG", hyg.load),
        ("GCNS (CDS)", gcns.load),
        ("20 pc census (NASA)", census20.load),
        ("SIMBAD (CDS)", simbad.load),
        ("SIMBAD double-star numbers (CDS)", simbad.load_wds),
        ("ORB6 (GSU)", binaries.load),
        ("Wikidata stars", wikidata.load),
        ("IAU names", iau.load),
        ("NASA Exoplanet Archive", planets.load),
        ("Moons (JPL)", moons.load),
        ("Planetary ephemeris DE440 (JPL / NAIF)", ephemeris.load),
        # (some 450 moons the first time, about half an hour; then from the cache)
        ("Moons' ephemerides (JPL Horizons)", satellites.load),
        ("Cosmicflows-4", galaxies.load_cf4),
        ("UNGC", galaxies.load_ungc),
        ("LVDB", galaxies.load_lvdb),
        ("2MASS XSC (IRSA)", galaxies.load_xsc),
        ("Wikidata galaxies", galaxies.load_wikidata),
        # (the names resolved by HyperLEDA are cached: a later run asks only for what is missing)
        ("NED-D and HyperLEDA", nedd.galaxies),
    ] + [(f"{name} (JPL Horizons)", lambda k=key, i=pid, a=start, b=stop: probes.fetch(k, i, a, b)) for key, pid, name, _, start, stop in probes.PROBES] + (
        # Gaia DR4 while a build takes DR3: its first download (hours) goes on in the background of
        # the next runs, last, until the deadline (gaia.DEADLINE_ENV)
        [] if dr4 else [("Gaia DR4, for the switch (ESA)", gaia_dr4)]
    )


def prefetch(todo: list[tuple[str, Callable[[], object]]] | None = None) -> list[str]:
    """Runs every download step; returns the names of those that failed (logged, not raised)."""
    failed = []
    for name, fn in todo if todo is not None else steps():
        t0 = time.time()
        try:
            fn()
            log.info("prefetch %s: ok (%.0f s)", name, time.time() - t0)
        except Exception as err:  # noqa: BLE001 - any failure: the next run tries again
            failed.append(name)
            log.warning("prefetch %s: FAILED after %.0f s (%s)", name, time.time() - t0, err)
        gc.collect()
    return failed


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    failed = prefetch()
    if failed:
        log.warning("prefetch: %d source(s) not available now: %s", len(failed), ", ".join(failed))
    else:
        log.info("prefetch: all sources cached")


if __name__ == "__main__":
    main()
