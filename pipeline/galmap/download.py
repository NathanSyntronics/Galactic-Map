"""Cached downloads and TAP queries."""

from __future__ import annotations

import hashlib
import io
import logging
import re
import time
from pathlib import Path

import pandas as pd
import requests

log = logging.getLogger(__name__)

USER_AGENT = "GalacticMap/0.1 (https://github.com/nathansyntronics/galactic-map)"
CACHE_DIR = Path(__file__).resolve().parents[1] / "cache"


def session() -> requests.Session:
    s = requests.Session()
    s.headers["User-Agent"] = USER_AGENT
    return s


class SourceError(RuntimeError):
    """A source answered, but not with what was asked for (a TAP error, a checksum mismatch)."""


class QueryRejected(SourceError):
    """A TAP service cannot parse the query: asking again would fail the same way."""


#: a query the service says it cannot parse is asked this often in all before it fails (the Gaia
#: archive gave that answer to valid queries while its database was failing, 10 December 2026),
#: unless the service has answered a query of the same form before: then it is asked again like
#: any query that failed
REJECT_TRIES = 3
#: the forms (_form) of the queries the services have answered in this run
_ANSWERED: set[str] = set()


def _form(query: str) -> str:
    """A query's text without its numbers: the pieces of a range query share it."""
    return re.sub(r"\d+", "#", " ".join(query.split()))


def _rejection(r) -> str | None:
    """The service's message when it cannot parse the query (an answer 400 with "Cannot parse"; the
    Gaia archive also answers 400 now and then to a query it ran a minute before, which a retry fixes)."""
    if getattr(r, "status_code", None) != 400:
        return None
    try:
        text = r.content.decode("utf-8", "replace")
    except Exception:  # noqa: BLE001
        return None
    m = re.search(r"Cannot parse query[^<]*", text)
    return m.group(0)[:500] if m else None


def _said(r) -> str:
    """The first message of a TAP service's error answer (its INFO element), for the log."""
    try:
        text = r.content.decode("utf-8", "replace") if r is not None else ""
    except Exception:  # noqa: BLE001
        return ""
    m = re.search(r"<INFO[^>]*>(.*?)</INFO>", text, re.S)
    return " ".join(m.group(1).split())[:200] if m else ""


#: what a source that is down, overloaded or refusing raises once it has been asked often enough
SOURCE_ERRORS = (requests.RequestException, SourceError)

# a server that does not accept the connection within this time counts as down (and is asked again)
CONNECT_TIMEOUT = 30.0
# longest pause between two attempts
MAX_RETRY_DELAY = 300.0


def fetch(
    url: str,
    dest: Path,
    *,
    sha256: str | None = None,
    refresh: bool = False,
    timeout: float = 600,
    retries: int = 10,
    method: str = "GET",
    data: dict | None = None,
) -> Path:
    """Download url to dest unless it already exists (and matches sha256 if given).

    A server that does not answer is noticed after CONNECT_TIMEOUT s; a failed download is tried
    again after 2, 4, 8, ... s, at most 5 min apart (about half an hour in all: the CDS file
    server refused connections for most of an hour in November 2026)."""
    dest = Path(dest)
    if dest.exists() and not refresh:
        if sha256 is None or _sha256(dest) == sha256:
            return dest
        log.warning("checksum mismatch for %s, downloading again", dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    delay = 2.0
    for attempt in range(retries + 1):
        try:
            log.info("downloading %s", url)
            with session().request(method, url, data=data, stream=True, timeout=(CONNECT_TIMEOUT, timeout)) as r:
                r.raise_for_status()
                with open(tmp, "wb") as fh:
                    for chunk in r.iter_content(1 << 20):
                        fh.write(chunk)
            if sha256 is not None and _sha256(tmp) != sha256:
                raise SourceError(f"checksum mismatch for {url}")
            tmp.replace(dest)
            return dest
        except (requests.RequestException, RuntimeError) as err:
            if attempt == retries:
                raise
            log.warning("download failed (%s), retrying in %.0f s", err, delay)
            time.sleep(delay)
            delay = min(delay * 2, MAX_RETRY_DELAY)
    raise AssertionError("unreachable")


def request(method: str, url: str, *, timeout: float = 600, retries: int = 10, no_retry: tuple[int, ...] = (), **kw) -> requests.Response:
    """An HTTP request that raises on an error status, tried again like fetch (about half an hour
    of pauses in all) when the server is down, overloaded or the connection breaks; an answer with
    a status in `no_retry` (a refusal) is raised at once."""
    delay = 2.0
    for attempt in range(retries + 1):
        try:
            r = session().request(method, url, timeout=(CONNECT_TIMEOUT, timeout), **kw)
            r.raise_for_status()
            return r
        except requests.RequestException as err:
            answer = getattr(err, "response", None)
            if attempt == retries or (answer is not None and answer.status_code in no_retry):
                raise
            log.warning("request to %s failed (%s), retrying in %.0f s", url, err, delay)
            time.sleep(delay)
            delay = min(delay * 2, MAX_RETRY_DELAY)
    raise AssertionError("unreachable")


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def tap_sync(
    endpoint: str,
    query: str,
    *,
    fmt: str = "csv",
    maxrec: int | None = None,
    timeout: float = 600,
    retries: int = 16,
    mirrors: tuple[str, ...] = (),
    no_retry: tuple[int, ...] = (),
) -> pd.DataFrame:
    """Run a synchronous ADQL query against a TAP service and return a DataFrame (CSV transport).

    A failed query is tried again after 3, 6, 12, ... s, at most 5 min apart (about 50 min of
    pauses in all): an overloaded archive (the ESA Gaia archive refused most queries with 503 for
    stretches of half an hour in November 2026) gets time to recover before the build gives up. With `mirrors` the attempts take turns
    between the service and its mirrors (SIMBAD at the CfA when the CDS is down). A query the
    service says it cannot parse fails after REJECT_TRIES such answers (QueryRejected), unless
    the service has answered a query of the same form before; an answer with a status in
    `no_retry` fails at once, as the caller handles it itself (the Gaia archive stops anonymous
    queries after 60 s with 408: gaia._fetch_range asks for smaller pieces instead)."""
    data = {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": fmt, "QUERY": query}
    if maxrec is not None:
        data["MAXREC"] = str(maxrec)
    form = _form(query)
    rejections = 0
    delay = 3.0
    for attempt in range(retries + 1):
        try:
            service = (endpoint, *mirrors)[attempt % (1 + len(mirrors))]
            r = session().post(service.rstrip("/") + "/sync", data=data, timeout=(CONNECT_TIMEOUT, timeout))
            rejected = _rejection(r)
            if rejected:
                rejections += 1
                text = f"TAP query rejected by {service}: {rejected}"
                if rejections >= REJECT_TRIES and form not in _ANSWERED:
                    raise QueryRejected(text)
                raise SourceError(text)  # (asked again below)
            r.raise_for_status()
            text = r.content.decode("utf-8")
            if text.lstrip().startswith("<?xml") or "<VOTABLE" in text[:500]:
                raise SourceError(f"TAP error: {text[:500]}")
            df = pd.read_csv(io.StringIO(text), dtype=str, keep_default_na=False)
            _ANSWERED.add(form)
            return df
        except (requests.RequestException, RuntimeError) as err:
            status = getattr(getattr(err, "response", None), "status_code", None)
            if attempt == retries or status in no_retry or isinstance(err, QueryRejected):
                raise
            said = _said(getattr(err, "response", None))
            log.warning("TAP query to %s failed (%s%s), retrying in %.0f s", service, err, f": {said}" if said else "", delay)
            time.sleep(delay)
            delay = min(delay * 2, MAX_RETRY_DELAY)
    raise AssertionError("unreachable")


def cached_tap(endpoint: str, query: str, dest: Path, *, refresh: bool = False, **kw) -> pd.DataFrame:
    """tap_sync with the result cached as CSV (keyed by the caller-chosen file name)."""
    dest = Path(dest)
    if dest.exists() and not refresh:
        return pd.read_csv(dest, dtype=str, keep_default_na=False)
    df = tap_sync(endpoint, query, **kw)
    dest.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(dest, index=False)
    return df


def exact_int64(s: pd.Series) -> pd.Series:
    """Parse integer strings (e.g. 19-digit Gaia source_ids) exactly into nullable Int64.

    pd.to_numeric silently goes through float64 when values are missing, which corrupts
    integers above 2**53.
    """

    def conv(v):
        if v is None or v is pd.NA or (isinstance(v, float) and v != v):
            return pd.NA
        t = str(v).strip()
        return int(t) if t.lstrip("-").isdigit() else pd.NA

    return pd.Series([conv(v) for v in s], index=s.index, dtype="Int64")
