---
name: knowsis-peer-tutoring-deck
description: "Builds a question-first peer-tutoring package from lecture handouts, lab manuals and past papers: a student deck with click-to-reveal cloze blanks, a tutor deck with script and Thai notes, an AC-based learning PDF and a tutor PDF, deployed to GitHub Pages. Use when a peer tutor asks for a tutoring deck, slides or a recording plan for a course block."
---

# Peer tutoring deck (Knowsis)

Follow `references/PROMPT.md` exactly. It is the full, tested procedure; the rules below come on top of it.

If GitHub cannot be reached, `references/engine/` holds part of the engine from KAOPUNnawit/ns-peer-tutoring: the deck and notes apps (`*-app.js`, `*-body.html`), their stylesheets, `lib.js`, and `lite-engine.js`, which is `data/lite.js` up to its first card spec. Put `lib.js` and `lite-engine.js` in `data/` (the second as `lite.js`, with your card specs after the engine) and the rest in `src/`. The flowchart, build, check and print scripts are only in the repository.

The bundled engine reads sub-points: `CVS.sub` and `CVS.li` came from KAOPUNnawit/cellbio-peer-tutoring, so `'Head:\n- a\n- b'` in a card block, a table cell or a Thai list renders as the head and a nested list. `check.js` is not bundled, and neither is its " · " check. Without it, search your own text fields for " · " outside `src` tags by hand before you hand anything over, and put each fact on its own line.

## Knowsis rules

- Accuracy outranks coverage: every fact cites its slide, page or timestamp. Never invent a past-paper item, answer key, hook, citation or number.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each claim and the slide, page or timestamp it cites, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.
