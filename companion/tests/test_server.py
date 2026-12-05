"""The Companion's local API, with a stand-in transcriber so no model runs."""

import time
from pathlib import Path

from fastapi.testclient import TestClient

from synapse_companion.asr import Segment
from synapse_companion.server import create_app

SYNAPSE = "https://kaopunnawit.github.io"


def fake_transcriber(source: Path, opts, progress):
    progress(0.5, "Transcribing")
    return [Segment(0.0, 4.5, "สวัสดีครับ"), Segment(905.0, 912.0, "hypercalcemia")], f"fake:{source.suffix}"


def client():
    return TestClient(create_app(fake_transcriber))


def test_health_and_capabilities_answer():
    c = client()
    assert c.get("/health").json() == {"ok": True, "name": "synapse-companion", "version": c.get("/health").json()["version"], "runMode": "Synapse Local"}
    caps = c.get("/capabilities").json()
    assert {"gpus", "backends", "auto", "whisperCpp", "models"} <= caps.keys()


def test_answers_synapse_origins_and_refuses_others():
    c = client()
    ok = c.get("/health", headers={"Origin": SYNAPSE})
    assert ok.status_code == 200 and ok.headers["access-control-allow-origin"] == SYNAPSE
    assert c.get("/health", headers={"Origin": "https://evil.example"}).status_code == 403


def test_tells_chrome_a_public_page_may_reach_it():
    r = client().options(
        "/health",
        headers={"Origin": SYNAPSE, "Access-Control-Request-Method": "GET", "Access-Control-Request-Private-Network": "true"},
    )
    assert r.headers.get("access-control-allow-private-network") == "true"


def test_transcribes_an_upload_with_progress_into_lecture_format_segments():
    c = client()
    job = c.post("/transcribe", files={"file": ("lecture.mp4", b"not really a video", "video/mp4")}, headers={"Origin": SYNAPSE}).json()
    for _ in range(50):
        status = c.get(f"/transcribe/{job['id']}").json()
        if status["status"] != "running":
            break
        time.sleep(0.02)
    assert status["status"] == "done"
    assert status["progress"] == 1.0
    assert status["backend"] == "fake:.mp4"
    assert status["segments"] == [{"start": 0.0, "end": 4.5, "text": "สวัสดีครับ"}, {"start": 905.0, "end": 912.0, "text": "hypercalcemia"}]


def test_rejects_a_missing_path_and_an_unknown_backend():
    c = client()
    assert c.post("/transcribe", data={"path": "/no/such/file.mp4"}).status_code == 400
    assert c.post("/transcribe", data={"path": __file__, "backend": "magic"}).status_code == 400
