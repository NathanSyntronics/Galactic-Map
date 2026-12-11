"""Prefetch: a source that fails does not stop the others."""

from galmap import prefetch


def test_a_failing_source_does_not_stop_the_others():
    done = []

    def boom():
        raise ConnectionError("server down")

    failed = prefetch.prefetch([("a", lambda: done.append("a")), ("down", boom), ("b", lambda: done.append("b"))])
    assert failed == ["down"]
    assert done == ["a", "b"]


def test_every_source_has_a_step(monkeypatch):
    from galmap.sources import gaia

    monkeypatch.delenv(gaia.RELEASE_ENV, raising=False)
    names = [n for n, _ in prefetch.steps()]
    assert len(names) == len(set(names)) == 27
    assert all(callable(fn) for _, fn in prefetch.steps())
    # (while a build takes Gaia DR3, DR4 is downloaded last, for the switch back)
    monkeypatch.setenv(gaia.RELEASE_ENV, "dr3")
    assert len(prefetch.steps()) == 28 and "DR4" in prefetch.steps()[-1][0]
