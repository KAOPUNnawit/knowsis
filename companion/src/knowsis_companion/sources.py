"""Lecture video from a link: what kind of link it is, how to fetch it, and what to tell a student when it fails.

yt-dlp does the fetching (YouTube, Google Drive, HLS and direct files). The resolution rules for MDCU E-Learning and
Google Drive links follow docchula/el-player (GPL-3.0), re-stated here from the URL shapes it documents, not copied.
The person's own browser sign-in reaches yt-dlp as a browser name and nothing else: cookies are read inside yt-dlp,
never returned, and every message below is written by us, so no text from the fetcher (or its cookies) is ever shown.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, NamedTuple
from urllib.parse import parse_qs, quote, urlparse

# yt-dlp's SUPPORTED_BROWSERS (a test keeps the two in step).
BROWSERS = ("brave", "chrome", "chromium", "edge", "firefox", "opera", "safari", "vivaldi", "whale")
LABELS = {"youtube": "YouTube", "drive": "Google Drive", "mdcu": "MDCU E-Learning", "hls": "the stream", "file": "the link", "page": "the page"}
MEDIA = (".mp4", ".m4v", ".mov", ".webm", ".mkv", ".mp3", ".m4a", ".wav", ".aac", ".ogg", ".opus", ".flac")

_YOUTUBE = re.compile(r"^https?://(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com/(?:watch\?(?:.*&)?v=|embed/|v/|shorts/|live/)|youtu\.be/)([\w-]{11})", re.I)
_YOUTUBE_HOST = re.compile(r"(?:^|\.)(?:youtube(?:-nocookie)?\.com|youtu\.be)$")
_DRIVE_ID = re.compile(r"/d/([\w-]{25,})|[?&]id=([\w-]{25,})")
_MDCU = {"aculearn-idm": "cdn.md.chula.ac.th", "aculearn-me": "cdn1.md.chula.ac.th"}


class SourceError(Exception):
    """A problem with a link, worded for the student."""


@dataclass(frozen=True)
class Source:
    kind: str  # a key of LABELS
    url: str  # what the fetcher opens
    title: str | None = None  # a name the link itself carries (the MDCU module); otherwise the fetched title


class Fetched(NamedTuple):
    path: Path
    title: str | None
    duration: float | None


# (source, browser to borrow the sign-in from, folder to download into, progress) -> the media file; replaced in tests.
Fetcher = Callable[[Source, str | None, Path, Callable[[float, str], None]], Fetched]


def classify(link: str) -> Source:
    """Decides what a pasted link is and where its media really is. Raises SourceError for a link that cannot be one."""
    link = link.strip()
    url = urlparse(link)
    if url.scheme not in ("http", "https") or not url.hostname:
        raise SourceError("Paste a link that starts with http:// or https://.")
    host, path = url.hostname.lower(), url.path
    query = {k: v[0] for k, v in parse_qs(url.query).items()}
    for marker, cdn in _MDCU.items():
        if f"/{marker}/" in path:
            if not query.get("author") or not query.get("modulename"):
                raise SourceError("This MDCU E-Learning link is missing its author or module name. Copy the whole link from the address bar.")
            media = "2" if "/v7/" in path else "1"
            where = f"https://{cdn}/content/{quote(query['author'], safe='')}/{quote(query['modulename'], safe='')}/media/{media}.mp4"
            return Source("mdcu", where, query["modulename"])
    if _YOUTUBE_HOST.search(host):
        found = _YOUTUBE.match(link)
        if not found:
            raise SourceError("That YouTube link is not a single video. Open the video itself and copy its link.")
        return Source("youtube", f"https://www.youtube.com/watch?v={found[1]}")
    if host in ("drive.google.com", "drive.usercontent.google.com"):
        found = _DRIVE_ID.search(link)
        if not found:
            raise SourceError("That Google Drive link is not a single file. Open the video in Drive and copy its share link.")
        return Source("drive", f"https://drive.google.com/file/d/{found[1] or found[2]}/view")
    if path.lower().endswith(".m3u8"):
        return Source("hls", link)
    if path.lower().endswith(MEDIA):
        return Source("file", link)
    return Source("page", link)


# The first pattern that matches the fetcher's own words picks our message; the order puts the specific before the general.
_REASONS: tuple[tuple[str, str], ...] = (
    (r"operation not permitted", "macOS did not let the Companion read the sign-in from {browser}. Give the app that runs the Companion Full Disk Access in System Settings, Privacy & Security, or choose another browser."),
    (r"cookies? database|decrypt|keyring|keychain", "The Companion could not read the sign-in from {browser}. Close {browser}, check that you are signed in there, and try again."),
    (r"private video|video is private", "That video is private. If your own account can watch it, choose the browser you are signed in with and try again."),
    (r"too many users|download quota|quota exceeded", "Google Drive has stopped downloads of this file for now because too many people opened it. Try again later, or make a copy in your own Drive."),
    (r"sign in|log in|login|members|confirm your age|not a bot|http error (?:401|403)|forbidden|permission", "That link needs you signed in. Choose the browser you are signed in with, then try again."),
    (r"unavailable|removed|no longer|terminated|deleted|not found|http error (?:404|410)|does not exist", "That video is not available. It may have been removed, the link may be wrong, or it may be blocked where you are."),
    (r"unsupported url|no video formats|no video could be found|not a video", "That link does not lead to a video the Companion can read. Paste the address of the lecture video itself."),
    (r"urlopen error|name or service|nodename|network is unreachable|timed out|connection (?:refused|reset|aborted)|\bssl\b|getaddrinfo", "The Companion could not reach the internet. Check the connection and try again."),
)
UNREADABLE = "The Companion could not fetch that link. Check that it plays in your browser, then try again."
NO_AUDIO = "The Companion could not read any audio in that file. Check that it is a video or audio file that plays, then try again."
LIVE = "That is a live stream. Paste its link again once the stream has ended and the recording is up."
TOO_BIG = "That lecture is too long or never ends. The Companion fetches recordings up to 4 GB."
MAX_BYTES = 4 * 1024**3
# A Drive title is the file name; only a media extension after a name comes off, so "Heme v1.10" keeps its ".10" and ".mp4" stays a title.
_MEDIA_EXTENSION = re.compile(r"(?<=\S)\.(?:mp4|m4v|mov|mkv|webm|avi|wmv|flv|mp3|m4a|aac|wav|flac|ogg|oga|opus)$", re.I)


def explain(error: BaseException, browser: str | None) -> str:
    """The message for a failed fetch. Only our own wording leaves here; the fetcher's text is read, never passed on."""
    if isinstance(error, SourceError):
        return str(error)
    text = str(error)
    for pattern, message in _REASONS:
        if re.search(pattern, text, re.I):
            return message.format(browser=browser or "your browser")
    return UNREADABLE


class _Silent:
    """yt-dlp's logger, with nothing written anywhere."""

    def debug(self, message: str) -> None: ...
    info = warning = error = debug


def fetch(source: Source, browser: str | None, folder: Path, progress: Callable[[float, str], None]) -> Fetched:
    """Downloads one lecture's audio (the best audio stream, or the file itself) into `folder` with yt-dlp, up to MAX_BYTES."""
    import yt_dlp  # imported here so the server's health and capabilities answer without it
    from yt_dlp.globals import plugin_dirs

    plugin_dirs.value = []  # no yt-dlp plugin from the person's home folder runs inside the Companion

    def hook(d: dict) -> None:
        # A size known up front (Content-Length) stops the download at its first byte, not after 4 GB.
        if max(d.get("downloaded_bytes") or 0, d.get("total_bytes") or 0) > MAX_BYTES:
            raise SourceError(TOO_BIG)
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        # Every chunk reports, with a size or without one, so a Stop ends the download at its next chunk.
        if d["status"] == "downloading" and total:
            fraction = d["downloaded_bytes"] / total
            progress(fraction, f"Downloading from {LABELS[source.kind]}: {int(fraction * 100)}%")
        elif d["status"] == "downloading":
            progress(0.0, f"Downloading from {LABELS[source.kind]}: {d['downloaded_bytes'] // 1024**2} MB")

    options = {
        "outtmpl": str(folder / "%(id)s.%(ext)s"),
        "format": "bestaudio/best",
        "noplaylist": True,
        "playlist_items": "1",
        "socket_timeout": 30,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "logger": _Silent(),
        "progress_hooks": [hook],
        **({"cookiesfrombrowser": (browser,)} if browser else {}),
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        # Read the link before downloading: a live stream would record until someone stopped it, and nothing here can.
        info = ydl.extract_info(source.url, download=False)
        entry = next(iter(info.get("entries") or [info]))
        if entry.get("is_live"):
            raise SourceError(LIVE)
        entry = ydl.process_ie_result(entry, download=True)
    title = entry.get("title")
    return Fetched(Path(entry["requested_downloads"][0]["filepath"]), title and _MEDIA_EXTENSION.sub("", title), entry.get("duration"))
