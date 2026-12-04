# Anatomy spot trainer prompt

A reusable prompt for Claude Code. It turns a **gross-lab attendance checklist** and a photographic atlas into a spot trainer on GitHub Pages: every checklist structure on real cadaver photos, with the printed numbers removed and a thin arrow on the structure.

- **Drill Lab N**: every structure of the lab once per round, four choices or typing. A miss comes back three cards later and does not count; the round ends when all are named. No Anki grading, no daily cap.
- **After each answer**: how to find it on the cadaver, why it matters, a Thai line, and a **connection map** (flowchart) with the structure's box lit, plus the lecture slide, the neighbours on the photo, other photos and past spot stations.
- **Checklist home page** that ticks an item once its structures are named, **Quiz**, **Find it**, **Spot exam** (past stations against the clock) and **Atlas** modes.
- **Tutor answer sheet**: every item of a lab on one screen or one printed page.
- Copyright notice, arrow note, and QR codes for a shared screen.

The prompt is in [PROMPT.md](PROMPT.md).

## How to use

1. Have the gross-lab checklist PDF and the atlas PDF on your machine. Lecture handouts and past spot tests are optional but make the trainer much better.
2. Copy everything below the line in [PROMPT.md](PROMPT.md) and fill in the **Inputs** block: course, files, atlas path, GitHub owner and repo.
3. Paste it into Claude Code with the files attached or their folder path given.

The atlas is read locally and never committed. The photos stay inside the class (educational, non-profit use); keep the copyright notice and `legal.md`.

## Reference implementation

[KAOPUNnawit/ns-peer-tutoring · `spot/src`](https://github.com/KAOPUNnawit/ns-peer-tutoring/tree/main/spot/src) builds two trainers:

- NS I: https://kaopunnawit.github.io/ns-peer-tutoring/spot/ (96 structures, 7 labs)
- RS I: https://kaopunnawit.github.io/rs-peer-tutoring/spot/ (54 structures, 3 labs)

The full peer-tutoring package (decks, PDF, Anatomy 101 and this trainer together) is in [peer-tutoring-prompt](https://github.com/KAOPUNnawit/peer-tutoring-prompt).
