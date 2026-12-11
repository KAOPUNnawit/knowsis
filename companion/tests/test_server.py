"""The Companion's local API, with a stand-in transcriber so no model runs."""

import logging
import socket
import threading
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from knowsis_companion.asr import AsrOptions, Segment
from knowsis_companion.server import create_app, default_transcriber, server
from knowsis_companion.sources import BROWSERS, NO_AUDIO, Fetched, SourceError

KNOWSIS = "https://kaopunnawit.github.io"


def fake_transcriber(source: Path, opts, progress):
    progress(0.5, "Transcribing")
    return [Segment(0.0, 4.5, "สวัสดีครับ"), Segment(905.0, 912.0, "hypercalcemia")], f"fake:{source.suffix}"


def client():
    return TestClient(create_app(fake_transcriber), base_url="http://127.0.0.1:8780")


def test_health_and_capabilities_answer():
    c = client()
    assert c.get("/health").json() == {"ok": True, "name": "knowsis-companion", "version": c.get("/health").json()["version"], "runMode": "Knowsis App"}
    caps = c.get("/capabilities").json()
    assert {"gpus", "backends", "auto", "whisperCpp", "models"} <= caps.keys()
    assert caps["cookieBrowsers"] == list(BROWSERS)


def test_runs_on_another_thread_and_stops_when_asked_which_frees_its_port(monkeypatch, tmp_path):
    # The Knowsis App on macOS keeps its window on the main thread and the server on another one.
    monkeypatch.setenv("KNOWSIS_HOME", str(tmp_path))
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    companion = server(port=port)
    serving = threading.Thread(target=companion.run, daemon=True)
    serving.start()
    for _ in range(200):
        if companion.started:
            break
        time.sleep(0.05)
    assert httpx.get(f"http://127.0.0.1:{port}/health", trust_env=False).json()["runMode"] == "Knowsis App"
    companion.should_exit = True
    serving.join(timeout=10)
    assert not serving.is_alive()
    with pytest.raises(httpx.ConnectError):
        httpx.get(f"http://127.0.0.1:{port}/health", trust_env=False, timeout=5)


def test_answers_knowsis_origins_and_refuses_others():
    c = client()
    ok = c.get("/health", headers={"Origin": KNOWSIS})
    assert ok.status_code == 200 and ok.headers["access-control-allow-origin"] == KNOWSIS
    assert c.get("/health", headers={"Origin": "https://knowsis.vercel.app"}).status_code == 200
    assert c.get("/health", headers={"Origin": "https://evil.example"}).status_code == 403


def test_answers_only_this_computer_s_own_names_so_a_rebound_domain_cannot_reach_it():
    c = client()
    assert c.get("/health", headers={"Host": "localhost:8780"}).status_code == 200
    assert c.get("/health", headers={"Host": "[::1]:8780"}).status_code == 200
    assert c.get("/health", headers={"Host": "rebound.example:8780"}).status_code == 400


def test_takes_a_file_path_only_from_this_computer_not_from_a_web_page():
    c = client()
    assert c.post("/transcribe", data={"path": __file__}, headers={"Origin": KNOWSIS}).status_code == 403
    assert c.post("/transcribe", data={"path": __file__}).status_code == 200


def test_tells_chrome_a_public_page_may_reach_it():
    r = client().options(
        "/health",
        headers={"Origin": KNOWSIS, "Access-Control-Request-Method": "GET", "Access-Control-Request-Private-Network": "true"},
    )
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-private-network") == "true"


def test_transcribes_an_upload_with_progress_into_lecture_format_segments():
    c = client()
    job = c.post("/transcribe", files={"file": ("lecture.mp4", b"not really a video", "video/mp4")}, headers={"Origin": KNOWSIS}).json()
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


ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456"


def lecture_client(fetcher):
    return TestClient(create_app(fake_transcriber, fetcher), base_url="http://127.0.0.1:8780")


def finished(c, job_id):
    for _ in range(100):
        status = c.get(f"/transcribe/{job_id}").json()
        if status["status"] != "running":
            return status
        time.sleep(0.02)
    raise AssertionError("the job never finished")


@pytest.mark.parametrize(
    ("link", "kind", "url", "title"),
    [
        ("https://youtu.be/dQw4w9WgXcQ", "youtube", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "NS I"),
        (f"https://drive.google.com/file/d/{ID}/view?usp=sharing", "drive", f"https://drive.google.com/file/d/{ID}/view", "NS I"),
        ("https://x.md.chula.ac.th/aculearn-idm/v7/index.html?author=Dr+A&modulename=NS_01", "mdcu", "https://cdn.md.chula.ac.th/content/Dr%20A/NS_01/media/2.mp4", "NS_01"),
        ("https://cdn.example.org/lecture.mp4", "file", "https://cdn.example.org/lecture.mp4", "NS I"),
        ("https://cdn.example.org/live/master.m3u8", "hls", "https://cdn.example.org/live/master.m3u8", "NS I"),
    ],
)
def test_each_kind_of_link_is_fetched_then_transcribed_with_its_own_progress(link, kind, url, title):
    release, opened = threading.Event(), []

    def fetcher(source, browser, folder, progress):
        opened.append((source.kind, source.url, browser, folder))
        progress(0.5, "Downloading: 50%")
        release.wait(5)
        media = folder / "abc.m4a"
        media.write_bytes(b"audio")
        return Fetched(media, "NS I", 90.5)

    c = lecture_client(fetcher)
    job = c.post("/transcribe", data={"link": link, "browser": "firefox"}, headers={"Origin": KNOWSIS}).json()
    for _ in range(100):
        midway = c.get(f"/transcribe/{job['id']}").json()
        if midway["message"] == "Downloading: 50%":
            break
        time.sleep(0.02)
    assert midway["status"] == "running" and midway["progress"] == pytest.approx(0.1)
    release.set()
    done = finished(c, job["id"])
    assert (opened[0][:3]) == (kind, url, "firefox")
    assert done["status"] == "done" and done["progress"] == 1.0
    assert done["backend"] == "fake:.m4a"
    assert (done["title"], done["durationSec"]) == (title, 90.5)
    assert [s["text"] for s in done["segments"]] == ["สวัสดีครับ", "hypercalcemia"]
    for _ in range(50):
        if not opened[0][3].exists():
            break
        time.sleep(0.02)
    assert not opened[0][3].exists()


def test_a_lecture_from_a_link_starts_without_a_browser_and_hands_the_fetcher_none():
    seen = []

    def fetcher(source, browser, folder, progress):
        seen.append(browser)
        return Fetched(folder / "a.m4a", None, None)

    c = lecture_client(fetcher)
    done = finished(c, c.post("/transcribe", data={"link": "https://cdn.example.org/a.mp4"}).json()["id"])
    assert seen == [None] and done["status"] == "done" and done["title"] is None and done["durationSec"] is None


@pytest.mark.parametrize(
    ("data", "message"),
    [
        ({"link": "lecture.mp4"}, "Paste a link that starts with http:// or https://."),
        ({"link": "https://www.youtube.com/@channel"}, "That YouTube link is not a single video. Open the video itself and copy its link."),
        ({"link": "https://cdn.example.org/a.mp4", "browser": "netscape"}, "Unknown browser netscape."),
        ({}, "Send a file, a path or a link."),
    ],
)
def test_a_link_that_cannot_be_started_is_refused_in_plain_words(data, message):
    r = lecture_client(lambda *a: pytest.fail("nothing to fetch")).post("/transcribe", data=data)
    assert (r.status_code, r.json()["detail"]) == (400, message)


def test_a_link_the_fetcher_cannot_read_ends_the_job_with_our_words_and_none_of_the_sign_in(caplog, capsys):
    secret = "SID=s3cret-session"

    def fetcher(source, browser, folder, progress):
        raise RuntimeError(f"ERROR: [youtube] abc: Private video. Cookie: {secret} {Path(folder)}")

    caplog.set_level(logging.DEBUG)
    c = lecture_client(fetcher)
    done = finished(c, c.post("/transcribe", data={"link": "https://youtu.be/dQw4w9WgXcQ", "browser": "chrome"}).json()["id"])
    assert done["status"] == "error"
    assert done["message"] == "That video is private. If your own account can watch it, choose the browser you are signed in with and try again."
    out = capsys.readouterr()
    assert secret not in str(done) + out.out + out.err + caplog.text


def test_a_fetched_file_with_no_readable_audio_gets_a_plain_message(tmp_path):
    page = tmp_path / "lecture.mp4"
    page.write_text("<html>Sign in</html>")
    with pytest.raises(SourceError) as error:
        default_transcriber(page, AsrOptions(backend="auto", model="large-v3", language="th", prompt=""), lambda f, m: None)
    assert str(error.value) == NO_AUDIO
