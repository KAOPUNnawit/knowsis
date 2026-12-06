# TypeScript for pipelines, Python only in the Companion

Pipelines, the model gateway, fact-checking and the UI are TypeScript (AI SDK 7, Zod, Vue 3), so the same code runs in the browser for Knowsis Web and in Node for batch runs. Python is limited to the Companion and training, where speech-to-text (faster-whisper, whisper.cpp), yt-dlp, PDF rendering and ROCm have no TypeScript equal. LLM calls do not live in the Companion: the misconception detector's Claude analysis moves into a TypeScript pipeline.
