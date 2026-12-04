---
name: synapse-lecture-review
description: "Reviews a lecture or tutoring recording from its timestamped transcript (SRT, VTT or JSON): a topic map, a YouTube description that keeps YouTube's rules, and timestamped flags for factual errors, misspoken words, unclear or oversimplified points and likely transcription errors. Use when a tutor wants a recording fact-checked or a YouTube description written."
---

# Lecture review (Synapse)

Follow `references/PROMPT.md` exactly. It is the full, tested procedure; the rules below come on top of it.

Write the review in Thai with English technical terms, as the prompt says. To make a transcript locally, use the Synapse Companion: `synapse-companion transcribe <video>`.

## Synapse rules

- Accuracy outranks coverage: every fact cites its slide, page or timestamp. Never invent a past-paper item, answer key, hook, citation or number.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each claim and the slide, page or timestamp it cites, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.
