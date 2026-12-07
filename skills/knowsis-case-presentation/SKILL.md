---
name: knowsis-case-presentation
description: "Turns a clinical case, lecture handouts and past papers into an interactive GitHub Pages case presentation with a QR code per slide, a tutor view, a hand-in PDF and an APA reference list built only from sources actually opened. Use when a student must present a case or answer assigned case questions."
---

# Interactive case presentation (Knowsis)

Follow `references/PROMPT.md` exactly. It is the full, tested procedure; the rules below come on top of it.

If the reference repository cannot be reached, copy the engine from `references/engine/` instead of rebuilding it. It is KAOPUNnawit/acute-limb-ischemia at commit b8fe16b, the commit the prompt pins, unchanged. It holds every file the prompt copies except `.gitignore` and `.nojekyll`.

## Knowsis rules

- Accuracy outranks coverage: every fact cites its slide, page or timestamp. Never invent a past-paper item, answer key, hook, citation or number.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each claim and the slide, page or timestamp it cites, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.
