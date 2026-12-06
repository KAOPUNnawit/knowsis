# Where the prompts came from

Each folder holds a source prompt copied unchanged on 4 Dec 2026 from Punnawit Wasinrat's repositories, with that repository's README. Pipelines and the Skill Pack build on these files; when a source repo changes, copy the new version here in its own PR and update this table.

| Folder | Source repository | Commit | Committed | Visibility at copy |
| --- | --- | --- | --- | --- |
| `handout` | KAOPUNnawit/lecture-handout-prompt | c880ba46791c27c464c28ac0659be18bd4c79e81 | 2026-12-04 | private |
| `peer-tutoring` | KAOPUNnawit/peer-tutoring-prompt | db75cc4b3bc17840faf50ee3f1ddc8e4bc373e52 | 2026-12-03 | private |
| `anatomy-spot-trainer` | KAOPUNnawit/anatomy-spot-trainer-prompt | 6d3ce673f4d3304f2c3f915be35e09c1a4175451 | 2026-11-27 | private |
| `spot-qa` | KAOPUNnawit/demo-spot-qa-prompt | 1364775c22ac1700737b74d5645edcd263275928 | 2026-12-02 | private |
| `case-presentation` | KAOPUNnawit/Interactive-Case-Presentation-Prompt | 32f5d98deb963fa965e345f6283004dffc4c7eb2 | 2026-11-27 | public |
| `anki` | KAOPUNnawit/Anki-AI-Prompt-Med-School | 600133a42d90cea6377cebaa9a0d82b20c070a89 | 2026-11-03 | public |
| `lecture-review` | KAOPUNnawit/video-transcription-misconcept-detector (`lecture_notes/analyze.py`: SYSTEM and SCHEMA) | c98ff473bb6e866e919231f28a020802eb092ecd | 2026-12-02 | public |

Also copied:

- `handout/study/`: the reveal layer (study.css, study.js) of the published handouts.
- `peer-tutoring/engine/`: the deck engine of KAOPUNnawit/ns-peer-tutoring at ff3df6e9840813fc9351288f71903627a58e7bb3 (2026-11-30), unchanged: `src/base.css`, `src/deck.css`, `src/notes.css`, `src/print.css`, `src/deck-app.js`, `src/notes-app.js`, `src/deck-body.html`, `src/notes-body.html`, `data/lib.js`, and `data/lite.js` up to its first card spec, as `lite-engine.js`. That deck's content (its data, Thai layers and figures) stays in its repository. `packages/engines/src/deck/render.ts` changes only the course names, links, storage keys and the print page's footer, and a test pins each file's SHA-256. `packages/engines/src/deck/print-app.js` is that repository's `print.js` ported to run in the browser.
- `case-presentation/engine/`: the case Engine of KAOPUNnawit/acute-limb-ischemia at b8fe16b2d2df2e612ae95c46175e0cb0bc9df61d (2026-11-08, public, no licence), the commit the prompt pins, unchanged: `app.js`, `style.css`, `index.html`, `tutor.html`, `live.js`, `config.js`, `package.json`, `tools/build-pdf.js`, `tools/build-qr.js` and `vendor/mqtt.min.js`. Not copied: `img/`, `qr-data.js`, the PDF and the README. `slides.js` is not part of the Engine either (the model writes case data, never code); a verbatim copy sits beside the tests as `packages/engines/src/case/acute-limb-ischemia.slides.js`, the reference the transcribed case data is checked against. `packages/engines/src/case/render.ts` changes only the case's names, storage keys, address, figure list, QR drawing and the flowchart's own node names, and a test pins each file's SHA-256. It does not ship `live.js` or `vendor/`, so the live room stays off.
- `../data/dramas/`: the drama list and the tools that rebuild it, from lecture-handout-prompt at the commit above.
- `../companion/src/knowsis_companion/`: audio, speech-to-text, model presets, hardware detection, transcript formats and YouTube description rules from KAOPUNnawit/video-transcription-misconcept-detector at c98ff473bb6e866e919231f28a020802eb092ecd (2026-12-02).

Deliberately not copied:

- `past-papers/index.tsv` from lecture-handout-prompt: it maps the AC exam-recall drive. In Knowsis, people upload their own past papers; the index stays private.
- The Demo Spot I question PDF and its item explanations: the exam pictures belong to the Demo Spot organisers.
- pft-labyrinth-escape: it arrives with the Playground ticket.
