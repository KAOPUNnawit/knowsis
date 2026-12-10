# Knowsis Companion

The optional local helper for the Knowsis App: audio from any video, local speech-to-text for Thai lectures with English terms (faster-whisper on NVIDIA or CPU, whisper.cpp Vulkan or ROCm on AMD such as the RX 9070 XT), and the YouTube description rules. Ported from video-transcription-misconcept-detector; see ../prompts/PROVENANCE.md.

```sh
uv sync --extra dev                 # light install: audio and tests
uv sync --extra asr --extra dev     # adds faster-whisper, and huggingface_hub, which whisper.cpp needs too
uv run python scripts/setup_whisper_cpp.py --variant rocm-gfx120X --model large-v3   # AMD, see below; --model needs the asr extra
uv run knowsis-companion doctor
uv run knowsis-companion transcribe lecture.mp4 --prompt "CVS physiology: excitability, threshold, hyperkalemia"
```

## Speech-to-text on AMD

With the asr extra installed, `auto` on an AMD card runs the whisper.cpp ROCm build when one is installed, and the Vulkan build otherwise. Install the ROCm build for your card: `rocm-gfx120X` for RDNA4 (RX 9070 XT, 9070, 9060 XT) or `rocm-gfx110X` for RDNA3 (RX 7000). The lemonade-sdk release notes say each build bundles its ROCm runtime, so you do not need to install ROCm; only the RDNA4 build has been run here, on an RX 9070 XT. For any other GPU, use `--variant vulkan`.

On an RX 9070 XT, the ROCm build transcribed 10 minutes of a Thai lecture with large-v3 in about 170 s, and the Vulkan build in about 425 s (issue #9).

The FastAPI server that Knowsis Studio calls arrives with its ticket.

## Serve the Knowsis App

```sh
uv run knowsis-companion serve          # http://127.0.0.1:8780
```

Knowsis Studio finds the Companion on its own and switches to the Knowsis App: lecture files are transcribed on this computer and never uploaded. The API listens on 127.0.0.1 only and answers only Knowsis's origins (`http://localhost:5173`, `https://knowsis.vercel.app`, `https://kaopunnawit.github.io`; add more with `KNOWSIS_ORIGINS`). Endpoints: `GET /health`, `GET /capabilities`, `POST /transcribe` (a file upload or a `path`), `GET /transcribe/{id}` for progress and the segments.

## Lecture from a link

`POST /transcribe` also takes a `link` (instead of `file` or `path`): an unlisted or public YouTube video, a Google Drive file, a direct media file, an HLS `.m3u8` stream or an MDCU E-Learning page. The Companion fetches the audio with [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense), then transcribes it like any file; `GET /transcribe/{id}` reports the download and the transcription as one progress bar, and answers `title` and `durationSec` once the link is read.

For a video that needs a sign-in, send `browser` (one of `cookieBrowsers` in `GET /capabilities`). yt-dlp reads that browser's own cookies inside the Companion. The Companion never sends them to the page, saves them or logs them, and every error shown to the person is the Companion's own sentence, never yt-dlp's text. MDCU E-Learning and Google Drive links resolve the way [docchula/el-player](https://github.com/docchula/el-player) (GPL-3.0) does.
