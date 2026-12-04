"""The Gaia archive's source_id ranges: pieces checked against COUNT(*), short ones asked for again."""

import pandas as pd
import pytest

from galmap.sources import gaia

#: the sources of a fake archive table, by source_id
IDS = list(range(0, 100, 3))


@pytest.fixture
def archive(monkeypatch):
    """A fake archive that cuts every result off after `cap[0]` rows (none: complete)."""
    cap = [None]
    monkeypatch.setattr(gaia, "QUERIES", {"test": "{lo} {hi}"})
    monkeypatch.setattr(gaia, "CHUNK_ROWS", 20)
    monkeypatch.setattr(gaia, "_count", lambda name, lo, hi, rel=gaia.DR3: sum(lo <= i < hi for i in IDS))
    asked = []

    def tap_sync(endpoint, query, **kw):
        lo, hi = map(int, query.split())
        asked.append((lo, hi))
        rows = [str(i) for i in IDS if lo <= i < hi][: cap[0]]
        return pd.DataFrame({"source_id": rows})

    monkeypatch.setattr(gaia, "tap_sync", tap_sync)
    return cap, asked


def test_large_ranges_are_split(archive):
    cap, asked = archive
    df = gaia._fetch_range("test", 0, 100)
    assert sorted(df["source_id"].astype(int)) == IDS
    assert asked == [(0, 50), (50, 100)]  # 34 sources, at most 20 a piece


def test_short_pieces_are_asked_for_again_in_halves(archive, monkeypatch):
    # (the archive cut off pieces of 19,000 rows at 16,385 on 2026-12-04)
    cap, asked = archive
    cap[0] = 5
    monkeypatch.setattr(gaia, "MIN_SPLIT_ROWS", 2)
    df = gaia._fetch_range("test", 0, 100)
    assert sorted(df["source_id"].astype(int)) == IDS
    assert (0, 50) in asked and (0, 25) in asked
    # a piece too small to be halved again that still comes back short stops the build
    monkeypatch.setattr(gaia, "MIN_SPLIT_ROWS", 10)
    with pytest.raises(RuntimeError, match="got 5 sources, expected 9"):
        gaia._fetch_range("test", 0, 100)
