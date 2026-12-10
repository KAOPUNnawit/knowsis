"""Model calls on the person's ChatGPT plan, with OpenAI faked: no test contacts auth.openai.com or api.openai.com."""

import json
import logging
import os
import threading
import time
from urllib.parse import parse_qs

import filelock
import httpx
import pytest
import test_chatgpt as signing
from test_chatgpt import KNOWSIS, REDIRECT, FakeOpenAI, api, sign_in, stored

from knowsis_companion import chatgpt, chatgpt_api
from knowsis_companion.chatgpt import ChatGPT, SignInError, Unavailable

clock, signin, no_real_browser = signing.clock, signing.signin, signing.no_real_browser
RESPONSES, MODELS = "https://api.openai.com/v1/responses", "https://api.openai.com/v1/models"
ASK = {"model": "gpt-6.1-sol", "instructions": "Answer from the slide only.", "input": [{"role": "user", "content": "the question on slide 12"}]}
DONE = {"id": "resp_1", "status": "completed", "output": [{"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "the answer from slide 12"}]}]}
FROM = {"Origin": KNOWSIS}


def sse(*events: dict) -> bytes:
    return b"".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n".encode() for e in events)


CREATED, DELTA, COMPLETED = {"type": "response.created", "response": {"id": "resp_1"}}, {"type": "response.output_text.delta", "delta": "the answer"}, {"type": "response.completed", "response": DONE}


def cut(*chunks: bytes):
    """An answer whose connection breaks after these chunks."""
    yield from chunks
    raise httpx.ReadError("the connection broke")


class FakeAPI(FakeOpenAI):
    """OpenAI's Responses and models endpoints for ChatGPT plan usage, beside the sign-in's own."""

    def __init__(self):
        super().__init__()
        self.asked: list[httpx.Request] = []
        self.answers: list = []  # what the next model calls answer, in order; then the finished stream
        self.used: set[str] = set()
        self.reuse_refused = False  # as OpenAI does: a refresh token sent a second time ends the sign-in
        self.before_refresh = lambda: None

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.openai.com":
            self.asked.append(request)
            answer = self.answers.pop(0) if self.answers else sse(CREATED, DELTA, COMPLETED)
            if isinstance(answer, Exception):
                raise answer
            if isinstance(answer, tuple):
                return httpx.Response(answer[0], json=answer[1])
            if isinstance(answer, httpx.Response):
                return answer
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=iter([answer]) if isinstance(answer, bytes) else answer)
        if request.url == chatgpt.TOKEN and b"grant_type=refresh_token" in request.content:
            self.before_refresh()
            sent = parse_qs(request.content.decode())["refresh_token"][0]
            if self.reuse_refused and sent in self.used:
                self.calls.append((str(request.url), {"grant_type": "refresh_token", "refresh_token": sent}))
                return httpx.Response(400, json={"error": "refresh_token_reused"})
            self.used.add(sent)
        return super().__call__(request)

    def sent(self, index: int = -1) -> dict:
        return json.loads(self.asked[index].content)


@pytest.fixture
def openai():
    return FakeAPI()


@pytest.fixture
def c(signin, openai):
    sign_in(signin, openai)
    return api(signin)


def test_a_model_call_goes_to_openai_with_the_person_s_token_is_never_stored_there_and_is_always_streamed(c, openai):
    unsupported = {"background": True, "conversation": "c1", "max_output_tokens": 900, "max_tool_calls": 2, "metadata": {"job": "j1"}, "moderation": {}, "multi_agent": {}, "previous_response_id": "resp_0", "prompt": {"id": "p"}, "prompt_cache_retention": "24h", "safety_identifier": "s", "temperature": 0.2, "top_logprobs": 1, "top_p": 0.9, "truncation": "auto", "user": "ploy"}
    kept = {**ASK, "text": {"format": {"type": "json_schema", "name": "page", "schema": {}}}, "tools": [{"type": "function", "name": "open"}], "reasoning": {"effort": "low"}}
    answer = c.post("/chatgpt/v1/responses", json={**kept, **unsupported, "store": True}, headers={**FROM, "Authorization": "Bearer what-the-studio-sent"})
    assert answer.status_code == 200 and answer.json() == DONE
    assert [str(r.url) for r in openai.asked] == [RESPONSES] and openai.asked[0].method == "POST"
    # The Studio never holds the token: whatever it sent as one is dropped, and the person's own goes instead.
    assert openai.asked[0].headers["authorization"] == "Bearer access-1"
    assert openai.sent() == {**kept, "store": False, "stream": True}
    assert set(unsupported) == set(chatgpt_api.UNSUPPORTED)


def test_a_caller_that_asks_for_a_stream_gets_openai_s_events_as_they_are(c, openai):
    chunks = [sse(CREATED), sse(DELTA)[:20], sse(DELTA)[20:], sse(COMPLETED)]
    openai.answers = [iter(chunks)]
    with c.stream("POST", "/chatgpt/v1/responses", json={**ASK, "stream": True, "store": True}, headers=FROM) as answer:
        assert answer.status_code == 200 and answer.headers["content-type"].startswith("text/event-stream")
        assert answer.headers["cache-control"] == "no-store"
        assert b"".join(answer.iter_bytes()) == b"".join(chunks)
    assert openai.sent()["store"] is False and openai.sent()["stream"] is True


def test_a_stream_that_breaks_tells_the_caller_so_in_an_event(c, openai):
    openai.answers = [cut(sse(CREATED), sse(DELTA))]
    with c.stream("POST", "/chatgpt/v1/responses", json={**ASK, "stream": True}, headers=FROM) as answer:
        got = b"".join(answer.iter_bytes())
    assert got.startswith(sse(CREATED) + sse(DELTA))
    last = json.loads(got.split(b"data: ")[-1])
    assert last["type"] == "error" and last["code"] == "stream_cut" and "stopped before it was complete" in last["message"]


@pytest.mark.parametrize(
    "stream, status, code, says",
    [
        (sse(CREATED, DELTA), 502, None, "stopped before it was complete"),
        (cut(sse(CREATED)), 502, None, "stopped before it was complete"),
        (sse(CREATED, {"type": "response.failed", "response": {"id": "resp_1", "status": "failed", "error": {"code": "server_error", "message": "boom at access-1"}}}, COMPLETED), 502, "server_error", "OpenAI could not finish this answer"),
        (sse(CREATED, {"type": "response.failed", "response": {"error": {"code": "subscription_sharing_usage_limit_exceeded", "message": "limit"}}}), 429, "subscription_sharing_usage_limit_exceeded", "https://chatgpt.com/settings/usage"),
        (sse(CREATED, {"type": "response.incomplete", "response": {"status": "incomplete", "incomplete_details": {"reason": "content_filter"}}}), 502, None, "OpenAI could not finish this answer"),
        (sse({"type": "error", "code": "subscription_sharing_usage_unavailable", "message": "later"}), 503, "subscription_sharing_usage_unavailable", "Try again in a moment"),
        (b"data: not json\n\ndata: [1]\n\n: a comment\n\n", 502, None, "stopped before it was complete"),
    ],
    ids=["ends early", "breaks", "failed", "failed at the plan's limit", "incomplete", "an error event", "nothing readable"],
)
def test_an_answer_that_is_not_whole_is_an_error_in_plain_words_and_never_half_an_answer(c, openai, stream, status, code, says):
    openai.answers = [stream]
    answer = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    assert answer.status_code == status and says in answer.json()["detail"]
    # Both shapes: the Companion's own "detail", and OpenAI's "error" for the Studio's OpenAI client.
    assert answer.json()["error"] == {"message": answer.json()["detail"], "type": "chatgpt_plan", "code": code, "param": None}
    assert "access-1" not in answer.text and "the answer" not in answer.text


def test_a_token_openai_refuses_is_renewed_once_whatever_the_clock_says_and_the_call_is_sent_once_more(c, openai, tmp_path):
    openai.answers = [(401, {"error": {"code": "invalid_token", "message": "expired"}})]
    answer = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    assert answer.status_code == 200 and answer.json() == DONE
    assert [r.headers["authorization"] for r in openai.asked] == ["Bearer access-1", "Bearer access-2"]
    assert [form["refresh_token"] for form in openai.to(chatgpt.TOKEN) if form["grant_type"] == "refresh_token"] == ["refresh-1"]
    assert stored(tmp_path)["tokens"]["access_token"] == "access-2"


def test_a_second_refusal_asks_the_person_to_sign_in_again_and_keeps_the_sign_in(c, openai, tmp_path):
    openai.answers = [(401, {"detail": "no"}), (401, {"error": {"code": "subscription_sharing_invalid_user", "message": "no"}}), (401, {})]
    answer = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    assert answer.status_code == 401 and "sign in with ChatGPT again" in answer.json()["detail"]
    assert answer.json()["error"]["code"] == "subscription_sharing_invalid_user"
    # One renewal and one more try, never a loop; and a 401 alone does not end the sign-in.
    assert len(openai.asked) == 2 and len([f for f in openai.to(chatgpt.TOKEN) if f["grant_type"] == "refresh_token"]) == 1
    assert stored(tmp_path)["tokens"]["access_token"] == "access-2"


def test_a_token_another_caller_already_renewed_is_not_renewed_again(signin, openai):
    sign_in(signin, openai)
    assert signin.access_token(refused="access-1") == "access-2"
    assert signin.access_token(refused="access-1") == "access-2" and signin.access_token() == "access-2"
    assert len([f for f in openai.to(chatgpt.TOKEN) if f["grant_type"] == "refresh_token"]) == 1


def test_without_a_sign_in_or_without_plan_usage_nothing_is_sent_to_openai(signin, openai):
    c = api(signin)
    for route in (lambda: c.post("/chatgpt/v1/responses", json=ASK, headers=FROM), lambda: c.get("/chatgpt/v1/models", headers=FROM)):
        answer = route()
        assert answer.status_code == 401 and answer.json()["detail"] == "Sign in with ChatGPT first." and answer.json()["error"]["message"] == "Sign in with ChatGPT first."
    openai.scope = "openid profile email offline_access"
    sign_in(signin, openai)
    answer = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    assert answer.status_code == 403 and "does not include ChatGPT plan usage" in answer.json()["detail"]
    assert openai.asked == []


REFUSALS = {
    "subscription_sharing_user_not_eligible": (403, "not available for this account"),
    "subscription_sharing_usage_limit_exceeded": (429, "https://chatgpt.com/settings/usage"),
    "subscription_sharing_usage_unavailable": (503, "Try again in a moment"),
    "subscription_sharing_user_unavailable": (503, "Try again in a moment"),
    "subscription_sharing_unsupported_capability": (400, "does not support something this request asks for"),
    "subscription_sharing_route_not_supported": (403, "refused ChatGPT plan usage for this app"),
    "chatpass_v2_scope_not_authorized": (403, "refused ChatGPT plan usage for this app"),
    "chatpass_v2_invalid_authorization_context": (403, "refused ChatGPT plan usage for this app"),
}


@pytest.mark.parametrize("code", REFUSALS)
def test_each_refusal_openai_names_is_said_in_plain_words_with_its_status_kept(c, openai, code, tmp_path):
    status, says = REFUSALS[code]
    openai.answers = [(status, {"error": {"code": code, "message": "theirs", "param": "tools[0]"}})]
    answer = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    assert answer.status_code == status and says in answer.json()["detail"] and "theirs" not in answer.text
    assert answer.json()["error"] == {"message": answer.json()["detail"], "type": "chatgpt_plan", "code": code, "param": "tools[0]"}
    assert len(openai.asked) == 1 and stored(tmp_path)["tokens"]["access_token"] == "access-1"


@pytest.mark.parametrize(
    "upstream, status, says, hides",
    [
        (httpx.ConnectError("offline"), 502, "OpenAI could not be reached", "offline"),
        ((403, {"detail": "region"}), 403, "refused ChatGPT plan usage for this request", "region"),
        ((503, {"detail": "routing"}), 503, "Try again in a moment", "routing"),
        ((400, {"error": {"code": "model_not_found", "message": "The model gpt-9 does not exist."}}), 400, "(400). It said: The model gpt-9 does not exist.", "\x00"),
        ((400, {"error": {"code": "odd", "message": "bad header Bearer access-1"}}), 400, "OpenAI did not take this request (400).", "access-1"),
        ((500, {"error": {"message": "x" * 301}}), 500, "OpenAI did not take this request (500).", "xxx"),
        (httpx.Response(302, headers={"location": "https://elsewhere.example/v1/responses"}), 502, "OpenAI did not take this request (302).", "elsewhere"),
        (httpx.Response(500, content=b"<html>oops"), 500, "OpenAI did not take this request (500).", "oops"),
    ],
    ids=["unreachable", "403 with a detail", "503 with a detail", "a code not known here", "a message with the token in it", "a long message", "a redirect", "not JSON"],
)
def test_other_failures_keep_their_status_and_never_repeat_a_token(c, openai, upstream, status, says, hides):
    openai.answers = [upstream]
    answer = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    assert answer.status_code == status and says in answer.json()["detail"] and hides not in answer.text
    # A redirect is never followed: the person's token goes to api.openai.com and nowhere else.
    assert len(openai.asked) == 1


def test_a_renewal_openai_cannot_do_for_now_is_a_503_and_keeps_the_sign_in(c, openai, clock, tmp_path):
    clock.t += 3600
    openai.refresh = (503, {"detail": "busy"})
    answer = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    assert answer.status_code == 503 and "Try again in a moment" in answer.json()["error"]["message"]
    assert openai.asked == [] and stored(tmp_path)["tokens"]["refresh_token"] == "refresh-1"


@pytest.mark.parametrize(
    "body, says",
    [
        (b"not json", "JSON object"),
        (b"[1]", "JSON object"),
        (json.dumps({"model": "m", "input": "a plain string"}).encode(), "JSON object"),
        (json.dumps({"model": "m"}).encode(), "JSON object"),
        (json.dumps({"model": "m", "input": [{"role": "system", "content": "be brief"}, {"role": "user", "content": "hi"}]}).encode(), "instructions"),
        (json.dumps({"model": "m", "input": [{"type": "message", "role": "system", "content": []}]}).encode(), "instructions"),
    ],
    ids=["not JSON", "a list", "input as text", "no input", "a system item", "a system message item"],
)
def test_a_request_openai_would_refuse_on_plan_usage_is_refused_here_and_never_rewritten(c, openai, body, says):
    answer = c.post("/chatgpt/v1/responses", content=body, headers={**FROM, "Content-Type": "application/json"})
    assert answer.status_code == 400 and says in answer.json()["detail"] and openai.asked == []


def test_only_a_page_of_knowsis_may_spend_the_person_s_plan(c, openai):
    calls = (lambda h: c.post("/chatgpt/v1/responses", json=ASK, headers=h), lambda h: c.get("/chatgpt/v1/models", headers=h))
    # A program on this computer, or an image tag or a link on any page, names no origin. Unlike the rest of the
    # Companion, these two routes refuse it: they spend the person's plan.
    for headers in ({}, {"Origin": "https://evil.example"}, {"Origin": "null"}, {"Origin": ""}, {"Origin": "https://knowsis.vercel.app.evil.example"}, {"Referer": KNOWSIS + "/"}):
        for call in calls:
            answer = call(headers)
            assert answer.status_code == 403 and "the answer" not in answer.text and "gpt-6" not in answer.text
    # What a page elsewhere can send without asking first: a form or a no-cors POST with a plain-text body.
    assert c.post("/chatgpt/v1/responses", content=json.dumps(ASK), headers={"Origin": "https://evil.example", "Content-Type": "text/plain"}).status_code == 403
    assert c.post("/chatgpt/v1/responses", data={"model": "m"}, headers={"Origin": "https://evil.example"}).status_code == 403
    # Its preflight is refused too, so the browser never sends a JSON request for it.
    asks = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"}
    refused = c.options("/chatgpt/v1/responses", headers={"Origin": "https://evil.example", **asks})
    assert refused.status_code == 403 and "access-control-allow-origin" not in refused.headers
    assert openai.asked == []
    allowed = c.options("/chatgpt/v1/responses", headers={**FROM, **asks})
    assert allowed.status_code == 200 and allowed.headers["access-control-allow-origin"] == KNOWSIS
    assert c.post("/chatgpt/v1/responses", json=ASK, headers=FROM).headers["access-control-allow-origin"] == KNOWSIS
    assert c.get("/chatgpt/v1/responses", headers=FROM).status_code == 405 and c.post("/chatgpt/v1/models", headers=FROM).status_code == 405
    assert len(openai.asked) == 1


def test_the_models_are_the_ones_openai_lists_for_this_account(c, openai):
    listed = [{"slug": "gpt-6.1-sol", "display_name": "GPT-6.1 Sol", "visibility": "list"}, {"slug": "internal", "visibility": "hide"}, {"slug": "no-visibility"}, "odd", {"slug": "gpt-6.2-sol", "display_name": "GPT-6.2 Sol", "visibility": "list"}]
    openai.answers = [(401, {}), (200, {"models": listed})]
    answer = c.get("/chatgpt/v1/models", headers={**FROM, "Authorization": "Bearer what-the-studio-sent"})
    assert answer.status_code == 200 and answer.json() == {"models": [listed[0], listed[4]]}
    assert [(r.method, str(r.url), r.headers["authorization"]) for r in openai.asked] == [("GET", MODELS, "Bearer access-1"), ("GET", MODELS, "Bearer access-2")]
    for unreadable in ((200, {"data": []}), (200, ["gpt"]), httpx.Response(200, content=b"<html>")):
        openai.answers = [unreadable]
        answer = c.get("/chatgpt/v1/models", headers=FROM)
        assert answer.status_code == 502 and "list of models could not be read" in answer.json()["detail"]
    openai.answers = [(429, {"error": {"code": "subscription_sharing_usage_limit_exceeded"}})]
    assert c.get("/chatgpt/v1/models", headers=FROM).status_code == 429


def test_no_log_line_holds_a_token_a_request_or_an_answer(c, openai, caplog):
    caplog.set_level(logging.DEBUG)
    openai.answers = [(401, {"detail": "no"}), sse(CREATED, DELTA, COMPLETED), (400, {"error": {"code": "odd", "message": "their words"}}), cut(sse(CREATED))]
    whole = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    refused = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    cut_short = c.post("/chatgpt/v1/responses", json=ASK, headers=FROM)
    assert (whole.status_code, refused.status_code, cut_short.status_code) == (200, 400, 502)
    logged = " ".join(r.getMessage() for r in caplog.records)
    assert "api.openai.com/v1/responses" in logged  # the client's own line: the address and the status, nothing more
    for secret in ("access-1", "access-2", "refresh-1", "refresh-2", "slide 12", "Answer from the slide", "the answer", "their words", "Bearer"):
        assert secret not in logged
    assert "access-" not in whole.text + refused.text + cut_short.text


def second(signin: ChatGPT, clock) -> ChatGPT:
    """Another Companion on the same folder: its own process's lock, the same file."""
    return ChatGPT(REDIRECT, home=signin.path.parent, http=signin.http, now=clock)


def test_two_companions_on_one_folder_never_send_the_same_refresh_token(signin, openai, clock, tmp_path):
    sign_in(signin, openai)
    other = second(signin, clock)
    openai.reuse_refused, openai.slow = True, 0.3
    clock.t += 3600
    got: dict[str, object] = {}

    def call(name: str, companion: ChatGPT) -> None:
        try:
            got[name] = companion.access_token()
        except (SignInError, Unavailable) as error:
            got[name] = error

    first = threading.Thread(target=call, args=("first", signin))
    first.start()
    time.sleep(0.05)
    later = threading.Thread(target=call, args=("second", other))
    later.start()
    first.join()
    later.join()
    # The second waits for the first, then reads the token the first one just got.
    assert got == {"first": "access-2", "second": "access-2"}
    assert [form["refresh_token"] for form in openai.to(chatgpt.TOKEN) if form["grant_type"] == "refresh_token"] == ["refresh-1"]
    assert stored(tmp_path)["tokens"]["refresh_token"] == "refresh-2" and other.status()["signedIn"] is True


def test_a_refresh_token_another_companion_already_replaced_does_not_end_the_sign_in(signin, openai, clock, tmp_path):
    sign_in(signin, openai)
    clock.t += 3600
    openai.reuse_refused = True
    openai.used.add("refresh-1")  # a Companion without the lock across processes sent it first...

    def the_other_writes() -> None:  # ...and saved what it got while this one's request was on its way
        state = stored(tmp_path)
        state["tokens"] = {**state["tokens"], "access_token": "access-theirs", "refresh_token": "refresh-theirs", "expires_at": clock.t + 3600}
        (tmp_path / "chatgpt.json").write_text(json.dumps(state), encoding="utf-8")

    openai.before_refresh = the_other_writes
    assert signin.access_token() == "access-theirs"
    assert stored(tmp_path)["tokens"]["refresh_token"] == "refresh-theirs"
    # The same answer with the file unchanged still ends the sign-in, as before.
    openai.before_refresh = lambda: None
    openai.used.add("refresh-theirs")
    clock.t += 3600
    with pytest.raises(SignInError, match="has ended"):
        signin.access_token()
    assert "tokens" not in stored(tmp_path)


def test_a_companion_that_holds_the_file_too_long_is_not_waited_for_for_ever(signin, openai, clock, tmp_path, monkeypatch):
    sign_in(signin, openai)
    monkeypatch.setattr(chatgpt, "LOCK_WAIT", 0.2)
    waiting = second(signin, clock)
    with filelock.FileLock(tmp_path / "chatgpt.lock"):
        with pytest.raises(Unavailable):
            waiting.access_token()
        with pytest.raises(Unavailable):
            waiting.sign_out()
        assert waiting.status()["signedIn"] is True  # reading who is signed in waits for nobody
    assert waiting.access_token() == "access-1" and stored(tmp_path)["tokens"]["refresh_token"] == "refresh-1"


def test_the_file_is_on_the_disk_before_it_replaces_the_one_before(signin, openai, monkeypatch):
    order: list[str] = []
    fsync, replace = os.fsync, os.replace
    monkeypatch.setattr(os, "fsync", lambda fd: order.append("fsync") or fsync(fd))
    monkeypatch.setattr(os, "replace", lambda a, b: order.append("replace") or replace(a, b))
    sign_in(signin, openai)
    assert order[-2:] == ["fsync", "replace"] and order.count("fsync") == order.count("replace")
