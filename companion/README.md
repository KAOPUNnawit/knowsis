# Synapse Companion

The optional local helper for Synapse Local: audio from any video, local speech-to-text for Thai lectures with English terms (faster-whisper on NVIDIA or CPU, whisper.cpp Vulkan or ROCm on AMD such as the RX 9070 XT), and the YouTube description rules. Ported from video-transcription-misconcept-detector; see ../prompts/PROVENANCE.md.

```sh
uv sync --extra dev                 # light install: audio and tests
uv sync --extra asr --extra dev     # adds faster-whisper
uv run python scripts/setup_whisper_cpp.py --variant vulkan --model large-v3   # AMD builds
uv run synapse-companion doctor
uv run synapse-companion transcribe lecture.mp4 --prompt "CVS physiology: excitability, threshold, hyperkalemia"
```

The FastAPI server that Synapse Studio calls arrives with its ticket.

## Serve Synapse Local

```sh
uv run synapse-companion serve          # http://127.0.0.1:8780
```

Synapse Studio finds the Companion on its own and switches to Synapse Local: lecture files are transcribed on this computer and never uploaded. The API listens on 127.0.0.1 only and answers only Synapse's origins (`http://localhost:5173`, `https://kaopunnawit.github.io`; add more with `SYNAPSE_ORIGINS`). Endpoints: `GET /health`, `GET /capabilities`, `POST /transcribe` (a file upload or a `path`), `GET /transcribe/{id}` for progress and the segments.

## Lecture from a link

`POST /transcribe` also takes a `link` (instead of `file` or `path`): an unlisted or public YouTube video, a Google Drive file, a direct media file, an HLS `.m3u8` stream or an MDCU E-Learning page. The Companion fetches the audio with [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense), then transcribes it like any file; `GET /transcribe/{id}` reports the download and the transcription as one progress bar, and answers `title` and `durationSec` once the link is read.

For a video that needs a sign-in, send `browser` (one of `cookieBrowsers` in `GET /capabilities`). yt-dlp reads that browser's own cookies inside the Companion. The Companion never sends them to the page, saves them or logs them, and every error shown to the person is the Companion's own sentence, never yt-dlp's text. MDCU E-Learning and Google Drive links resolve the way [docchula/el-player](https://github.com/docchula/el-player) (GPL-3.0) does.
