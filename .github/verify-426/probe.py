# Runs inside the frozen Knowsis App (through the multiprocessing helper door), to check what the ChatGPT sign-in needs.
import json
import os
import sys

print("PROBE-OK frozen", getattr(sys, "frozen", False), sys.executable, sys.version.split()[0])
import webbrowser

b = webbrowser.get()
print("PROBE webbrowser", type(b).__name__, getattr(b, "name", None), webbrowser._tryorder[:6])
import jwt
import jwt.algorithms

print("PROBE jwt has_crypto", jwt.algorithms.has_crypto)
from cryptography.hazmat.primitives.asymmetric import rsa

key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
jwk["kid"] = "k1"
token = jwt.encode({"sub": "s", "nonce": "n", "aud": "c", "iss": "https://auth.openai.com", "exp": 4102444800}, key, algorithm="RS256", headers={"kid": "k1"})
keys = jwt.PyJWKSet.from_dict({"keys": [jwk]})
who = jwt.decode(token, keys[jwt.get_unverified_header(token)["kid"]].key, algorithms=["RS256"], audience="c", issuer="https://auth.openai.com", leeway=60, options={"require": ["exp", "sub"]})
print("PROBE RS256 check as the sign-in does it:", who["sub"] == "s")
import certifi
import httpx

print("PROBE certifi", certifi.where(), os.path.exists(certifi.where()))
httpx.Client(timeout=30)
httpx.AsyncClient()
print("PROBE httpx clients made")
import filelock

print("PROBE filelock", filelock.__version__)
from knowsis_companion.chatgpt import ChatGPT  # noqa: F401

print("PROBE ChatGPT imports")
url = os.environ.get("PROBE_URL")
if url:
    print("PROBE webbrowser.open returned", webbrowser.open(url))
