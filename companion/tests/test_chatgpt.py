"""Sign in with ChatGPT, with OpenAI's endpoints faked: no test contacts auth.openai.com or api.openai.com."""

import base64
import hashlib
import json
import logging
import os
import threading
import time
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from knowsis_companion import chatgpt
from knowsis_companion.chatgpt import ChatGPT, SignInError, Unavailable
from knowsis_companion.server import HideSignInCode, create_app

REDIRECT = "http://127.0.0.1:8780/auth/callback"
CLIENT = "oaiapp_issued123"
FULL = "chatgpt.tokens.use.direct email offline_access openid profile resource.invoke"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class FakeOpenAI:
    """OpenAI's token, key and revocation endpoints, as the open-source flow's pages describe them."""

    def __init__(self):
        self.calls: list[tuple[str, dict]] = []
        self.issued = 0
        self.scope = FULL
        self.id_token: dict = {}  # claims to change in the next ID token; "key" swaps the signing key
        self.refresh: tuple[int, dict] | Exception | None = None  # what the next refresh answers, when not a success
        self.revoke: list[int] = [200]
        self.slow = 0.0
        self.nonce = ""

    def tokens(self) -> dict:
        self.issued += 1
        claims = {"iss": chatgpt.ISSUER, "aud": CLIENT, "sub": "user-abc", "email": "ploy@example.com", "nonce": self.nonce, "iat": int(time.time()), "exp": int(time.time()) + 600}
        claims.update({k: v for k, v in self.id_token.items() if k != "key"})
        signed = jwt.encode(claims, self.id_token.get("key", KEY), algorithm="RS256", headers={"kid": "k1"})
        return {"access_token": f"access-{self.issued}", "refresh_token": f"refresh-{self.issued}", "id_token": signed, "token_type": "Bearer", "expires_in": 3600, "scope": self.scope}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        self.calls.append((url, form))
        if url == chatgpt.JWKS:
            return httpx.Response(200, json={"keys": [{**jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key(), as_dict=True), "kid": "k1"}]})
        if url == chatgpt.REVOKE:
            return httpx.Response(self.revoke.pop(0) if len(self.revoke) > 1 else self.revoke[0])
        assert url == chatgpt.TOKEN and request.headers["content-type"] == "application/x-www-form-urlencoded"
        if form["grant_type"] == "refresh_token":
            time.sleep(self.slow)
            if isinstance(self.refresh, Exception):
                raise self.refresh
            if self.refresh:
                return httpx.Response(self.refresh[0], json=self.refresh[1])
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


@pytest.fixture
def signin(openai, clock, tmp_path):
    return ChatGPT(REDIRECT, home=tmp_path, http=httpx.Client(transport=httpx.MockTransport(openai)), now=clock, sleep=lambda s: None)


def query(url: str) -> dict:
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


def sign_in(signin: ChatGPT, openai: FakeOpenAI, **callback) -> dict:
    """Starts a sign-in and comes back from OpenAI's page with a code, as the browser does."""
    asked = query(signin.begin())
    openai.nonce = asked["nonce"]
    signin.finish({"code": "code-1", "state": asked["state"], "client_id": CLIENT, "scope": openai.scope, **callback})
    return asked


def stored(tmp_path) -> dict:
    return json.loads((tmp_path / "chatgpt.json").read_text(encoding="utf-8"))


def test_the_first_sign_in_registers_this_computer_under_knowsis_s_own_name(signin):
    url = signin.begin()
    assert url.startswith("https://auth.openai.com/api/accounts/authorize?")
    asked = query(url)
    assert asked.keys() == {"client_id", "agent_name_hint", "ext_agent_host_id", "response_type", "redirect_uri", "scope", "resource", "state", "nonce", "code_challenge_method", "code_challenge"}
    assert asked["client_id"] == "dynamic_agent_client" and asked["agent_name_hint"] == "Knowsis"
    assert asked["ext_agent_host_id"].startswith("urn:uuid:") and len(asked["ext_agent_host_id"]) == 45
    assert asked["response_type"] == "code" and asked["code_challenge_method"] == "S256"
    assert asked["redirect_uri"] == REDIRECT and "localhost" not in url
    assert asked["scope"] == "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"
    assert asked["resource"] == "https://api.openai.com/v1"
    again = query(signin.begin())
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
    assert [p.name for p in tmp_path.iterdir()] == ["chatgpt.json"]
    if os.name == "posix":
        assert (tmp_path / "chatgpt.json").stat().st_mode & 0o777 == 0o600
    assert signin.status() == {"signedIn": True, "email": "ploy@example.com", "planUsage": True}
    assert signin.access_token() == "access-1"


def test_a_return_sign_in_names_the_client_openai_issued_and_no_app_name(signin, openai):
    first = sign_in(signin, openai)
    asked = query(signin.begin())
    assert asked["client_id"] == CLIENT and "agent_name_hint" not in asked
    assert asked["ext_agent_host_id"] == first["ext_agent_host_id"]
    # OpenAI may leave the client id out of a return callback.
    openai.nonce = asked["nonce"]
    signin.finish({"code": "code-2", "state": asked["state"]})
    assert openai.to(chatgpt.TOKEN)[-1]["client_id"] == CLIENT


def test_a_callback_with_a_state_that_was_not_asked_for_does_nothing_and_a_state_works_once(signin, openai):
    with pytest.raises(SignInError):
        signin.finish({"code": "code-x", "state": "guessed", "client_id": CLIENT})
    asked = query(signin.begin())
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
    asked = query(signin.begin())
    clock.t += 601
    with pytest.raises(SignInError):
        signin.finish({"code": "code-1", "state": asked["state"], "client_id": CLIENT})
    assert openai.calls == []


def test_a_declined_consent_exchanges_nothing(signin, openai):
    asked = query(signin.begin())
    with pytest.raises(SignInError, match="declined"):
        signin.finish({"error": "access_denied", "state": asked["state"]})
    assert openai.calls == [] and signin.status()["signedIn"] is False


def test_a_callback_for_another_client_than_the_saved_one_is_refused(signin, openai):
    sign_in(signin, openai)
    asked = query(signin.begin())
    with pytest.raises(SignInError):
        signin.finish({"code": "code-2", "state": asked["state"], "client_id": "oaiapp_someone_else"})
    assert len(openai.to(chatgpt.TOKEN)) == 1 and signin.access_token() == "access-1"


def test_a_first_callback_that_names_no_client_is_refused(signin, openai):
    asked = query(signin.begin())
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


def test_signing_out_tries_again_and_says_when_openai_never_confirmed(signin, openai, tmp_path):
    sign_in(signin, openai)
    openai.revoke = [503, 200]
    assert signin.sign_out() is True and len(openai.to(chatgpt.REVOKE)) == 2
    sign_in(signin, openai)
    openai.revoke = [503]
    assert signin.sign_out() is False
    assert len(openai.to(chatgpt.REVOKE)) == 2 + 3 and "tokens" not in stored(tmp_path)


def test_the_token_file_lives_under_knowsis_home_when_that_is_set(monkeypatch, tmp_path):
    monkeypatch.setenv("KNOWSIS_HOME", str(tmp_path / "mine"))
    assert ChatGPT(REDIRECT).path == tmp_path / "mine" / "chatgpt.json"
    monkeypatch.delenv("KNOWSIS_HOME")
    assert ChatGPT(REDIRECT).path.parent.name == ".knowsis"


# The local API.

KNOWSIS = "https://knowsis.vercel.app"


def api(signin: ChatGPT) -> TestClient:
    return TestClient(create_app(chatgpt=signin), base_url="http://127.0.0.1:8780")


def test_the_api_signs_in_and_out_and_no_answer_or_log_line_holds_a_token_or_the_code(signin, openai, caplog):
    caplog.set_level(logging.DEBUG)
    c = api(signin)
    assert c.get("/chatgpt", headers={"Origin": KNOWSIS}).json() == {"signedIn": False, "email": None, "planUsage": False}
    start = c.post("/chatgpt/sign-in", headers={"Origin": KNOWSIS})
    asked = query(start.json()["url"])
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
    said = " ".join([start.text.replace(start.json()["url"], ""), page.text, status.text, out.text, *logged])
    for secret in ("access-1", "refresh-1", "code-1", asked["state"], asked["nonce"], "eyJ"):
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
        assert c.post("/chatgpt/sign-in", headers={"Origin": evil}).status_code == 403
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
