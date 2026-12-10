"""Sign in with ChatGPT for the Knowsis App, through OpenAI's own flow for open-source apps on a person's computer.

The browser goes to OpenAI's page and comes back to this computer (127.0.0.1) with a one-use code; the Companion
exchanges it with PKCE and no client secret. Tokens stay in one file under the person's own folder. They are never
logged, never put in an address and never given to the Studio. Nothing here reads another app's sign-in (ADR 0002).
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
from pathlib import Path
from typing import Callable, Mapping
from urllib.parse import urlencode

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

NOT_STARTED = "This sign-in was not started here, or it was used or left too long. Start it again from Knowsis."
NEEDED = "Sign in with ChatGPT again: the earlier sign-in has ended."


class SignInError(Exception):
    """Why a sign-in did not finish, or why one is needed, as a sentence for the person."""


class Unavailable(Exception):
    """OpenAI could not be reached or did not answer for now. The sign-in is kept; try again later."""


def _same(given: str, kept: str) -> bool:
    return secrets.compare_digest(given.encode(), kept.encode())


class ChatGPT:
    def __init__(self, redirect_uri: str, home: Path | None = None, http: httpx.Client | None = None, now: Callable[[], float] = time.time, sleep: Callable[[float], None] = time.sleep):
        self.redirect_uri = redirect_uri
        self.path = Path(home or os.environ.get("KNOWSIS_HOME") or Path.home() / ".knowsis") / "chatgpt.json"
        self.http = http or httpx.Client(timeout=30)
        self.now, self.sleep = now, sleep
        self.pending: dict | None = None
        # One lock for the file and the attempt, so two requests never send the same rotating refresh token.
        self.lock = threading.Lock()

    def _read(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def _write(self, state: dict) -> None:
        """Replaces the file in one step. mkstemp makes it readable by its owner only (0600) where the OS has modes."""
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        handle, temporary = tempfile.mkstemp(dir=self.path.parent, prefix=".chatgpt-")
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            json.dump(state, out)
        os.replace(temporary, self.path)

    def status(self) -> dict:
        state = self._read()
        tokens = state.get("tokens")
        return {"signedIn": bool(tokens), "email": state.get("account", {}).get("email") if tokens else None, "planUsage": bool(tokens) and PLAN in tokens["scopes"]}

    def begin(self) -> str:
        """Starts a sign-in, in place of any still waiting, and answers the address of OpenAI's page to open."""
        with self.lock:
            state = self._read()
            if "host_id" not in state:
                state["host_id"] = f"urn:uuid:{uuid.uuid4()}"
                self._write(state)
            verifier = secrets.token_urlsafe(64)
            self.pending = {"state": secrets.token_urlsafe(32), "nonce": secrets.token_urlsafe(32), "verifier": verifier, "until": self.now() + ATTEMPT_LASTS}
            client = state.get("client_id")
            return f"{AUTHORIZE}?" + urlencode({
                "client_id": client or FIRST_CLIENT,
                **({} if client else {"agent_name_hint": "Knowsis"}),
                "ext_agent_host_id": state["host_id"],
                "response_type": "code",
                "redirect_uri": self.redirect_uri,
                "scope": SCOPE,
                "resource": RESOURCE,
                "state": self.pending["state"],
                "nonce": self.pending["nonce"],
                "code_challenge_method": "S256",
                "code_challenge": base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode(),
            })

    def finish(self, query: Mapping[str, str]) -> dict:
        """Ends the sign-in a callback belongs to. A callback without that attempt's state changes nothing."""
        with self.lock:
            attempt = self.pending
            if not attempt or self.now() > attempt["until"] or not _same(query.get("state", ""), attempt["state"]):
                raise SignInError(NOT_STARTED)
            self.pending = None
            state = self._read()
            client = query.get("client_id") or state.get("client_id")
            if query.get("error") or not query.get("code"):
                raise SignInError("ChatGPT sign-in was declined, so nothing was connected." if query.get("error") == "access_denied" else "OpenAI's page came back without a sign-in. Start it again from Knowsis.")
            if not client or client != state.get("client_id", client):
                raise SignInError("OpenAI's page came back for another app than this one. Start the sign-in again from Knowsis.")
            form = {"grant_type": "authorization_code", "client_id": client, "code": query["code"], "code_verifier": attempt["verifier"], "redirect_uri": self.redirect_uri, "resource": RESOURCE}
            try:
                answer = self.http.post(TOKEN, data=form)
                if answer.status_code != 200:
                    raise SignInError("OpenAI did not accept the sign-in. Start it again from Knowsis.")
                tokens = answer.json()
                keys = jwt.PyJWKSet.from_dict(self.http.get(JWKS).json())
                key = keys[jwt.get_unverified_header(tokens["id_token"])["kid"]]
                who = jwt.decode(tokens["id_token"], key.key, algorithms=["RS256"], audience=client, issuer=ISSUER, leeway=60, options={"require": ["exp", "sub"]})
                if not _same(str(who.get("nonce", "")), attempt["nonce"]):
                    raise jwt.InvalidTokenError("nonce")
            except httpx.HTTPError:
                raise Unavailable("OpenAI could not be reached. Check the connection, then start the sign-in again.") from None
            except (jwt.PyJWTError, KeyError, ValueError):
                raise SignInError("OpenAI's answer could not be checked, so nobody was signed in. Start it again from Knowsis.") from None
            self._write({**state, "client_id": client, "account": {"sub": who["sub"], "email": who.get("email")}, "tokens": self._kept(tokens)})
            return self.status()

    def _kept(self, tokens: dict) -> dict:
        return {
            "access_token": tokens["access_token"],
            "refresh_token": tokens["refresh_token"],
            "token_type": tokens.get("token_type", "Bearer"),
            "expires_at": self.now() + tokens["expires_in"],
            "scopes": tokens.get("scope", "").split(),
        }

    def access_token(self) -> str:
        """The token for a model call on the person's ChatGPT plan, replaced first when it is near its end."""
        with self.lock:
            state = self._read()
            tokens = state.get("tokens")
            if not tokens:
                raise SignInError("Sign in with ChatGPT first.")
            if PLAN not in tokens["scopes"]:
                raise SignInError("This sign-in does not include ChatGPT plan usage. Sign in again and allow it, or use an API key.")
            if tokens["expires_at"] - self.now() > REFRESH_BEFORE:
                return tokens["access_token"]
            form = {"grant_type": "refresh_token", "client_id": state["client_id"], "refresh_token": tokens["refresh_token"], "resource": RESOURCE}
            try:
                answer = self.http.post(TOKEN, data=form)
                body = answer.json() if answer.content else {}
            except (httpx.HTTPError, ValueError):
                raise Unavailable("OpenAI could not be reached to renew the ChatGPT sign-in. Try again in a moment.") from None
            error = body.get("error") if isinstance(body, dict) else None
            if answer.status_code == 200 and isinstance(body, dict) and {"access_token", "expires_in"} <= body.keys():
                # OpenAI rotates the refresh token on every refresh; the old one and the old scopes stay only if it sent none.
                self._write({**state, "tokens": self._kept({"scope": " ".join(tokens["scopes"]), "refresh_token": tokens["refresh_token"], **body})})
                return body["access_token"]
            if 400 <= answer.status_code < 500 and (error.get("code") if isinstance(error, dict) else error) in ENDED:
                self._write({k: v for k, v in state.items() if k != "tokens"})
                raise SignInError(NEEDED)
            raise Unavailable("OpenAI did not renew the ChatGPT sign-in for now. Try again in a moment.")

    def sign_out(self) -> bool:
        """Forgets the tokens and asks OpenAI to end the sign-in. False when OpenAI never confirmed that it did."""
        with self.lock:
            state = self._read()
            tokens = state.pop("tokens", None)
            if not tokens:
                return True
            confirmed = False
            for wait in (0, 0.5, 2):
                self.sleep(wait)
                try:
                    confirmed = self.http.post(REVOKE, data={"token": tokens["refresh_token"], "token_type_hint": "refresh_token", "client_id": state["client_id"]}).status_code == 200
                except httpx.HTTPError:
                    pass
                if confirmed:
                    break
            # The client id and the host id stay: OpenAI keeps the registration, and the next sign-in names it.
            self._write(state)
            return confirmed
