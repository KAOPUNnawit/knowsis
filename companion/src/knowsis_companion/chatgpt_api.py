"""Model calls on the person's ChatGPT plan, through the sign-in the Companion keeps (chatgpt.py).

Knowsis Studio sends OpenAI's Responses request here and the Companion sends it on with the person's token, which
never reaches the Studio. Every call is streamed from OpenAI and nothing is stored there (`store: false`), as OpenAI
asks of apps on a person's computer. No request, answer or token is logged.
"""

from __future__ import annotations

import json
from typing import Iterator

import httpx

from .chatgpt import NO_PLAN, ChatGPT, SignInError, Unavailable

API = "https://api.openai.com/v1"
# Body fields OpenAI refuses on ChatGPT plan usage (its Sign in with ChatGPT preview page, read 10 Dec 2026). They are
# left out, so a caller that sets a temperature still gets an answer.
UNSUPPORTED = ("background", "conversation", "max_output_tokens", "max_tool_calls", "metadata", "moderation", "multi_agent", "previous_response_id", "prompt", "prompt_cache_retention", "safety_identifier", "temperature", "top_logprobs", "top_p", "truncation", "user")
WAIT = httpx.Timeout(30, read=600)  # a model may think for minutes between two events

AGAIN = "OpenAI did not accept the ChatGPT sign-in. Sign out in Knowsis, then sign in with ChatGPT again."
LATER = "ChatGPT plan usage is not available for now. Try again in a moment."
CLOSED = "OpenAI refused ChatGPT plan usage for this app. Sign out and sign in with ChatGPT again; if it stays, use an API key."
CUT = "OpenAI's answer stopped before it was complete. Try again."
# OpenAI's codes for plan usage, with the status it answers them with, in Knowsis's words.
BY_CODE = {
    "subscription_sharing_user_not_eligible": (403, "ChatGPT plan usage is not available for this account or workspace. Use an API key or another Connection."),
    "subscription_sharing_usage_limit_exceeded": (429, "This ChatGPT plan has reached a usage limit for now. See https://chatgpt.com/settings/usage, or use another Connection meanwhile."),
    "subscription_sharing_usage_unavailable": (503, LATER),
    "subscription_sharing_user_unavailable": (503, LATER),
    "subscription_sharing_unsupported_capability": (400, "ChatGPT plan usage does not support something this request asks for: a model, a tool or a kind of input. Choose another model or Connection."),
    "subscription_sharing_route_not_supported": (403, CLOSED),
    "chatpass_v2_scope_not_authorized": (403, CLOSED),
    "chatpass_v2_invalid_authorization_context": (403, CLOSED),
    "subscription_sharing_invalid_user": (401, AGAIN),
}
BY_STATUS = {401: AGAIN, 403: "OpenAI refused ChatGPT plan usage for this request. Use an API key or another Connection.", 503: LATER}


class Refused(Exception):
    """A model call that got no answer: the status to answer with, and a sentence for the person."""

    def __init__(self, status: int, said: str, code: str | None = None, param: str | None = None):
        super().__init__(said)
        self.status, self.code, self.param = status, code, param

    def body(self) -> dict:
        # Both shapes: the Companion's own "detail", and OpenAI's "error", which the Studio's OpenAI client reads.
        return {"detail": str(self), "error": {"message": str(self), "type": "chatgpt_plan", "code": self.code, "param": self.param}}


def _refused(status: int | None, problem: object, token: str, otherwise: str) -> Refused:
    """OpenAI's refusal in Knowsis's words. Its own message is repeated only for a code not known here, and only when
    it is short and holds no token. `status` is OpenAI's, or None for a failure inside a stream."""
    problem = problem if isinstance(problem, dict) else {}
    error = problem["error"] if isinstance(problem.get("error"), dict) else problem
    code, param, message = (error.get(key) if isinstance(error.get(key), str) and len(error[key]) <= 300 else None for key in ("code", "param", "message"))
    known = BY_CODE.get(code)
    said = known[1] if known else BY_STATUS.get(status) or otherwise + (f" It said: {message}" if message and token not in message else "")
    return Refused(status if status and status >= 400 else known[0] if known else 502, said, code, param)


def _json(answer: httpx.Response) -> object:
    """An answer's whole body as JSON, or None when it is something else. The answer is closed either way."""
    try:
        return json.loads(answer.read())
    except ValueError:
        return None
    finally:
        answer.close()


def _open(signin: ChatGPT, method: str, url: str, body: dict | None = None) -> tuple[httpx.Response, str]:
    """Sends one call with the person's token and answers OpenAI's open 200. A 401 renews the token once, whatever
    this computer's clock says of it, and the call is sent once more; a redirect is never followed."""
    refused = None
    while True:
        try:
            token = signin.access_token(refused)
        except SignInError as error:
            raise Refused(403 if str(error) == NO_PLAN else 401, str(error)) from None
        except Unavailable as error:
            raise Refused(503, str(error)) from None
        try:
            answer = signin.http.send(signin.http.build_request(method, url, json=body, headers={"Authorization": f"Bearer {token}"}, timeout=WAIT), stream=True)
            if answer.status_code == 200:
                return answer, token
            problem = _json(answer)
        except httpx.HTTPError:
            raise Refused(502, "OpenAI could not be reached. Check the connection, then try again.") from None
        if answer.status_code != 401 or refused:
            raise _refused(answer.status_code, problem, token, f"OpenAI did not take this request ({answer.status_code}).")
        refused = token


def _events(answer: httpx.Response) -> Iterator[bytes]:
    """OpenAI's events as they arrive. A connection that breaks ends in an error event, so the caller is told."""
    try:
        yield from answer.iter_bytes()
    except httpx.HTTPError:
        yield f"event: error\ndata: {json.dumps({'type': 'error', 'code': 'stream_cut', 'message': CUT})}\n\n".encode()
    finally:
        answer.close()


def _whole(answer: httpx.Response, token: str) -> dict:
    """The finished response, for a caller that asked for no stream. Only response.completed is an answer."""
    try:
        for line in answer.iter_lines():
            try:
                event = json.loads(line[5:]) if line.startswith("data:") else None
            except ValueError:
                continue
            kind = event.get("type") if isinstance(event, dict) else None
            if kind == "response.completed" and isinstance(event.get("response"), dict):
                return event["response"]
            if kind in ("response.failed", "response.incomplete", "error"):
                raise _refused(None, event.get("response") if kind != "error" else event, token, "OpenAI could not finish this answer.")
    except httpx.HTTPError:
        pass
    finally:
        answer.close()
    raise Refused(502, CUT)


def responses(signin: ChatGPT, body: object) -> dict | Iterator[bytes]:
    """One Responses call on the person's plan: OpenAI's events when the caller asked for a stream, else the response."""
    if not isinstance(body, dict) or not isinstance(body.get("input"), list):
        raise Refused(400, 'Send a JSON object whose "input" is a list of items.')
    if any(isinstance(item, dict) and item.get("role") == "system" for item in body["input"]):
        raise Refused(400, 'Put system text in "instructions": OpenAI refuses an input item whose role is "system" on ChatGPT plan usage.')
    sent = {key: value for key, value in body.items() if key not in UNSUPPORTED} | {"store": False, "stream": True}
    answer, token = _open(signin, "POST", f"{API}/responses", sent)
    return _events(answer) if body.get("stream") is True else _whole(answer, token)


def models(signin: ChatGPT) -> dict:
    """The models OpenAI lists for the signed-in account."""
    try:
        listed = _json(_open(signin, "GET", f"{API}/models")[0])
    except httpx.HTTPError:
        listed = None
    if not isinstance(listed, dict) or not isinstance(listed.get("models"), list):
        raise Refused(502, "OpenAI's list of models could not be read. Try again in a moment.")
    return {"models": [model for model in listed["models"] if isinstance(model, dict) and model.get("visibility") == "list"]}
