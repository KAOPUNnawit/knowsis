"""Lecture links: what each kind resolves to, the plain message for each failure, and what reaches yt-dlp. No network."""

from pathlib import Path

import pytest
import yt_dlp

from synapse_companion import sources
from synapse_companion.sources import BROWSERS, SourceError, classify, explain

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
    """Stands in for yt-dlp: records how it was set up and writes the file it would have downloaded."""

    options: dict = {}
    opened: list[str] = []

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
        FakeYoutubeDL.options["progress_hooks"][0]({"status": "downloading", "downloaded_bytes": 25, "total_bytes": 100})
        return {"title": "NS I", "duration": 90.5, "requested_downloads": [{"filepath": str(Path(FakeYoutubeDL.options["outtmpl"]).parent / "abc.m4a")}]}


def test_the_sign_in_reaches_yt_dlp_only_as_a_browser_name_and_nothing_is_logged(monkeypatch, tmp_path, capsys, caplog):
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    seen: list[tuple[float, str]] = []
    got = sources.fetch(classify("https://youtu.be/dQw4w9WgXcQ"), "firefox", tmp_path, lambda f, m: seen.append((f, m)))
    assert FakeYoutubeDL.opened == ["https://www.youtube.com/watch?v=dQw4w9WgXcQ"]
    assert FakeYoutubeDL.options["cookiesfrombrowser"] == ("firefox",)
    assert "cookiefile" not in FakeYoutubeDL.options and "http_headers" not in FakeYoutubeDL.options
    assert got == sources.Fetched(tmp_path / "abc.m4a", "NS I", 90.5)
    assert seen == [(0.25, "Downloading from YouTube: 25%")]
    out = capsys.readouterr()
    assert "s3cret" not in out.out + out.err + caplog.text


def test_without_a_browser_no_cookies_are_read(monkeypatch, tmp_path):
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    sources.fetch(classify("https://example.org/a.mp4"), None, tmp_path, lambda f, m: None)
    assert "cookiesfrombrowser" not in FakeYoutubeDL.options
