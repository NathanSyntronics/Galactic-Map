"""The galaxy build when a source of the galaxies is down or refuses: the galaxies published stay."""

import json

import pytest
import requests

from galmap import galaxies as G


class _Answer:
    def __init__(self, content: bytes):
        self.content = content


def _site(monkeypatch, meta: dict, data: bytes, answers: bytes | None = None) -> list[str]:
    """A site whose data directory holds these galaxies (and HyperLEDA's answers, if given); returns
    the URLs asked for."""
    asked = []

    def request(method, url, **kw):
        asked.append(url)
        if url.endswith("/galaxies.json"):
            return _Answer(json.dumps(meta).encode())
        if url.endswith("/galaxies.bin"):
            return _Answer(data)
        if url.endswith("/nedd_leda.csv.gz") and answers is not None:
            return _Answer(answers)
        raise requests.HTTPError("404 Not Found")

    monkeypatch.setattr(G, "request", request)
    return asked


def _published(count: int = 2) -> tuple[dict, bytes]:
    meta = {"format": G.FORMAT, "version": G.FORMAT_VERSION, "generated": "2026-11-16T12:00:00Z", "count": count, "recordBytes": G.RECORD.size, "data": "galaxies.bin"}
    return meta, bytes(range(G.RECORD.size)) * count


def test_the_published_galaxies_are_kept_unchanged(tmp_path, monkeypatch):
    meta, data = _published()
    asked = _site(monkeypatch, meta, data)
    got = G.keep_published("https://example.org/map/data", tmp_path / "out")
    assert asked[:2] == ["https://example.org/map/data/galaxies.json", "https://example.org/map/data/galaxies.bin"]
    assert got == meta
    assert (tmp_path / "out" / "galaxies.bin").read_bytes() == data
    assert json.loads((tmp_path / "out" / "galaxies.json").read_text()) == meta
    # no HyperLEDA answers published yet: none written
    assert not (tmp_path / "out" / "nedd_leda.csv.gz").exists()


def test_the_published_hyperleda_answers_stay_published(tmp_path, monkeypatch):
    meta, data = _published()
    _site(monkeypatch, meta, data, answers=b"\x1f\x8b-the-answers")
    G.keep_published("https://example.org/data/", tmp_path)
    assert (tmp_path / "nedd_leda.csv.gz").read_bytes() == b"\x1f\x8b-the-answers"


@pytest.mark.parametrize("change", [{"format": "other"}, {"version": G.FORMAT_VERSION + 1}, {"recordBytes": 40}, {"data": "g.bin"}, {"count": 3}])
def test_published_galaxies_of_another_format_are_not_kept(tmp_path, monkeypatch, change):
    meta, data = _published()
    _site(monkeypatch, {**meta, **change}, data)
    with pytest.raises(RuntimeError, match="galaxies published"):
        G.keep_published("https://example.org/data/", tmp_path)
    assert not (tmp_path / "galaxies.bin").exists() and not (tmp_path / "galaxies.json").exists()


def test_a_source_that_refuses_keeps_the_published_galaxies(tmp_path, monkeypatch, capsys):
    def refused(out, refresh):
        raise requests.HTTPError("403 Client Error: Forbidden for url: https://atlas.obs-hp.fr/hyperleda/fG.cgi")

    monkeypatch.setattr(G, "build", refused)
    kept = []
    monkeypatch.setattr(G, "keep_published", lambda url, out: kept.append((url, out)) or {"count": 158881, "generated": "2026-11-16T12:00:00Z"})
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    G.main(["--out", str(tmp_path), "--keep-published", "https://example.org/data/"])
    assert kept == [("https://example.org/data/", tmp_path)]
    out = capsys.readouterr().out
    assert "::warning title=Galaxies kept::a source of the galaxies cannot be reached (403 Client Error" in out
    assert "the 158,881 galaxies published on 2026-11-16T12:00:00Z stay" in out
    # without the option the run stops as before, and so it does for an error of the build itself
    with pytest.raises(requests.HTTPError):
        G.main(["--out", str(tmp_path)])

    def broken(out, refresh):
        raise ValueError("a bug in the build")

    monkeypatch.setattr(G, "build", broken)
    with pytest.raises(ValueError):
        G.main(["--out", str(tmp_path), "--keep-published", "https://example.org/data/"])
    assert len(kept) == 1
