"""galmap.trace: the stars in GALMAP_TRACE_GAIA are logged with their neighbours; nothing without it."""

import logging

import pandas as pd

from galmap import trace


def _table():
    return pd.DataFrame({
        "gaia": pd.array([11, 12, 13], dtype="Int64"),
        "ra": [10.0, 10.0 + 2 / 3600, 20.0],
        "dec": [5.0, 5.0, 5.0],
        "plx": [50.3, 3.0, 1.0],
    })


def test_traced_rows_and_neighbours_are_logged(monkeypatch, caplog):
    monkeypatch.setenv(trace.ENV, "11, 99")
    with caplog.at_level(logging.INFO, logger="galmap.trace"):
        trace.rows(_table(), "step")
    text = caplog.text
    assert "trace step: Gaia DR3 11 row 0" in text and "'plx': 50.3" in text
    # the row 2" away is logged as its neighbour, the one 10 deg away not
    assert "Gaia DR3 11 neighbour row 1" in text and "row 2" not in text
    assert "Gaia DR3 99 has no row" in text


def test_nothing_without_the_variable(monkeypatch, caplog):
    monkeypatch.delenv(trace.ENV, raising=False)
    with caplog.at_level(logging.INFO, logger="galmap.trace"):
        trace.rows(_table(), "step")
        trace.note("step", "x %d", 1)
    assert caplog.text == ""
