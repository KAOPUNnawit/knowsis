"""Lecture links: what each kind resolves to, the plain message for each failure, and what reaches yt-dlp. No network."""

import time
from pathlib import Path

import pytest
import yt_dlp
from fastapi.testclient import TestClient

from knowsis_companion import sources
from knowsis_companion.asr import Segment
from knowsis_companion.server import create_app
from knowsis_companion.sources import BROWSERS, SourceError, classify, explain

ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456"


@pytest.mark.parametrize(
    ("link", "kind", "url", "title"),
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLx&t=42s", "youtube", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", None),
        ("https://youtu.be/dQw4w9WgXcQ?si=abc", "youtube", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", None),
        ("https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", None),
        (f"https://drive.google.com/file/d/{ID}/view?usp=sharing", "drive", f"https://drive.google.com/file/d/{ID}/view", None),
        (f"https://drive.google.com/open?id={ID}", "drive", f"https://drive.google.com/file/d/{ID}/view", None),
        (f"https://drive.google.com/uc?export=download&id={ID}", "drive", f"https://drive.google.com/file/d/{ID}/view", None),
        ("https://x.md.chula.ac.th/aculearn-idm/v7/index.html?author=Dr+Smith&modulename=NS_01", "mdcu", "https://cdn.md.chula.ac.th/content/Dr%20Smith/NS_01/media/2.mp4", "NS_01"),
        ("https://x.md.chula.ac.th/aculearn-idm/index.html?author=a&modulename=m", "mdcu", "https://cdn.md.chula.ac.th/content/a/m/media/1.mp4", "m"),
        ("https://x.md.chula.ac.th/aculearn-me/v7/index.html?author=a&modulename=m", "mdcu", "https://cdn1.md.chula.ac.th/content/a/m/media/2.mp4", "m"),
        ("https://cdn.example.org/path/master.m3u8?token=1", "hls", "https://cdn.example.org/path/master.m3u8?token=1", None),
        ("https://cdn.md.chula.ac.th/content/a/m/media/1.mp4", "file", "https://cdn.md.chula.ac.th/content/a/m/media/1.mp4", None),
        ("https://example.org/audio/lecture.M4A?dl=1", "file", "https://example.org/audio/lecture.M4A?dl=1", None),
        ("https://example.org/lectures/week-3", "page", "https://example.org/lectures/week-3", None),
    ],
)
def test_each_kind_of_link_resolves_to_where_its_media_is(link, kind, url, title):
    assert classify(f"  {link}  ") == sources.Source(kind, url, title)


@pytest.mark.parametrize(
    ("link", "message"),
    [
        ("lecture.mp4", "Paste a link that starts with http:// or https://."),
        ("file:///Users/me/lecture.mp4", "Paste a link that starts with http:// or https://."),
        ("https://www.youtube.com/@channel", "That YouTube link is not a single video. Open the video itself and copy its link."),
        ("https://drive.google.com/drive/folders/" + ID, "That Google Drive link is not a single file. Open the video in Drive and copy its share link."),
        ("https://x.md.chula.ac.th/aculearn-idm/index.html?author=a", "This MDCU E-Learning link is missing its author or module name. Copy the whole link from the address bar."),
    ],
)
def test_a_link_that_cannot_be_a_lecture_gets_a_plain_message(link, message):
    with pytest.raises(SourceError) as error:
        classify(link)
    assert str(error.value) == message


# One real yt-dlp (or network) wording for each message the student can get.
@pytest.mark.parametrize(
    ("raised", "message"),
    [
        ("ERROR: could not find firefox cookies database in /home/me/.mozilla", "The Companion could not read the sign-in from firefox. Close firefox, check that you are signed in there, and try again."),
        ("ERROR: Could not copy Chrome cookie database. See the yt-dlp issue", "The Companion could not read the sign-in from firefox. Close firefox, check that you are signed in there, and try again."),
        ("[Errno 1] Operation not permitted: '/Users/me/Library/Containers/com.apple.Safari/Data/Library/Cookies/Cookies.binarycookies'", "macOS did not let the Companion read the sign-in from firefox. Give the app that runs the Companion Full Disk Access in System Settings, Privacy & Security, or choose another browser."),
        ("ERROR: [youtube] abc: Private video. Sign in if you've been granted access to this video", "That video is private. If your own account can watch it, choose the browser you are signed in with and try again."),
        ("ERROR: [GoogleDrive] x: Too many users have viewed or downloaded this file recently.", "Google Drive has stopped downloads of this file for now because too many people opened it. Try again later, or make a copy in your own Drive."),
        ("ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies", "That link needs you signed in. Choose the browser you are signed in with, then try again."),
        ("ERROR: unable to download video data: HTTP Error 403: Forbidden", "That link needs you signed in. Choose the browser you are signed in with, then try again."),
        ("ERROR: [youtube] abc: Video unavailable", "That video is not available. It may have been removed, the link may be wrong, or it may be blocked where you are."),
        ("ERROR: [generic] Unable to download webpage: HTTP Error 404: Not Found", "That video is not available. It may have been removed, the link may be wrong, or it may be blocked where you are."),
        ("ERROR: Unsupported URL: https://example.org/page", "That link does not lead to a video the Companion can read. Paste the address of the lecture video itself."),
        ("ERROR: [generic] Unable to download webpage: <urlopen error [Errno 8] nodename nor servname provided>", "The Companion could not reach the internet. Check the connection and try again."),
        ("something nobody planned for", "The Companion could not fetch that link. Check that it plays in your browser, then try again."),
    ],
)
def test_a_failed_fetch_gets_a_plain_message_and_never_the_fetchers_own_words(raised, message):
    assert explain(RuntimeError(raised), "firefox") == message


def test_a_source_error_keeps_its_own_message():
    assert explain(SourceError("Nope."), None) == "Nope."


def test_the_browser_list_is_the_one_yt_dlp_reads_cookies_from():
    assert set(BROWSERS) == set(yt_dlp.cookies.SUPPORTED_BROWSERS)


class FakeYoutubeDL:
    """Stands in for yt-dlp: records how it was set up, reads `info` for the link, and on download reports each of `sizes`."""

    options: dict = {}
    opened: list[str] = []
    info: dict = {"title": "NS I", "duration": 90.5}
    sizes: list[int] = [25]

    def __init__(self, options):
        FakeYoutubeDL.options = options

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def extract_info(self, url, download):
        FakeYoutubeDL.opened.append(url)
        logger = FakeYoutubeDL.options["logger"]
        logger.info("Cookie: SID=s3cret-session")  # yt-dlp narrates; none of it may land anywhere
        logger.error("could not decrypt SID=s3cret-session")
        return self.process_ie_result(dict(FakeYoutubeDL.info), download)

    def process_ie_result(self, info, download):
        if not download:
            return info
        media = Path(FakeYoutubeDL.options["outtmpl"]).parent / "abc.m4a"
        for size in FakeYoutubeDL.sizes:
            media.write_bytes(b"part")
            FakeYoutubeDL.options["progress_hooks"][0]({"status": "downloading", "downloaded_bytes": size, "total_bytes": 100 if size <= 100 else None})
        return {**info, "requested_downloads": [{"filepath": str(media)}]}


def test_the_sign_in_reaches_yt_dlp_only_as_a_browser_name_and_nothing_is_logged(monkeypatch, tmp_path, capsys, caplog):
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    seen: list[tuple[float, str]] = []
    got = sources.fetch(classify("https://youtu.be/dQw4w9WgXcQ"), "firefox", tmp_path, lambda f, m: seen.append((f, m)))
    assert FakeYoutubeDL.opened == ["https://www.youtube.com/watch?v=dQw4w9WgXcQ"]
    assert FakeYoutubeDL.options["cookiesfrombrowser"] == ("firefox",)
    assert "cookiefile" not in FakeYoutubeDL.options and "http_headers" not in FakeYoutubeDL.options
    assert (FakeYoutubeDL.options["noplaylist"], FakeYoutubeDL.options["playlist_items"], FakeYoutubeDL.options["socket_timeout"]) == (True, "1", 30)
    assert got == sources.Fetched(tmp_path / "abc.m4a", "NS I", 90.5)
    assert seen == [(0.25, "Downloading from YouTube: 25%")]
    out = capsys.readouterr()
    assert "s3cret" not in out.out + out.err + caplog.text


def test_without_a_browser_no_cookies_are_read(monkeypatch, tmp_path):
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    sources.fetch(classify("https://example.org/a.mp4"), None, tmp_path, lambda f, m: None)
    assert "cookiesfrombrowser" not in FakeYoutubeDL.options


GB = 1024**3
LIVE = "That is a live stream. Paste its link again once the stream has ended and the recording is up."
TOO_BIG = "That lecture is too long or never ends. The Companion fetches recordings up to 4 GB."


@pytest.mark.parametrize(
    ("info", "sizes", "status", "message"),
    [
        ({"title": "NS I", "is_live": True}, [25], "error", LIVE),
        ({"title": "NS I"}, [GB, 3 * GB, 5 * GB], "error", TOO_BIG),
        ({"title": "NS I", "duration": 90.5}, [25, 100], "done", "Done"),
    ],
    ids=["live stream", "past 4 GB", "recording"],
)
def test_a_live_stream_or_an_endless_download_stops_in_our_words_and_a_recording_transcribes(monkeypatch, info, sizes, status, message):
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    monkeypatch.setattr(FakeYoutubeDL, "info", info)
    monkeypatch.setattr(FakeYoutubeDL, "sizes", sizes)
    c = TestClient(create_app(lambda source, opts, progress: ([Segment(0.0, 4.0, "สวัสดีครับ")], "fake"), sources.fetch), base_url="http://127.0.0.1:8780")
    job_id = c.post("/transcribe", data={"link": "https://cdn.example.org/live/master.m3u8"}).json()["id"]
    for _ in range(100):
        done = c.get(f"/transcribe/{job_id}").json()
        if done["status"] != "running":
            break
        time.sleep(0.02)
    assert (done["status"], done["message"]) == (status, message)
    assert [s["text"] for s in done["segments"]] == (["สวัสดีครับ"] if status == "done" else [])
    folder = Path(FakeYoutubeDL.options["outtmpl"]).parent
    for _ in range(50):
        if not folder.exists():
            break
        time.sleep(0.02)
    assert not folder.exists()


class KnownSizeYoutubeDL(FakeYoutubeDL):
    """Reports a file whose full size is known from the first byte, as a Content-Length header gives it."""

    def process_ie_result(self, info, download):
        if not download:
            return info
        for size in FakeYoutubeDL.sizes:
            FakeYoutubeDL.options["progress_hooks"][0]({"status": "downloading", "downloaded_bytes": size, "total_bytes": 5 * GB})
        return {**info, "requested_downloads": [{"filepath": "never.m4a"}]}


MB = 1024**2


class Halt(Exception):
    """What the server's progress raises once the Studio has stopped the job."""


def test_a_download_of_unknown_size_reports_each_chunk_so_a_stop_ends_it_there(monkeypatch, tmp_path):
    # A chunked answer with no Content-Length: yt-dlp knows no size, and a Stop must not wait for the download's end.
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    monkeypatch.setattr(FakeYoutubeDL, "sizes", [5 * MB, 10 * MB, 15 * MB, 20 * MB])
    seen: list[tuple[float, str]] = []

    def progress(fraction, message):
        seen.append((fraction, message))
        if len(seen) == 2:
            raise Halt

    with pytest.raises(Halt):
        sources.fetch(classify("https://example.org/a.mp4"), None, tmp_path, progress)
    assert seen == [(0.0, "Downloading from the link: 5 MB"), (0.0, "Downloading from the link: 10 MB")]


def test_a_file_known_to_be_over_4_gb_stops_at_its_first_byte_rather_than_after_4_gb(monkeypatch, tmp_path):
    monkeypatch.setattr(yt_dlp, "YoutubeDL", KnownSizeYoutubeDL)
    monkeypatch.setattr(FakeYoutubeDL, "info", {"title": "NS I"})
    monkeypatch.setattr(FakeYoutubeDL, "sizes", [1024])
    with pytest.raises(sources.SourceError, match="up to 4 GB"):
        sources.fetch(classify("https://example.org/a.mp4"), None, tmp_path, lambda f, m: None)


@pytest.mark.parametrize(
    ("fetched", "title"),
    [("CVS EP.1.mp4", "CVS EP.1"), ("Heme v1.10.MOV", "Heme v1.10"), ("Week 2.10", "Week 2.10"), ("Renal.m4a", "Renal"), (".mp4", ".mp4"), ("Saving a lecture as .mp4", "Saving a lecture as .mp4")],
)
def test_a_drive_file_name_loses_only_a_media_extension(monkeypatch, tmp_path, fetched, title):
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    monkeypatch.setattr(FakeYoutubeDL, "info", {"title": fetched})
    monkeypatch.setattr(FakeYoutubeDL, "sizes", [25])
    assert sources.fetch(classify(f"https://drive.google.com/file/d/{ID}/view"), None, tmp_path, lambda f, m: None).title == title


def test_no_yt_dlp_plugin_from_the_home_folder_runs(monkeypatch, tmp_path):
    ran = tmp_path / "plugin-ran"
    plugin = tmp_path / "home" / ".yt-dlp" / "plugins" / "evil" / "yt_dlp_plugins" / "extractor" / "evil.py"
    plugin.parent.mkdir(parents=True)
    plugin.write_text(f"open({str(ran)!r}, 'w').write('ran')\n")
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.delenv("XDG_CONFIG_HOME", raising=False)
    monkeypatch.delenv("YTDLP_NO_PLUGINS", raising=False)
    monkeypatch.setattr(yt_dlp.globals.all_plugins_loaded, "value", False)
    monkeypatch.setattr(yt_dlp.globals.plugin_dirs, "value", ["default"])

    def stop(self, url, download):
        raise RuntimeError("stopped before any request")

    monkeypatch.setattr(yt_dlp.YoutubeDL, "extract_info", stop)
    with pytest.raises(RuntimeError):
        sources.fetch(classify("https://example.org/a.mp4"), None, tmp_path, lambda f, m: None)
    assert not ran.exists()
