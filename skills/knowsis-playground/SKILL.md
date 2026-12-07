---
name: knowsis-playground
description: "Turns a person's own notes into a small study game, a static website built from one of four templates: a 3D spirometry labyrinth, a quiz show, tap-to-flip flashcards or an escape room. Use when someone asks for a study game, a quiz, flashcards or an escape room made from their notes."
---

# Playground (Knowsis)

The templates are in `references/playground/`: `maze` (the PFT labyrinth, in three.js), `quiz-show`, `flashcards` and `escape-room`. Each folder holds `site/`, a working game, and `PROMPT.md`, the request that makes it the person's own.

1. Pick the template that fits the request. If none fits, ask which one to use.
2. Copy its `site/` folder into a new folder. Change the content only, and keep its structure, the way it plays and its look.
3. Do what its `PROMPT.md` asks, with the person's notes in place of "My notes". If they gave no notes, ask for them.
4. Serve the folder with `python3 -m http.server`, play it once in a browser and fix every console error.

The maze imports three.js by its bare name. Copy `references/three.js` (three.js r187, MIT, licence in `references/three.LICENSE`) to `vendor/three.js` in the new folder. Before `js/game.js`, add `<script type="importmap">{"imports":{"three":"./vendor/three.js"}}</script>`.

## Knowsis rules

- Use only the facts, questions and answers the person gives you. Never invent a medical fact, an exam question, an answer key or a citation. Where a template still holds placeholders, say so.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each fact or answer and the line of the person's notes it comes from, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.

`quiz-show` and `escape-room` were written for Knowsis. `maze` and `flashcards` come from the repositories named below. prompts/PROVENANCE.md of KAOPUNnawit/knowsis lists what Knowsis changed in each.
