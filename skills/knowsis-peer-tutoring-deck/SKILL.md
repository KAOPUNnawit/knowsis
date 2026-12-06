---
name: knowsis-peer-tutoring-deck
description: "Builds a question-first peer-tutoring package from lecture handouts, lab manuals and past papers: a student deck with click-to-reveal cloze blanks, a tutor deck with script and Thai notes, an AC-based learning PDF and a tutor PDF, deployed to GitHub Pages. Use when a peer tutor asks for a tutoring deck, slides or a recording plan for a course block."
---

# Peer tutoring deck (Knowsis)

Follow `references/PROMPT.md` exactly. It is the full, tested procedure; the rules below come on top of it.

## Knowsis rules

- Accuracy outranks coverage: every fact cites its slide, page or timestamp. Never invent a past-paper item, answer key, hook, citation or number.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each claim and the slide, page or timestamp it cites, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.
