---
name: knowsis-handout
description: "Turns a lecture PDF and past papers into a GoodNotes follow-along handout: one page per topic in slide order, cited bullets, tape targets, Mermaid diagrams where they help, past-paper (AC) items with an upside-down key, and a drama hook from a sourced list. Use when someone asks for a handout, lecture notes, a study sheet or pre-lecture material from lecture slides."
---

# Handout ProMax (Knowsis)

Follow `references/PROMPT.md` exactly. It is the full, tested procedure; the rules below come on top of it.

The drama list is `references/episodes.tsv`; the interactive study layer is `references/study/`.

## Knowsis rules

- Accuracy outranks coverage: every fact cites its slide, page or timestamp. Never invent a past-paper item, answer key, hook, citation or number.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each claim and the slide, page or timestamp it cites, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.
- Ask before the prompt's Stage 5 every time, even when the person gave a Drive folder or a repository earlier. Say what it will do: make a public GitHub repository that holds the lecture's page images, and copy the original lecture PDFs into the Drive folder. Say which images you blacked out patient identifiers in. Upload, publish or push nothing until they say yes to that.
- The prompt's `tools/` folder is not in this skill. Without `tools/redact_identifiers.py`, black out patient identifiers by hand as the prompt describes, and show the person every image you changed before you ask to publish.
- On the cover, print the template's how-to note without its last line, the one that starts `*ทั้งหมดเป็น workflow`. That line describes the tools of the prompt's author, and it is not true of this run.
