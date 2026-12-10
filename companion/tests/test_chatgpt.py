"""Sign in with ChatGPT, with OpenAI's endpoints faked: no test contacts auth.openai.com or api.openai.com."""

import base64
import hashlib
import json
import logging
import os
import threading
import time
import webbrowser
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi.testclient import TestClient

from knowsis_companion import chatgpt
from knowsis_companion.chatgpt import ChatGPT, SignInError, Unavailable
from knowsis_companion.server import HideSignInCode, create_app, serve

REDIRECT = "http://127.0.0.1:8780/auth/callback"
CLIENT = "oaiapp_issued123"
FULL = "chatgpt.tokens.use.direct email offline_access openid profile resource.invoke"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
RSA_JWK = {**jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key(), as_dict=True), "kid": "k1"}
EC_JWK = {**jwt.algorithms.ECAlgorithm.to_jwk(ec.generate_private_key(ec.SECP256R1()).public_key(), as_dict=True), "kid": "k1"}


class FakeOpenAI:
    """OpenAI's token, key and revocation endpoints, as the open-source flow's pages describe them."""

    def __init__(self):
        self.calls: list[tuple[str, dict]] = []
        self.issued = 0
        self.scope = FULL
        self.id_token: dict = {}  # claims to change in the next ID token (None leaves one out); "key" swaps the signing key
        self.exchange = None  # given the usual answer to a code exchange, answers the body to send instead
        self.jwks: object = {"keys": [RSA_JWK]}
        self.refresh: tuple[int, dict] | Exception | None = None  # what the next refresh answers, when not a success
        self.revoke: int | Exception = 200
        self.on_revoke = lambda: None
        self.slow = 0.0
        self.nonce = ""

    def tokens(self) -> dict:
        self.issued += 1
        claims = {"iss": chatgpt.ISSUER, "aud": CLIENT, "sub": "user-abc", "email": "ploy@example.com", "nonce": self.nonce, "iat": int(time.time()), "exp": int(time.time()) + 600}
        claims.update({k: v for k, v in self.id_token.items() if k != "key"})
        claims = {k: v for k, v in claims.items() if v is not None}
        signed = jwt.encode(claims, self.id_token.get("key", KEY), algorithm="RS256", headers={"kid": "k1"})
        return {"access_token": f"access-{self.issued}", "refresh_token": f"refresh-{self.issued}", "id_token": signed, "token_type": "Bearer", "expires_in": 3600, "scope": self.scope}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        self.calls.append((url, form))
        if url == chatgpt.JWKS:
            return httpx.Response(200, json=self.jwks)
        if url == chatgpt.REVOKE:
            self.on_revoke()
            if isinstance(self.revoke, Exception):
                raise self.revoke
            return httpx.Response(self.revoke)
        assert url == chatgpt.TOKEN and request.headers["content-type"] == "application/x-www-form-urlencoded"
        if form["grant_type"] == "refresh_token":
            time.sleep(self.slow)
            if isinstance(self.refresh, Exception):
                raise self.refresh
            if self.refresh:
                return httpx.Response(self.refresh[0], json=self.refresh[1])
        elif self.exchange:
            body = self.exchange(self.tokens())
            return httpx.Response(200, content=body if isinstance(body, bytes) else json.dumps(body).encode())
        return httpx.Response(200, json=self.tokens())

    def to(self, url: str) -> list[dict]:
        return [form for at, form in self.calls if at == url]


class Clock:
    def __init__(self):
        self.t = 1_800_000_000.0

    def __call__(self) -> float:
        return self.t


@pytest.fixture
def openai():
    return FakeOpenAI()


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture(autouse=True)
def no_real_browser(monkeypatch):
    """No test opens a browser on this computer: the addresses the default browser would have opened are kept here."""
    seen: list[str] = []
    monkeypatch.setattr(webbrowser, "open", lambda url, *a, **k: seen.append(url) or True)
    return seen


@pytest.fixture
def signin(openai, clock, tmp_path):
    s = ChatGPT(REDIRECT, home=tmp_path, http=httpx.Client(transport=httpx.MockTransport(openai)), now=clock, browser=lambda url: s.opened.append(url) or True)
    s.api = httpx.AsyncClient(transport=httpx.MockTransport(openai))  # the model calls' own client (chatgpt_api.py)
    s.opened = []  # what the Companion sent to the person's browser; nothing else ever sees these addresses
    return s


def query(url: str) -> dict:
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


def ask(signin: ChatGPT) -> dict:
    """Starts a sign-in and reads what the browser was sent to OpenAI's page with."""
    assert signin.begin() is True
    assert signin.opened[-1].startswith("https://auth.openai.com/api/accounts/authorize?")
    return query(signin.opened[-1])


def sign_in(signin: ChatGPT, openai: FakeOpenAI, **callback) -> dict:
    """Starts a sign-in and comes back from OpenAI's page with a code, as the browser does."""
    asked = ask(signin)
    openai.nonce = asked["nonce"]
    signin.finish({"code": "code-1", "state": asked["state"], "client_id": CLIENT, "scope": openai.scope, **callback})
    return asked


def stored(tmp_path) -> dict:
    return json.loads((tmp_path / "chatgpt.json").read_text(encoding="utf-8"))


def kept(tmp_path) -> list[str]:
    """The files in the sign-in's folder. The lock beside the sign-in's file is empty, and stays on macOS and Linux."""
    return sorted(p.name for p in tmp_path.iterdir() if p.name != "chatgpt.lock")


def test_the_first_sign_in_registers_this_computer_under_knowsis_s_own_name(signin, clock):
    asked = ask(signin)
    assert asked.keys() == {"client_id", "agent_name_hint", "ext_agent_host_id", "response_type", "redirect_uri", "scope", "resource", "state", "nonce", "code_challenge_method", "code_challenge"}
    assert asked["client_id"] == "dynamic_agent_client" and asked["agent_name_hint"] == "Knowsis"
    assert asked["ext_agent_host_id"].startswith("urn:uuid:") and len(asked["ext_agent_host_id"]) == 45
    assert asked["response_type"] == "code" and asked["code_challenge_method"] == "S256"
    assert asked["redirect_uri"] == REDIRECT and "localhost" not in signin.opened[-1]
    assert asked["scope"] == "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"
    assert asked["resource"] == "https://api.openai.com/v1"
    clock.t += 31
    again = ask(signin)
    assert again["ext_agent_host_id"] == asked["ext_agent_host_id"]
    assert all(again[k] != asked[k] and len(again[k]) >= 43 for k in ("state", "nonce", "code_challenge"))


def test_a_finished_sign_in_exchanges_the_code_once_and_keeps_the_tokens_in_one_file_only_this_person_reads(signin, openai, clock, tmp_path):
    asked = sign_in(signin, openai)
    [exchange] = openai.to(chatgpt.TOKEN)
    verifier = exchange.pop("code_verifier")
    assert base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode() == asked["code_challenge"]
    assert exchange == {"grant_type": "authorization_code", "client_id": CLIENT, "code": "code-1", "redirect_uri": REDIRECT, "resource": "https://api.openai.com/v1"}
    assert stored(tmp_path) == {
        "host_id": asked["ext_agent_host_id"],
        "client_id": CLIENT,
        "account": {"sub": "user-abc", "email": "ploy@example.com"},
        "tokens": {"access_token": "access-1", "refresh_token": "refresh-1", "token_type": "Bearer", "expires_at": clock.t + 3600, "scopes": FULL.split()},
    }
    assert kept(tmp_path) == ["chatgpt.json"]
    if os.name == "posix":
        assert (tmp_path / "chatgpt.json").stat().st_mode & 0o777 == 0o600
    assert signin.status() == {"signedIn": True, "email": "ploy@example.com", "planUsage": True}
    assert signin.access_token() == "access-1"


def test_a_return_sign_in_names_the_client_openai_issued_and_no_app_name(signin, openai):
    first = sign_in(signin, openai)
    asked = ask(signin)
    assert asked["client_id"] == CLIENT and "agent_name_hint" not in asked
    assert asked["ext_agent_host_id"] == first["ext_agent_host_id"]
    # OpenAI may leave the client id out of a return callback.
    openai.nonce = asked["nonce"]
    signin.finish({"code": "code-2", "state": asked["state"]})
    assert openai.to(chatgpt.TOKEN)[-1]["client_id"] == CLIENT


def test_a_callback_with_a_state_that_was_not_asked_for_does_nothing_and_a_state_works_once(signin, openai):
    with pytest.raises(SignInError):
        signin.finish({"code": "code-x", "state": "guessed", "client_id": CLIENT})
    asked = ask(signin)
    openai.nonce = asked["nonce"]
    for wrong in ({"code": "code-x", "state": "guessed", "client_id": CLIENT}, {"code": "code-x", "client_id": CLIENT}):
        with pytest.raises(SignInError):
            signin.finish(wrong)
    assert openai.calls == [] and signin.status()["signedIn"] is False
    # The wrong callbacks did not use up the attempt in flight.
    signin.finish({"code": "code-1", "state": asked["state"], "client_id": CLIENT})
    assert signin.status()["signedIn"] is True
    with pytest.raises(SignInError):
        signin.finish({"code": "code-1", "state": asked["state"], "client_id": CLIENT})
    assert len(openai.to(chatgpt.TOKEN)) == 1


def test_an_attempt_left_for_ten_minutes_is_over(signin, openai, clock):
    asked = ask(signin)
    clock.t += 601
    with pytest.raises(SignInError):
        signin.finish({"code": "code-1", "state": asked["state"], "client_id": CLIENT})
    assert openai.calls == []


def test_a_declined_consent_exchanges_nothing(signin, openai):
    asked = ask(signin)
    with pytest.raises(SignInError, match="declined"):
        signin.finish({"error": "access_denied", "state": asked["state"]})
    assert openai.calls == [] and signin.status()["signedIn"] is False


def test_a_callback_for_another_client_than_the_saved_one_is_refused(signin, openai):
    sign_in(signin, openai)
    asked = ask(signin)
    with pytest.raises(SignInError):
        signin.finish({"code": "code-2", "state": asked["state"], "client_id": "oaiapp_someone_else"})
    assert len(openai.to(chatgpt.TOKEN)) == 1 and signin.access_token() == "access-1"


def test_a_first_callback_that_names_no_client_is_refused(signin, openai):
    asked = ask(signin)
    with pytest.raises(SignInError):
        signin.finish({"code": "code-1", "state": asked["state"]})
    assert openai.calls == []


@pytest.mark.parametrize(
    "wrong",
    [{"key": OTHER_KEY}, {"aud": "oaiapp_someone_else"}, {"nonce": "another-attempt"}, {"exp": int(time.time()) - 600}, {"iss": "https://auth.example.com"}],
    ids=["signature", "audience", "nonce", "expired", "issuer"],
)
def test_an_id_token_that_does_not_check_out_signs_nobody_in(signin, openai, tmp_path, wrong):
    openai.id_token = wrong
    with pytest.raises(SignInError, match="could not be checked"):
        sign_in(signin, openai)
    assert signin.status() == {"signedIn": False, "email": None, "planUsage": False}
    assert "tokens" not in stored(tmp_path) and "client_id" not in stored(tmp_path)


def test_a_sign_in_without_plan_usage_is_kept_and_gives_no_token_for_model_calls(signin, openai):
    openai.scope = "email offline_access openid profile"
    sign_in(signin, openai)
    assert signin.status() == {"signedIn": True, "email": "ploy@example.com", "planUsage": False}
    with pytest.raises(SignInError, match="plan"):
        signin.access_token()


def test_no_token_without_a_sign_in(signin, openai):
    with pytest.raises(SignInError):
        signin.access_token()
    assert openai.calls == []


def test_a_token_near_its_end_is_refreshed_and_every_part_is_replaced_together(signin, openai, clock, tmp_path):
    sign_in(signin, openai)
    clock.t += 3600 - 301
    assert signin.access_token() == "access-1" and len(openai.to(chatgpt.TOKEN)) == 1
    clock.t += 2
    openai.scope = "openid resource.invoke chatgpt.tokens.use.direct"
    assert signin.access_token() == "access-2"
    assert openai.to(chatgpt.TOKEN)[-1] == {"grant_type": "refresh_token", "client_id": CLIENT, "refresh_token": "refresh-1", "resource": "https://api.openai.com/v1"}
    assert stored(tmp_path)["tokens"] == {"access_token": "access-2", "refresh_token": "refresh-2", "token_type": "Bearer", "expires_at": clock.t + 3600, "scopes": openai.scope.split()}
    # The replacement is the one sent next: a rotated refresh token is never sent twice.
    clock.t += 3600
    assert signin.access_token() == "access-3" and openai.to(chatgpt.TOKEN)[-1]["refresh_token"] == "refresh-2"


def test_two_callers_at_once_refresh_once(signin, openai, clock):
    sign_in(signin, openai)
    clock.t += 3600
    openai.slow = 0.2
    got: list[str] = []
    callers = [threading.Thread(target=lambda: got.append(signin.access_token())) for _ in range(2)]
    for c in callers:
        c.start()
    for c in callers:
        c.join()
    assert got == ["access-2", "access-2"]
    assert [form["refresh_token"] for form in openai.to(chatgpt.TOKEN) if form["grant_type"] == "refresh_token"] == ["refresh-1"]


@pytest.mark.parametrize("code", ["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"])
@pytest.mark.parametrize("shape", ["oauth", "object"])
def test_a_refresh_token_openai_will_not_take_again_ends_the_sign_in(signin, openai, clock, tmp_path, code, shape):
    sign_in(signin, openai)
    clock.t += 3600
    openai.refresh = (400, {"error": code} if shape == "oauth" else {"error": {"code": code, "message": "no"}})
    with pytest.raises(SignInError, match="Sign in"):
        signin.access_token()
    assert "tokens" not in stored(tmp_path) and stored(tmp_path)["client_id"] == CLIENT
    assert signin.status() == {"signedIn": False, "email": None, "planUsage": False}


@pytest.mark.parametrize("answer", [(503, {"detail": "busy"}), (500, {}), (400, {"error": "invalid_client"}), httpx.ConnectError("offline")], ids=["503", "500", "invalid_client", "offline"])
def test_a_refresh_that_fails_for_now_keeps_the_sign_in(signin, openai, clock, tmp_path, answer):
    sign_in(signin, openai)
    clock.t += 3600
    openai.refresh = answer
    with pytest.raises(Unavailable):
        signin.access_token()
    assert stored(tmp_path)["tokens"]["refresh_token"] == "refresh-1"
    openai.refresh = None
    assert signin.access_token() == "access-2"


def test_signing_out_revokes_the_refresh_token_and_keeps_only_what_a_later_sign_in_needs(signin, openai, tmp_path):
    asked = sign_in(signin, openai)
    assert signin.sign_out() is True
    assert openai.to(chatgpt.REVOKE) == [{"token": "refresh-1", "token_type_hint": "refresh_token", "client_id": CLIENT}]
    assert stored(tmp_path) == {"host_id": asked["ext_agent_host_id"], "client_id": CLIENT, "account": {"sub": "user-abc", "email": "ploy@example.com"}}
    assert signin.status() == {"signedIn": False, "email": None, "planUsage": False}
    # Signed out already: nothing to revoke, and nothing is asked.
    assert signin.sign_out() is True and len(openai.to(chatgpt.REVOKE)) == 1


@pytest.mark.parametrize(
    "answers, confirmed",
    [([200], True), ([204], True), ([302], False), ([400], False), ([503, 503, 503], False), ([httpx.ConnectError("offline")] * 3, False), ([503, httpx.ConnectError("offline"), 200], True), ([500, 400], False)],
    ids=["200", "204", "302", "400", "503", "offline", "there on the third try", "a 4xx ends the tries"],
)
def test_signing_out_clears_this_computer_first_then_asks_openai_and_says_whether_it_confirmed(signin, openai, tmp_path, monkeypatch, answers, confirmed):
    sign_in(signin, openai)
    waits: list[float] = []
    monkeypatch.setattr(time, "sleep", waits.append)
    left, during = list(answers), []

    def asked() -> None:
        openai.revoke = left.pop(0)
        during.append(("tokens" in stored(tmp_path), signin.lock.locked()))

    openai.on_revoke = asked
    assert signin.sign_out() is confirmed
    # The tokens were gone and other requests could go on before OpenAI was asked. It is asked again only after a
    # network error or a 5xx, three times at most, and every try names the refresh token the file no longer holds.
    assert during == [(False, False)] * len(answers) and left == [] and "tokens" not in stored(tmp_path)
    assert [form["token"] for form in openai.to(chatgpt.REVOKE)] == ["refresh-1"] * len(answers)
    assert sum(waits) <= 3


def test_signing_out_cancels_a_sign_in_still_waiting_for_its_callback(signin, openai):
    late = ask(signin)
    assert signin.sign_out() is True
    with pytest.raises(SignInError):
        signin.finish({"code": "code-1", "state": late["state"], "client_id": CLIENT})
    sign_in(signin, openai)
    late = ask(signin)
    signin.sign_out()
    with pytest.raises(SignInError):
        signin.finish({"code": "code-2", "state": late["state"], "client_id": CLIENT})
    assert signin.status()["signedIn"] is False and len(openai.to(chatgpt.TOKEN)) == 1


def test_the_token_file_lives_under_knowsis_home_when_that_is_set(monkeypatch, tmp_path):
    monkeypatch.setenv("KNOWSIS_HOME", str(tmp_path / "mine"))
    assert ChatGPT(REDIRECT).path == tmp_path / "mine" / "chatgpt.json"
    monkeypatch.setenv("KNOWSIS_HOME", "~/kh")
    assert ChatGPT(REDIRECT).path == (Path.home() / "kh" / "chatgpt.json").resolve()
    monkeypatch.setenv("KNOWSIS_HOME", "relative-home")
    assert ChatGPT(REDIRECT).path == Path.cwd().resolve() / "relative-home" / "chatgpt.json"
    monkeypatch.delenv("KNOWSIS_HOME")
    assert ChatGPT(REDIRECT).path == (Path.home() / ".knowsis" / "chatgpt.json").resolve()


# The local API.

KNOWSIS = "https://knowsis.vercel.app"


def api(signin: ChatGPT) -> TestClient:
    return TestClient(create_app(chatgpt=signin), base_url="http://127.0.0.1:8780")


def test_the_api_signs_in_and_out_and_no_answer_or_log_line_holds_a_token_or_the_code(signin, openai, caplog):
    caplog.set_level(logging.DEBUG)
    c = api(signin)
    assert c.get("/chatgpt", headers={"Origin": KNOWSIS}).json() == {"signedIn": False, "email": None, "planUsage": False}
    start = c.post("/chatgpt/sign-in", headers={"Origin": KNOWSIS})
    # The address of OpenAI's page carries the attempt's state, so only the browser gets it.
    assert start.json() == {"started": True} and len(signin.opened) == 1
    asked = query(signin.opened[0])
    openai.nonce = asked["nonce"]
    page = c.get("/auth/callback", params={"code": "code-1", "state": asked["state"], "client_id": CLIENT, "scope": FULL})
    assert page.status_code == 200 and page.headers["content-type"].startswith("text/html")
    assert "Signed in as ploy@example.com" in page.text and "go back to Knowsis" in page.text
    assert page.headers["cache-control"] == "no-store" and page.headers["referrer-policy"] == "no-referrer"
    status = c.get("/chatgpt", headers={"Origin": KNOWSIS})
    assert status.json() == {"signedIn": True, "email": "ploy@example.com", "planUsage": True}
    out = c.post("/chatgpt/sign-out", headers={"Origin": KNOWSIS})
    assert out.json() == {"signedIn": False, "revoked": True}
    # The test's own client logs the addresses it asks for; every other line is the Companion's.
    logged = [r.getMessage() for r in caplog.records if "http://127.0.0.1:8780" not in r.getMessage()]
    assert any("auth.openai.com" in line for line in logged)
    said = " ".join([start.text, page.text, status.text, out.text, *logged])
    for secret in ("access-1", "refresh-1", "code-1", asked["state"], asked["nonce"], asked["code_challenge"], "authorize", "eyJ"):
        assert secret not in said


def test_the_page_says_what_went_wrong_in_knowsis_s_own_words_and_repeats_nothing_from_the_address(signin, openai):
    c = api(signin)
    page = c.get("/auth/callback", params={"code": "<script>alert(1)</script>", "state": "<b>guessed</b>", "error_description": "<i>theirs</i>"})
    assert page.status_code == 400 and "not started here" in page.text
    assert "<script>" not in page.text and "guessed" not in page.text and "theirs" not in page.text
    assert openai.calls == [] and signin.status()["signedIn"] is False


def test_another_website_can_neither_start_a_sign_in_nor_sign_the_person_out_nor_read_who_is_signed_in(signin, openai):
    sign_in(signin, openai)
    c = api(signin)
    for evil in ("https://evil.example", "null"):
        assert c.post("/chatgpt/sign-in", headers={"Origin": evil}).status_code == 403 and len(signin.opened) == 1
        assert c.post("/chatgpt/sign-out", headers={"Origin": evil}).status_code == 403
        read = c.get("/chatgpt", headers={"Origin": evil})
        assert read.status_code == 403 and "ploy" not in read.text
    assert signin.status()["signedIn"] is True and openai.to(chatgpt.REVOKE) == []
    # A page can send the browser to the callback, but without the state of an attempt in flight it changes nothing.
    assert c.get("/auth/callback", params={"code": "theirs", "state": "theirs", "client_id": "oaiapp_theirs"}).status_code == 400
    assert signin.access_token() == "access-1" and len(openai.to(chatgpt.TOKEN)) == 1
    # Nor can a link sign the person out: only a POST does.
    assert c.get("/chatgpt/sign-out").status_code == 405 and c.get("/chatgpt/sign-in").status_code == 405


def test_a_refresh_that_fails_for_now_does_not_break_the_status(signin, openai, clock):
    sign_in(signin, openai)
    clock.t += 3600
    openai.refresh = httpx.ConnectError("offline")
    assert api(signin).get("/chatgpt").json() == {"signedIn": True, "email": "ploy@example.com", "planUsage": True}


def test_the_server_s_own_log_leaves_the_code_out_of_the_callback_s_address():
    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d', ("127.0.0.1:5000", "GET", "/auth/callback?code=code-1&state=s", "1.1", 200), None)
    assert HideSignInCode().filter(record) is True
    assert record.getMessage() == '127.0.0.1:5000 - "GET /auth/callback HTTP/1.1" 200'
    other = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d', ("127.0.0.1:5000", "GET", "/transcribe/abc?x=1", "1.1", 200), None)
    assert HideSignInCode().filter(other) is True and "/transcribe/abc?x=1" in other.getMessage()


# After the review of PR #372.


def test_a_sign_in_is_never_answered_with_its_address_and_a_browser_that_does_not_open_leaves_no_attempt(signin, openai):
    seen = []
    signin.browser = lambda url: seen.append(url) and False
    c = api(signin)
    start = c.post("/chatgpt/sign-in", headers={"Origin": KNOWSIS})
    assert start.json() == {"started": False, "detail": "The Companion could not open a browser on this computer."}
    late = query(seen[0])
    assert c.get("/auth/callback", params={"code": "code-1", "state": late["state"], "client_id": CLIENT}).status_code == 400

    def no_browser(url):
        raise webbrowser.Error("no browser")

    signin.browser = no_browser
    assert c.post("/chatgpt/sign-in").json()["started"] is False and openai.calls == []


def test_the_callback_answers_whatever_origin_the_browser_names_and_the_state_alone_guards_it(signin, openai):
    c = api(signin)
    asked = ask(signin)
    openai.nonce = asked["nonce"]
    wrong = c.get("/auth/callback", params={"code": "code-1", "state": "guessed", "client_id": CLIENT}, headers={"Origin": "https://auth.openai.com"})
    assert wrong.status_code == 400 and "not started here" in wrong.text
    page = c.get("/auth/callback", params={"code": "code-1", "state": asked["state"], "client_id": CLIENT}, headers={"Origin": "https://auth.openai.com"})
    assert page.status_code == 200 and "Signed in as ploy@example.com" in page.text
    assert "access-control-allow-origin" not in page.headers
    assert c.get("/chatgpt", headers={"Origin": "https://auth.openai.com"}).status_code == 403


def test_the_real_app_sends_the_browser_back_to_127_0_0_1_on_its_own_port(monkeypatch, tmp_path, no_real_browser):
    monkeypatch.setenv("KNOWSIS_HOME", str(tmp_path))
    for port, args in ((8780, {}), (9000, {"port": 9000})):
        c = TestClient(create_app(**args), base_url="http://127.0.0.1:8780")
        assert c.post("/chatgpt/sign-in").json() == {"started": True}
        assert query(no_real_browser[-1])["redirect_uri"] == f"http://127.0.0.1:{port}/auth/callback"
    # The serve command hands its port on.
    served = []
    monkeypatch.setattr("uvicorn.run", lambda app, **options: served.append(app))
    serve(port=9001)
    assert TestClient(served[0], base_url="http://127.0.0.1:9001").post("/chatgpt/sign-in").json() == {"started": True}
    assert query(no_real_browser[-1])["redirect_uri"] == "http://127.0.0.1:9001/auth/callback"


def test_the_email_on_the_page_is_text_not_markup(signin, openai):
    openai.id_token = {"email": "<b>ploy</b>@example.com"}
    asked = ask(signin)
    openai.nonce = asked["nonce"]
    page = api(signin).get("/auth/callback", params={"code": "code-1", "state": asked["state"], "client_id": CLIENT})
    assert "Signed in as &lt;b&gt;ploy&lt;/b&gt;@example.com" in page.text and "<b>" not in page.text


@pytest.mark.parametrize("missing", ["exp", "nonce", "sub"])
def test_an_id_token_without_an_end_a_nonce_or_a_subject_signs_nobody_in(signin, openai, tmp_path, missing):
    openai.id_token = {missing: None}
    with pytest.raises(SignInError, match="could not be checked"):
        sign_in(signin, openai)
    assert stored(tmp_path).keys() == {"host_id"}


MALFORMED = {
    "no refresh token": lambda t: {k: v for k, v in t.items() if k != "refresh_token"},
    "expires_in as text": lambda t: {**t, "expires_in": "3600"},
    "expires_in null": lambda t: {**t, "expires_in": None},
    "expires_in true": lambda t: {**t, "expires_in": True},
    "access token null": lambda t: {**t, "access_token": None},
    "id token null": lambda t: {**t, "id_token": None},
    "scope a list": lambda t: {**t, "scope": ["openid"]},
    "a list": lambda t: [t],
    "not json": lambda t: b"<html>",
}


@pytest.mark.parametrize("answer", MALFORMED.values(), ids=MALFORMED.keys())
def test_a_token_answer_of_another_shape_signs_nobody_in_and_the_page_says_so(signin, openai, tmp_path, answer):
    openai.exchange = answer
    asked = ask(signin)
    openai.nonce = asked["nonce"]
    page = api(signin).get("/auth/callback", params={"code": "code-1", "state": asked["state"], "client_id": CLIENT})
    assert page.status_code == 400 and "could not be checked" in page.text
    assert stored(tmp_path).keys() == {"host_id"}


@pytest.mark.parametrize("keys", [{"keys": [EC_JWK]}, [RSA_JWK], {"keys": "k1"}, {}], ids=["an EC key under the kid", "a list", "keys as text", "empty"])
def test_keys_of_another_shape_sign_nobody_in(signin, openai, tmp_path, keys):
    openai.jwks = keys
    with pytest.raises(SignInError, match="could not be checked"):
        sign_in(signin, openai)
    assert stored(tmp_path).keys() == {"host_id"}


def test_a_token_answer_without_a_scope_is_a_sign_in_without_plan_usage(signin, openai):
    openai.exchange = lambda t: {**t, "scope": None}
    sign_in(signin, openai)
    assert signin.status() == {"signedIn": True, "email": "ploy@example.com", "planUsage": False}


def test_a_first_callback_naming_the_shared_first_client_is_refused(signin, openai, tmp_path):
    asked = ask(signin)
    with pytest.raises(SignInError):
        signin.finish({"code": "code-1", "state": asked["state"], "client_id": "dynamic_agent_client"})
    assert openai.calls == [] and stored(tmp_path).keys() == {"host_id"}


def test_a_return_sign_in_as_another_account_is_refused_until_the_person_signs_out(signin, openai, tmp_path):
    sign_in(signin, openai)
    openai.id_token = {"sub": "user-other", "email": "other@example.com"}
    with pytest.raises(SignInError, match="Sign out"):
        sign_in(signin, openai)
    assert stored(tmp_path)["account"]["sub"] == "user-abc" and stored(tmp_path)["tokens"]["refresh_token"] == "refresh-1"
    signin.sign_out()
    sign_in(signin, openai)
    assert signin.status()["email"] == "other@example.com"


REFRESH_FOR_NOW = {
    "a 5xx that names a terminal code": (503, {"error": "invalid_grant"}),
    "an error that is a list": (400, {"error": ["invalid_grant"]}),
    "200 and a list": (200, [1]),
    "200 and nothing": (200, {}),
    "200 and expires_in null": (200, {"access_token": "A2", "refresh_token": "R2", "expires_in": None}),
    "200 and expires_in as text": (200, {"access_token": "A2", "refresh_token": "R2", "expires_in": "3600"}),
    "200 and a refresh token that is not text": (200, {"access_token": "A2", "refresh_token": 5, "expires_in": 3600}),
}


@pytest.mark.parametrize("answer", REFRESH_FOR_NOW.values(), ids=REFRESH_FOR_NOW.keys())
def test_a_refresh_answer_of_another_shape_keeps_the_sign_in(signin, openai, clock, tmp_path, answer):
    sign_in(signin, openai)
    clock.t += 3600
    openai.refresh = answer
    with pytest.raises(Unavailable):
        signin.access_token()
    assert stored(tmp_path)["tokens"]["refresh_token"] == "refresh-1"


def test_a_refresh_answer_without_a_new_refresh_token_or_scope_keeps_the_ones_before(signin, openai, clock, tmp_path):
    sign_in(signin, openai)
    clock.t += 3600
    openai.refresh = (200, {"access_token": "A2", "expires_in": 3600, "scope": None})
    assert signin.access_token() == "A2"
    assert stored(tmp_path)["tokens"] == {"access_token": "A2", "refresh_token": "refresh-1", "token_type": "Bearer", "expires_at": clock.t + 3600, "scopes": FULL.split()}


def test_a_refresh_that_drops_plan_usage_gives_no_token(signin, openai, clock):
    sign_in(signin, openai)
    clock.t += 3600
    openai.scope = "openid email"
    with pytest.raises(SignInError, match="plan"):
        signin.access_token()
    assert signin.status() == {"signedIn": True, "email": "ploy@example.com", "planUsage": False}
    assert [f["grant_type"] for f in openai.to(chatgpt.TOKEN)] == ["authorization_code", "refresh_token"]


# The file.


def held(monkeypatch, times: float) -> list:
    """Makes replacing chatgpt.json fail the way Windows does while another program holds the file."""
    real, tries = os.replace, []

    def replace(source, target):
        if Path(target).name == "chatgpt.json":
            tries.append(source)
            if len(tries) <= times:
                raise PermissionError(5, "Access is denied")
        return real(source, target)

    monkeypatch.setattr(os, "replace", replace)
    monkeypatch.setattr(time, "sleep", lambda seconds: None)
    return tries


def test_a_file_another_program_holds_for_a_moment_is_written_on_a_later_try(signin, openai, clock, tmp_path, monkeypatch):
    ask(signin)
    clock.t += 31
    tries = held(monkeypatch, 2)
    sign_in(signin, openai)
    assert len(tries) == 3 and stored(tmp_path)["tokens"]["refresh_token"] == "refresh-1"
    assert kept(tmp_path) == ["chatgpt.json"]


def test_a_file_that_cannot_be_written_leaves_no_copy_of_the_tokens_and_the_page_says_so(signin, openai, clock, tmp_path, monkeypatch):
    asked = ask(signin)
    openai.nonce = asked["nonce"]
    tries = held(monkeypatch, float("inf"))
    page = api(signin).get("/auth/callback", params={"code": "code-1", "state": asked["state"], "client_id": CLIENT})
    assert page.status_code == 502 and "could not be saved" in page.text and len(tries) > 1
    assert kept(tmp_path) == ["chatgpt.json"] and stored(tmp_path).keys() == {"host_id"}
    monkeypatch.undo()
    sign_in(signin, openai)
    clock.t += 3600
    held(monkeypatch, float("inf"))
    assert signin.access_token() == "access-3"  # the renewal is kept in this Companion until the file takes it
    answer = api(signin).post("/chatgpt/sign-out")
    assert answer.status_code == 503 and "could not be saved" in answer.json()["detail"]
    assert kept(tmp_path) == ["chatgpt.json"]


def test_a_renewal_the_file_cannot_take_is_kept_in_this_companion_and_written_on_a_later_call(signin, openai, clock, tmp_path, monkeypatch):
    sign_in(signin, openai)
    clock.t += 3600
    tries = held(monkeypatch, float("inf"))
    # OpenAI has rotated the refresh token, so the file's one is spent: the new tokens are used, never the file's.
    assert signin.access_token() == "access-2" and stored(tmp_path)["tokens"]["refresh_token"] == "refresh-1"
    assert signin.access_token() == "access-2" and len(tries) > 6  # each call tries the file again
    monkeypatch.undo()
    assert signin.access_token() == "access-2" and stored(tmp_path)["tokens"]["refresh_token"] == "refresh-2"
    assert [form["refresh_token"] for form in openai.to(chatgpt.TOKEN) if form["grant_type"] == "refresh_token"] == ["refresh-1"]
    assert kept(tmp_path) == ["chatgpt.json"]


def test_reading_who_is_signed_in_never_trips_a_write(signin, openai, clock, tmp_path):
    sign_in(signin, openai)
    stop, wrong = threading.Event(), []

    def read():
        while not stop.is_set():
            try:
                wrong.extend([] if signin.status()["signedIn"] else ["read as signed out"])
            except Exception as error:  # noqa: BLE001
                wrong.append(repr(error))

    readers = [threading.Thread(target=read) for _ in range(3)]
    for r in readers:
        r.start()
    try:
        for n in range(150):
            clock.t += 3600
            assert signin.access_token() == f"access-{n + 2}"
    finally:
        stop.set()
        for r in readers:
            r.join()
    assert wrong == [] and kept(tmp_path) == ["chatgpt.json"]


GOOD = {"host_id": "urn:uuid:11111111-2222-3333-4444-555555555555", "client_id": CLIENT, "account": {"sub": "user-abc", "email": "ploy@example.com"}, "tokens": {"access_token": "access-9", "refresh_token": "refresh-9", "token_type": "Bearer", "expires_at": 1_800_003_600.0, "scopes": FULL.split()}}
BROKEN = {
    "a list": b"[]",
    "text": b'"x"',
    "empty": b"",
    "not json": b"{not json",
    "half written": json.dumps(GOOD).encode()[:-5],
    "not utf-8": b'{"host_id": "\xff\xfe"}',
    "tokens with nothing in them": b'{"tokens": {}}',
    "tokens without an account": json.dumps({**GOOD, "account": None}).encode(),
    "tokens without a client": json.dumps({k: v for k, v in GOOD.items() if k != "client_id"}).encode(),
    "an end time that is text": json.dumps({**GOOD, "tokens": {**GOOD["tokens"], "expires_at": "soon"}}).encode(),
    "a host id that is a number": b'{"host_id": 5}',
}


@pytest.mark.parametrize("content", BROKEN.values(), ids=BROKEN.keys())
def test_a_file_the_companion_would_not_have_written_is_set_aside_and_never_written_over(signin, openai, tmp_path, content):
    (tmp_path / "chatgpt.json").write_bytes(content)
    answer = api(signin).get("/chatgpt")
    assert answer.status_code == 200 and answer.json() == {"signedIn": False, "email": None, "planUsage": False}
    with pytest.raises(SignInError):
        signin.access_token()
    ask(signin)
    [aside] = [name for name in kept(tmp_path) if name != "chatgpt.json"]
    assert aside.startswith("chatgpt.broken-") and (tmp_path / aside).read_bytes() == content
    assert stored(tmp_path).keys() == {"host_id"} and openai.calls == []


def test_a_good_file_is_read_as_it_is_and_an_account_of_null_is_no_account(signin, tmp_path):
    (tmp_path / "chatgpt.json").write_text(json.dumps(GOOD), encoding="utf-8")
    assert signin.status() == {"signedIn": True, "email": "ploy@example.com", "planUsage": True}
    assert signin.access_token() == "access-9"
    (tmp_path / "chatgpt.json").write_text('{"host_id": "urn:uuid:1", "account": null}', encoding="utf-8")
    assert signin.status()["signedIn"] is False and ask(signin)["ext_agent_host_id"] == "urn:uuid:1"
    assert kept(tmp_path) == ["chatgpt.json"]


@pytest.mark.parametrize("claimed", [lambda nonce: "", lambda nonce: nonce[:10], lambda nonce: nonce + "x"], ids=["empty", "its start", "longer"])
def test_a_nonce_that_only_starts_like_the_one_asked_for_signs_nobody_in(signin, openai, tmp_path, claimed):
    asked = ask(signin)
    openai.id_token = {"nonce": claimed(asked["nonce"])}
    with pytest.raises(SignInError):
        signin.finish({"code": "code-1", "state": asked["state"], "client_id": CLIENT})
    assert "tokens" not in stored(tmp_path)


def test_two_broken_files_in_the_same_second_are_both_kept(signin, tmp_path):
    for content in (b'{"tokens": {"refresh_token": "one that still works"', b"junk"):
        (tmp_path / "chatgpt.json").write_bytes(content)
        assert signin.status()["signedIn"] is False
    aside = [name for name in kept(tmp_path) if name.startswith("chatgpt.broken-")]
    assert len(aside) == 2 and {(tmp_path / name).read_bytes()[:4] for name in aside} == {b'{"to', b"junk"}


def test_a_sign_in_just_started_is_left_alone_however_often_another_is_asked_for(signin, openai, clock):
    c = api(signin)
    assert c.post("/chatgpt/sign-in", headers={"Origin": KNOWSIS}).json() == {"started": True}
    first = query(signin.opened[0])
    for _ in range(5):
        clock.t += 5
        again = c.post("/chatgpt/sign-in", headers={"Origin": KNOWSIS})
        assert again.json()["started"] is False and "already open in the browser" in again.json()["detail"]
    # No tab was opened for them, and the first sign-in still finishes.
    assert len(signin.opened) == 1
    openai.nonce = first["nonce"]
    assert c.get("/auth/callback", params={"code": "code-1", "state": first["state"], "client_id": CLIENT}).status_code == 200
    # After half a minute a person who lost the tab can start again, and one that is finished or cancelled is never in the way.
    assert signin.begin() is True
    clock.t += 31
    assert signin.begin() is True and len(signin.opened) == 3
    signin.sign_out()
    assert signin.begin() is True
