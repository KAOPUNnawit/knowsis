"""Sign in with ChatGPT for the Knowsis App, through OpenAI's own flow for apps on a person's computer.

The Companion opens OpenAI's page in the person's browser, which comes back to this computer (127.0.0.1) with a
one-use code; the Companion exchanges it with PKCE and no client secret. Tokens stay in one file under the person's
own folder. They are never logged, never put in an address and never given to the Studio, and neither is the address
of OpenAI's page. Nothing here reads another app's sign-in (ADR 0002).
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import tempfile
import threading
import time
import uuid
import webbrowser
from contextlib import contextmanager
from pathlib import Path
from typing import Callable, Mapping
from urllib.parse import urlencode

import filelock
import httpx
import jwt

ISSUER = "https://auth.openai.com"
AUTHORIZE = f"{ISSUER}/api/accounts/authorize"
TOKEN = f"{ISSUER}/api/accounts/oauth/token"
REVOKE = f"{ISSUER}/api/accounts/oauth/revoke"
JWKS = f"{ISSUER}/.well-known/jwks.json"
RESOURCE = "https://api.openai.com/v1"
PLAN = "chatgpt.tokens.use.direct"
SCOPE = f"openid profile email offline_access resource.invoke {PLAN}"
# OpenAI answers a client id of this computer's own, bound to the person, to the first sign-in under this one.
FIRST_CLIENT = "dynamic_agent_client"
# Refresh answers after which the refresh token is of no more use, so the person signs in again.
ENDED = {"invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"}
REFRESH_BEFORE = 300  # seconds of an access token's hour left when it is replaced
ATTEMPT_LASTS = 600  # seconds a started sign-in waits for its callback
ATTEMPT_ALONE = 30  # seconds in which no other sign-in may take its place
LOCK_WAIT = 60  # seconds a sign-in waits for another Companion that holds the sign-in's file
SHORT_WAIT = 5  # seconds a model call and sign-out wait for it before they say so
RENEWED_LATELY = 60  # seconds in which a 401 to a token this Companion just got renews nothing

NOT_STARTED = "This sign-in was not started here, or it was used or left too long. Start it again from Knowsis."
UNCHECKED = "OpenAI's answer could not be checked, so nobody was signed in. Start it again from Knowsis."
NO_PLAN = "This sign-in does not include ChatGPT plan usage. Sign in again and allow it, or use an API key."
FILE = "The ChatGPT sign-in could not be saved or read on this computer. Try again in a moment."
BUSY = "The ChatGPT sign-in's file is in use by another Knowsis App on this computer. Try again in a moment."
STR, NUM, OPT = (str,), (int, float), (str, type(None))


class SignInError(Exception):
    """Why a sign-in did not finish, or why one is needed, as a sentence for the person."""


class Unavailable(Exception):
    """OpenAI or the sign-in's file did not answer for now. The sign-in is kept; try again later."""


def _same(given: str, kept: str) -> bool:
    return secrets.compare_digest(given.encode(), kept.encode())


def _is(value: object, **shape: tuple) -> bool:
    """Whether value is a dict whose named entries have exactly these types. A missing entry counts as None."""
    return isinstance(value, dict) and all(type(value.get(key)) in types for key, types in shape.items())


def _patiently(act: Callable, *args: object):
    """Windows refuses a file that another program has open for a moment, so try a few times, 50 ms apart."""
    for tries_left in (5, 4, 3, 2, 1, 0):
        try:
            return act(*args)
        except PermissionError:
            if not tries_left:
                raise
            time.sleep(0.05)


def _status(state: dict) -> dict:
    tokens = state.get("tokens")
    return {"signedIn": bool(tokens), "email": state["account"].get("email") if tokens else None, "planUsage": bool(tokens) and PLAN in tokens["scopes"]}


class ChatGPT:
    def __init__(self, redirect_uri: str, home: Path | None = None, http: httpx.Client | None = None, now: Callable[[], float] = time.time, browser: Callable[[str], bool] | None = None):
        self.redirect_uri = redirect_uri
        self.path = Path(home or os.environ.get("KNOWSIS_HOME") or Path.home() / ".knowsis").expanduser().resolve() / "chatgpt.json"
        self.http = http or httpx.Client(timeout=30)
        self.api = httpx.AsyncClient()  # model calls (chatgpt_api.py)
        self.now, self.browser = now, browser or webbrowser.open
        self.pending: dict | None = None
        # One lock for the file and the attempt: a reader never meets a half-made write, and two requests never
        # send the same rotating refresh token. A second lock, a file beside the sign-in's, holds across processes.
        self.lock = threading.Lock()
        self.across = filelock.FileLock(self.path.with_name("chatgpt.lock"), timeout=LOCK_WAIT)
        self.renewed = ("", 0.0)  # the access token this Companion got last from a renewal, and when
        self.listed: tuple | None = None  # the list of models OpenAI gave last: whose, until when, the list (chatgpt_api.py)

    @contextmanager
    def _held(self, wait: float | None = None):
        """One caller at a time on the sign-in's file, in this Companion and in any other that shares the folder:
        the second one waits, then reads what the first one wrote. The file lock holds across threads too, and the
        lock in this process is taken only once it is held, so the status never waits behind a waiter."""
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            self.across.acquire(timeout=LOCK_WAIT if wait is None else wait)
        except filelock.Timeout:
            raise Unavailable(BUSY) from None
        except OSError:
            raise Unavailable(FILE) from None
        try:
            with self.lock:
                yield
        finally:
            self.across.release()

    def _read(self) -> dict:
        """The saved sign-in. A file the Companion would not have written is set aside beside it, never written over."""
        try:
            try:
                state = json.loads(_patiently(self.path.read_bytes))
            except ValueError:
                state = None
            account, tokens = (state.get("account"), state.get("tokens")) if isinstance(state, dict) else (None, None)
            if (
                _is(state, host_id=OPT, client_id=OPT)
                and (account is None or _is(account, sub=STR, email=OPT))
                and (tokens is None or (account and state.get("client_id") and _is(tokens, access_token=STR, refresh_token=STR, token_type=STR, expires_at=NUM, scopes=(list,))))
            ):
                return {key: value for key, value in state.items() if value is not None}
            _patiently(os.replace, self.path, self.path.with_name(f"chatgpt.broken-{int(self.now())}-{secrets.token_hex(4)}.json"))
        except FileNotFoundError:
            pass
        except OSError:
            raise Unavailable(FILE) from None
        return {}

    def _write(self, state: dict) -> None:
        """Replaces the file in one step. mkstemp makes it readable by its owner only (0600) on macOS and Linux."""
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            handle, temporary = tempfile.mkstemp(dir=self.path.parent, prefix=".chatgpt-")
            try:
                with os.fdopen(handle, "w", encoding="utf-8") as out:
                    json.dump(state, out)
                    out.flush()
                    os.fsync(out.fileno())  # on the disk before it replaces the file before
                _patiently(os.replace, temporary, self.path)
            finally:
                Path(temporary).unlink(missing_ok=True)  # a write that failed leaves no second copy of the tokens
        except OSError:
            raise Unavailable(FILE) from None

    def renewed_lately(self, token: str) -> bool:
        return self.renewed[0] == token and self.now() - self.renewed[1] < RENEWED_LATELY

    def status(self) -> dict:
        with self.lock:
            return _status(self._read())

    def list_owner(self) -> tuple[str, float] | None:
        """Whose list of models a call gets now: the account, and when its token ends, which every sign-in and renewal
        changes, here or in another Companion on the same file. It holds no token. None without plan usage."""
        with self.lock:
            state = self._read()
        tokens = state.get("tokens")
        return (state["account"]["sub"], tokens["expires_at"]) if tokens and PLAN in tokens["scopes"] else None

    def begin(self) -> bool:
        """Starts a sign-in, in place of any still waiting, and opens OpenAI's page in the person's browser.

        The page's address carries the attempt's state, so it goes to the browser and is never answered or logged:
        whoever could read it could finish the sign-in with an account of their own. False when no browser opened.
        A sign-in started in the last half minute is left alone: a page that asks again and again can neither fill
        the browser with tabs nor take the place of the sign-in the person is in the middle of.
        """
        with self._held():
            if self.pending and self.now() < self.pending["until"] - ATTEMPT_LASTS + ATTEMPT_ALONE:
                raise SignInError("A ChatGPT sign-in is already open in the browser. Finish it there, or try again in half a minute.")
            state = self._read()
            if "host_id" not in state:
                state["host_id"] = f"urn:uuid:{uuid.uuid4()}"
                self._write(state)
            verifier = secrets.token_urlsafe(64)
            self.pending = attempt = {"state": secrets.token_urlsafe(32), "nonce": secrets.token_urlsafe(32), "verifier": verifier, "until": self.now() + ATTEMPT_LASTS}
            client = state.get("client_id")
            url = f"{AUTHORIZE}?" + urlencode({
                "client_id": client or FIRST_CLIENT,
                **({} if client else {"agent_name_hint": "Knowsis"}),
                "ext_agent_host_id": state["host_id"],
                "response_type": "code",
                "redirect_uri": self.redirect_uri,
                "scope": SCOPE,
                "resource": RESOURCE,
                "state": attempt["state"],
                "nonce": attempt["nonce"],
                "code_challenge_method": "S256",
                "code_challenge": base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode(),
            })
        try:
            opened = bool(self.browser(url))
        except Exception:  # webbrowser raises its own error when it finds no browser
            opened = False
        with self.lock:
            if not opened and self.pending is attempt:
                self.pending = None
        return opened

    def finish(self, query: Mapping[str, str]) -> dict:
        """Ends the sign-in a callback belongs to. A callback without that attempt's state changes nothing."""
        with self._held():
            attempt = self.pending
            if not attempt or self.now() > attempt["until"] or not _same(query.get("state", ""), attempt["state"]):
                raise SignInError(NOT_STARTED)
            self.pending = None
            state = self._read()
            client = query.get("client_id") or state.get("client_id")
            if query.get("error") or not query.get("code"):
                raise SignInError("ChatGPT sign-in was declined, so nothing was connected." if query.get("error") == "access_denied" else "OpenAI's page came back without a sign-in. Start it again from Knowsis.")
            if not client or client == FIRST_CLIENT or client != state.get("client_id", client):
                raise SignInError("OpenAI's page came back for another app than this one. Start the sign-in again from Knowsis.")
            form = {"grant_type": "authorization_code", "client_id": client, "code": query["code"], "code_verifier": attempt["verifier"], "redirect_uri": self.redirect_uri, "resource": RESOURCE}
            try:
                answer = self.http.post(TOKEN, data=form)
                if answer.status_code != 200:
                    raise SignInError("OpenAI did not accept the sign-in. Start it again from Knowsis.")
                body, keys = answer.json(), self.http.get(JWKS).json()
                tokens = self._kept(body)
                if not _is(body, id_token=STR) or not _is(keys, keys=(list,)):
                    raise ValueError
                key = jwt.PyJWKSet.from_dict(keys)[jwt.get_unverified_header(body["id_token"])["kid"]]
                who = jwt.decode(body["id_token"], key.key, algorithms=["RS256"], audience=client, issuer=ISSUER, leeway=60, options={"require": ["exp", "sub"]})
                if not _is(who, sub=STR, nonce=STR, email=OPT) or not _same(who["nonce"], attempt["nonce"]):
                    raise ValueError
            except httpx.HTTPError:
                raise Unavailable("OpenAI could not be reached. Check the connection, then start the sign-in again.") from None
            except (jwt.PyJWTError, KeyError, ValueError, TypeError):
                raise SignInError(UNCHECKED) from None
            if "tokens" in state and state["account"]["sub"] != who["sub"]:
                raise SignInError("Another ChatGPT account is signed in here. Sign out in Knowsis first, then sign in again.")
            state = {**state, "client_id": client, "account": {"sub": who["sub"], "email": who.get("email")}, "tokens": tokens}
            self._write(state)
            self.listed = None
            return _status(state)

    def _kept(self, body: object, before: dict | None = None) -> dict:
        """A token answer in the shape the file keeps. ValueError when OpenAI's answer is of another shape."""
        if not _is(body, access_token=STR, refresh_token=OPT if before else STR, expires_in=NUM, token_type=OPT, scope=OPT):
            raise ValueError
        return {
            "access_token": body["access_token"],
            # OpenAI rotates the refresh token on every refresh; the one before and its scopes stay only if it sent none.
            "refresh_token": body.get("refresh_token") or before["refresh_token"],
            "token_type": body.get("token_type") or "Bearer",
            "expires_at": self.now() + body["expires_in"],
            "scopes": body["scope"].split() if body.get("scope") is not None else (before or {}).get("scopes", []),
        }

    def access_token(self, refused: str | None = None) -> str:
        """The token for a model call on the person's ChatGPT plan, replaced first when it is near its end.

        `refused` is a token OpenAI has just answered 401 to: it is replaced whatever this computer's clock says.
        """
        with self._held(SHORT_WAIT):  # a model call says soon that the file is in use
            state = self._read()
            tokens = state.get("tokens")
            if not tokens:
                raise SignInError("Sign in with ChatGPT first.")
            if PLAN in tokens["scopes"] and (tokens["expires_at"] - self.now() <= REFRESH_BEFORE or tokens["access_token"] == refused):
                tokens = self._refresh(state)
            if PLAN not in tokens["scopes"]:
                raise SignInError(NO_PLAN)
            return tokens["access_token"]

    def _refresh(self, state: dict) -> dict:
        form = {"grant_type": "refresh_token", "client_id": state["client_id"], "refresh_token": state["tokens"]["refresh_token"], "resource": RESOURCE}
        try:
            answer = self.http.post(TOKEN, data=form)
            body = answer.json()
            if answer.status_code == 200:
                tokens = self._kept(body, state["tokens"])
                self.renewed = (tokens["access_token"], self.now())
                # A renewal the file cannot take is lost and the next one ends the sign-in: kept in this Companion, it
                # would come back over another Companion's sign-out or sign-in.
                self._write({**state, "tokens": tokens})
                return tokens
        except (httpx.HTTPError, ValueError):
            raise Unavailable("OpenAI could not be reached to renew the ChatGPT sign-in. Try again in a moment.") from None
        error = body.get("error") if isinstance(body, dict) else None
        code = error.get("code") if isinstance(error, dict) else error
        if 400 <= answer.status_code < 500 and isinstance(code, str) and code in ENDED:
            fresh = self._read().get("tokens")
            if fresh and fresh["refresh_token"] != form["refresh_token"]:
                return fresh  # a Companion without the lock across processes renewed it meanwhile: its tokens are the ones
            self._write({key: value for key, value in state.items() if key != "tokens"})
            raise SignInError("Sign in with ChatGPT again: the earlier sign-in has ended.")
        raise Unavailable("OpenAI did not renew the ChatGPT sign-in for now. Try again in a moment.")

    def sign_out(self) -> bool:
        """Forgets the tokens and any sign-in still waiting, then asks OpenAI to end the sign-in.

        False when OpenAI did not confirm: the tokens are gone from this computer either way. The client id and the
        host id stay, because OpenAI keeps the registration and the next sign-in names it.
        """
        with self._held(SHORT_WAIT):  # then it says the file is in use, and changes nothing
            self.pending = self.listed = None
            state = self._read()
            tokens = state.pop("tokens", None)
            if not tokens:
                return True
            self._write(state)
        # The file is cleared, so the refresh token lives on here only for these tries. OpenAI asks for another try
        # after a network error or a 5xx, and for none after a 4xx.
        for wait in (0.5, 2, 0):
            try:
                answer = self.http.post(REVOKE, data={"token": tokens["refresh_token"], "token_type_hint": "refresh_token", "client_id": state["client_id"]}, timeout=10)
                if answer.status_code < 500:
                    return answer.is_success
            except httpx.HTTPError:
                pass
            time.sleep(wait)
        return False
