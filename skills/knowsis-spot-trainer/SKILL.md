---
name: knowsis-spot-trainer
description: "Builds an anatomy spot trainer from a gross-lab checklist and a photographic atlas: drills on real cadaver photos with arrows, connection maps after each answer, quiz and timed spot-exam modes, and a tutor answer sheet. Use when a tutor or student asks for spot-exam practice for a gross anatomy lab."
---

# Anatomy spot trainer (Knowsis)

Follow `references/PROMPT.md` exactly. It is the full, tested procedure; the rules below come on top of it.

The atlas stays on the person's machine: never commit or upload it.

## Knowsis rules

- Accuracy outranks coverage: every fact cites its slide, page or timestamp. Never invent a past-paper item, answer key, hook, citation or number.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each claim and the slide, page or timestamp it cites, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.
