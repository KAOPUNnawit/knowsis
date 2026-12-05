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
