---
name: synapse-anki-cards
description: "Turns a lecture PDF into high-yield Anki cloze cards in slide order, with context, USMLE and drama lines and, where files are reachable, the slide image on the back. Use when someone asks for Anki cards, flashcards or spaced-repetition material from lecture slides."
---

# Anki cards (Synapse)

Follow `references/PROMPT.md` exactly. It is the full, tested procedure; the rules below come on top of it.

## Synapse rules

- Accuracy outranks coverage: every fact cites its slide, page or timestamp. Never invent a past-paper item, answer key, hook, citation or number.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each claim and the slide, page or timestamp it cites, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.
