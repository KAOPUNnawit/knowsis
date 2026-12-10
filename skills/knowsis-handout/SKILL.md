---
name: knowsis-handout
description: "Turns a lecture PDF and past papers into a GoodNotes follow-along handout: one page per topic in slide order, cited bullets, tape targets, Mermaid diagrams where they help, past-paper (AC) items with an upside-down key, and a drama hook from a sourced list. Use when someone asks for a handout, lecture notes, a study sheet or pre-lecture material from lecture slides."
---

# Handout ProMax (Knowsis)

Follow `references/PROMPT.md` exactly. It is the full, tested procedure; the rules below come on top of it.

The drama list is `references/episodes.tsv`; the interactive study layer is `references/study/`; the prompt's `tools/` folder is `references/tools/`.

## Knowsis rules

- Accuracy outranks coverage: every fact cites its slide, page or timestamp. Never invent a past-paper item, answer key, hook, citation or number.
- Before you hand anything over, run an independent check: give a fresh subagent, or a model from another family if one is available, only each claim and the slide, page or timestamp it cites, never your own reasoning. List what it marks contradicted or unsupported as flags, with severity, for the person to review.
- Publish or push nothing until the person has reviewed every high-severity flag.
- Ask before the prompt's Stage 5 every time, even when the person gave a Drive folder or a repository, or said yes, earlier. Say what it will do: make or update a public GitHub repository that holds the lecture's page images, and copy the original lecture PDFs, which keep any patient identifiers their scans show, into the Drive folder. Say which images you blacked out patient identifiers in. Upload, publish or push nothing until they say yes to that.
- Where the prompt says `tools/…`, run the file in `references/tools/`. `redact_identifiers.py` needs Python with Pillow, and reads OCR output in the form `ocr_windows.ps1` writes; the top of each file says how to run it. When `ocr_windows.ps1` cannot read an image, it exits with code 1 and `scan` refuses its output. Fix the path if it is wrong. Otherwise run the OCR again without that image, check that image by eye, and black out by hand any identifier it shows. Keep one `out.json` and one backup folder per set of images, and reuse both when you run `apply` again. Write the OCR output, `out.json`, the backup folder and the contact sheet outside the slides folder and the block repository: they hold the identifiers and full local paths. `test_redaction.py` checks `redact_identifiers.py`, and on Windows `ocr_windows.ps1`; it needs Pillow too.
- Where OCR or Python with Pillow cannot run, black out patient identifiers by hand as the prompt describes. Either way, before you ask to publish, show the person every image that shows a scan, a screen capture or a lab report and every image the tool changed. Say which ones you blacked out, and say that OCR misses small text and Thai script, and that a check by eye can miss small text too.
- On the cover, print the template's how-to note without the words `เขียนด้วย Python JavaScript และ Swift` in its last line, the one that starts `*ทั้งหมดเป็น workflow`. Those words describe the prompt author's own setup. Print the rest of that line as it is.
