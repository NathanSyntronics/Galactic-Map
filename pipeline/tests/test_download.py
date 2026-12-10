"""TAP queries: an overloaded archive (503) is asked again, with growing pauses."""

import pytest
import requests

from galmap import download


class _Resp:
    def __init__(self, status: int, text: str = ""):
        self.status_code = status
        self.content = text.encode()

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(f"{self.status_code} Server Error", response=self)


class _Session:
    def __init__(self, answers):
        self.answers = list(answers)
        self.calls = 0

    def post(self, *a, **kw):
        self.calls += 1
        return self.answers.pop(0)


def test_retries_until_the_archive_answers(monkeypatch):
    s = _Session([_Resp(503)] * 5 + [_Resp(200, "n\n42\n")])
    pauses = []
    monkeypatch.setattr(download, "session", lambda: s)
    monkeypatch.setattr(download.time, "sleep", pauses.append)
    df = download.tap_sync("https://example.org/tap", "SELECT 1")
    assert df["n"].iloc[0] == "42"
    assert s.calls == 6
    assert pauses == [3, 6, 12, 24, 48]


def test_pauses_are_capped_and_the_last_error_is_raised(monkeypatch):
    s = _Session([_Resp(503)] * 17)
    pauses = []
    monkeypatch.setattr(download, "session", lambda: s)
    monkeypatch.setattr(download.time, "sleep", pauses.append)
    with pytest.raises(requests.HTTPError):
        download.tap_sync("https://example.org/tap", "SELECT 1")
    assert s.calls == 17
    assert max(pauses) == download.MAX_RETRY_DELAY
    # rides out an outage of about 50 minutes, well within the job's 6 hours
    assert 45 * 60 < sum(pauses) < 55 * 60


class _ReqSession(_Session):
    def request(self, method, url, **kw):
        self.kw = kw
        return self.post()


def test_plain_requests_are_tried_again_and_notice_a_dead_server_quickly(monkeypatch):
    s = _ReqSession([_Resp(503), _Resp(502), _Resp(200, "ok")])
    pauses = []
    monkeypatch.setattr(download, "session", lambda: s)
    monkeypatch.setattr(download.time, "sleep", pauses.append)
    r = download.request("GET", "https://example.org/x", timeout=300)
    assert r.content == b"ok"
    assert pauses == [2, 4]
    # connection and read time limits: a server that does not answer is noticed after 30 s
    assert s.kw["timeout"] == (download.CONNECT_TIMEOUT, 300)


def test_tap_queries_take_turns_with_a_mirror(monkeypatch):
    urls = []

    class S(_Session):
        def post(self, url, **kw):
            urls.append(url)
            return super().post()

    s = S([_Resp(503), _Resp(200, "n\n7\n")])
    monkeypatch.setattr(download, "session", lambda: s)
    monkeypatch.setattr(download.time, "sleep", lambda _: None)
    df = download.tap_sync("https://main.example/tap", "SELECT 1", mirrors=("https://mirror.example/tap",))
    assert df["n"].iloc[0] == "7"
    assert urls == ["https://main.example/tap/sync", "https://mirror.example/tap/sync"]


class _Refusal(_Resp):
    def raise_for_status(self):
        raise requests.HTTPError(f"{self.status_code} Client Error", response=self)


def test_a_refusal_is_raised_at_once(monkeypatch):
    s = _ReqSession([_Refusal(403)])
    pauses = []
    monkeypatch.setattr(download, "session", lambda: s)
    monkeypatch.setattr(download.time, "sleep", pauses.append)
    with pytest.raises(requests.HTTPError):
        download.request("POST", "https://example.org/x", no_retry=(403,))
    assert s.calls == 1 and pauses == []
    # other statuses are asked again as before
    s = _ReqSession([_Refusal(503), _Resp(200, "ok")])
    monkeypatch.setattr(download, "session", lambda: s)
    assert download.request("POST", "https://example.org/x", no_retry=(403,)).content == b"ok"
    assert pauses == [2]


def test_a_query_the_service_cannot_parse_is_asked_only_a_few_times(monkeypatch):
    parse = "<INFO>Cannot parse query 'SELECT CASE WHEN' for job 'x': Encountered WHEN</INFO>"
    s = _Session([_Resp(400, parse)] * download.REJECT_TRIES + [_Resp(200, "n\n1\n")])
    pauses = []
    monkeypatch.setattr(download, "_ANSWERED", set())
    monkeypatch.setattr(download, "session", lambda: s)
    monkeypatch.setattr(download.time, "sleep", pauses.append)
    with pytest.raises(download.QueryRejected, match="Cannot parse query"):
        download.tap_sync("https://example.org/tap", "SELECT CASE WHEN")
    assert s.calls == download.REJECT_TRIES and sum(pauses) < 30
    # the same answer to a query of a form the service has answered before (another piece of a
    # range) is a passing fault of the service: asked again (the Gaia archive, 10 December 2026)
    s = _Session([_Resp(200, "n\n1\n")] + [_Resp(400, parse)] * 5 + [_Resp(200, "n\n2\n")])
    monkeypatch.setattr(download, "session", lambda: s)
    assert download.tap_sync("https://example.org/tap", "SELECT n FROM t WHERE id BETWEEN 1 AND 20")["n"].iloc[0] == "1"
    assert download.tap_sync("https://example.org/tap", "SELECT n FROM t\nWHERE id BETWEEN 21 AND 40")["n"].iloc[0] == "2"
    assert s.calls == 7
    # any other answer 400 is asked again (the Gaia archive gave one to a query it had run before)
    s = _Session([_Resp(500), _Resp(400, "<INFO>Job aborted</INFO>"), _Resp(200, "n\n1\n")])
    monkeypatch.setattr(download, "session", lambda: s)
    assert download.tap_sync("https://example.org/tap", "SELECT 1")["n"].iloc[0] == "1"
    assert s.calls == 3
    # a status the caller handles itself (the Gaia archive's 60 s limit: 408) is raised at once too
    s = _Session([_Resp(408), _Resp(200, "n\n1\n")])
    monkeypatch.setattr(download, "session", lambda: s)
    with pytest.raises(requests.HTTPError):
        download.tap_sync("https://example.org/tap", "SELECT 1", no_retry=(400, 408))
    assert s.calls == 1
