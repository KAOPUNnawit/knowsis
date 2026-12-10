# Peer-tutoring deck builder: prompt

Paste everything below the line into Claude Code, with the course files attached or their folder path given. Fill in the **Inputs** block first. Leave a field blank and the agent infers it from the files and states the assumption.

---

## Inputs

- **Course / block**: e.g. `CVS I` (Year 1, MDCU)
- **Topic scope**: e.g. `Regulation lecture + all labs except ECG`
- **Branding line**: e.g. `Peer support 82`
- **GitHub owner / new repo name**: e.g. `KAOPUNnawit` / `cvs-peer-tutoring`
- **Materials**: every attached file. Expect a mix of:
  - **lecture handouts and lab manuals or lab sheets** (PDF slides, sometimes 4 slides per page)
  - **past papers ("AC", e.g. AC75–AC81)**: recalled exam questions, sometimes with a short answer-key PDF
  - **AC spot tests**: image-identification stations ("Identify structure A", "Which nerve supplies B?"), usually on cadaver photos, models, histology slides or films. They are **mostly anatomy**, so the anatomy concept cards are where they land. Put each spot item, with its station image, directly after the anatomy card it tests.
  - lab quizzes (true/false checks with official answers)
  - **gross-lab attendance checklist** (anatomy courses, e.g. `112-69 Gross Checklist NS I.pdf`): the structures every student must find on the cadaver. It drives Deliverable 4.
- **Atlas PDF (anatomy courses, local only)**: e.g. Rohen, *Anatomy: A Photographic Atlas* 8e. Give its path; it is read on this machine and **never committed or uploaded**.
- **Reference implementations**:
  - https://github.com/KAOPUNnawit/ns-peer-tutoring: the newest engine, with short concept cards (`data/lite.js`), multi-year grouped exam-pool MCQs, interactive flowcharts (`src/flows.js`), shared Thai data, and both **AC-based learning** and **Tutor** PDFs (`print.js` / `print.js --tutor`).
  - https://github.com/KAOPUNnawit/rs-peer-tutoring: earlier build with short concept cards and anatomy maps.
  - https://github.com/KAOPUNnawit/cvs-peer-tutoring: the first build (live: https://kaopunnawit.github.io/cvs-peer-tutoring/).

## Goal

Build a question-first peer-tutoring package for a recorded video session and deploy it:

1. **Student deck** on GitHub Pages. The audience sees it during the video.
2. **Tutor deck** on GitHub Pages. The tutor reads it on a second screen while recording.
3. **AC-based learning PDF** (`<course-topic>-ac-based-learning.pdf`) and **Tutor PDF** (`<course-topic>-tutor.pdf`) in the same repo, served by GitHub Pages. PDF filenames must name the exact course/topic, never just `student.pdf`.

You are authorized to create the GitHub repo, commit, push and enable Pages. That is the point of the task. When the build is finished and verified, commit it, push it as a new repo and deploy it on GitHub Pages without waiting to be asked. Still ask before deleting anything, force-pushing, or touching a repo other than the new one.

## Step 0: inventory before anything else

- List every attached file by name, page count and type (handout, lab manual, past paper, answer key). Build from **all** of them.
  - A summary of the attachments is not the attachments. Re-list them from the original message if context gets compacted.
- Split the scope into **sections**: one per lecture and one per lab. Give each a one-letter ID (e.g. R, F, T, B, M, P, D, H), a short name, a title, a kind (`Lecture` / `Lab`) and a one-line blurb.
- Show the user the section plan and the counts you expect (concepts, questions) in one short message, then continue without waiting unless something is truly ambiguous.

## Content rules

### Sources and accuracy

- Use **only** the attached materials for exam content. Accuracy outranks coverage.
- **Read through all attached past-paper (AC) files** and treat them as a recurring **exam pool**: cover all or most high-yield questions that help students understand each concept.
- **Group identical or similar questions across years**: when the same or a closely similar question appears in multiple years, merge them into **one** question and tag every year it appeared chronologically in `src` separated by ` · ` (e.g. `AC70 · AC74 · AC77 · AC81`, or `AC73–79` when a compiled recall gives no single year). Keep the clearest, most complete wording/options and mention any rotating distractors or variant phrasing in `ex` or a recall note.
- Past-paper questions keep their original wording, including Thai, with an English gloss in muted text where the stem is Thai.
- Keep the source tag on every question (e.g. `AC77`, `AC70 · AC74 · AC81`, `AC72 · AC79 · Lecture quiz`, `Lab quiz`).
- Answer keys:
  - Use the official key when one is attached.
  - Otherwise derive the answer from the lecture material.
  - When the recalled wording is imperfect or the student recall key is wrong/doubtful, teach the accurate principle in the answer and add a **recall note** (`flag`) documenting the discrepancy. Never silently "fix" a past-paper item.
- Where sources disagree (lecture vs lecture, slide vs textbook), card what the course says, and list every conflict in your final report as slide · says · should be or other source.

### Concept cards: short, with arrows showing the logic

About 5–12 per section. Each card explains one idea that its questions test. **Keep it short and easy to read.** Dense text and too many blanks were the main complaint about earlier builds.

- **Length**: about 40–70 words of text per card, in 4–7 lines. No paragraphs, ever.
- **Show the logic with arrows.** Write each idea as one line of one of these kinds:
  - a cause → effect chain: `BP ↑ → wall stretch → baroreceptors fire more → vagus ↑, sympathetic ↓ → BP back down`;
  - a short bullet of a few words;
  - a small table, when comparing 3+ things (rows of 2–4 short cells);
  - a one-line exam trap.
- **One fact per line.** Never join separate facts with ` · ` in one line. Students read the pieces as one fact, and the line is hard to scan.
  - Facts that share a topic go as sub-points under a short head: `Proton pumps:` with `Complexes I, III, IV` and `Complex II pumps no H⁺` each on its own sub-bullet line.
  - Unrelated facts go on separate lines: separate bullets, or separate lines in one box when they form a pair (`Liver glycogen buffers blood glucose` / `Muscle glycogen fuels contraction only`).
  - Never put a fact under a head that doesn't cover it.
  - Flowchart box labels are fixed-size SVG text with no room for sub-points. Use ", " between same-kind names, "; " between attributes, or one more label line if it still fits the box.
  - This holds everywhere students or tutors read text: card lines and table cells, Thai bullets and explanations, section traps, tutor notes, flowchart panels and question stems. Only source tags (`AC70 · AC74 · AC81`) and page labels (`Quiz · <concept ID> · <title>`, footers) keep the dot, because they list metadata, not facts.
- **Cut the minor details.** Keep only the numbers that a rule or calculation needs (cut-offs, normal ranges, formulas). Drop incidental numbers, extra lists and side facts that no question asks about.
- **Real figures only, and always the whole slide.** Every course figure is one complete handout slide, rendered from the course PDF at about 2× so the smallest label stays sharp when zoomed. Never draw AI diagrams or invent figures.
  - **Never crop to part of a slide.** Keep the title, every label, arrow, legend, table, caption and footnote on it, so nothing the slide says is lost.
  - **Students zoom in themselves.** They read the PDFs in GoodNotes on an iPad and pinch-zoom to the detail they want, and the decks have click-to-zoom. So a whole slide that looks small on the page is fine; a crop is not, because they cannot get back what it cut off.
  - **Never crop to make a figure bigger, tidier or easier to fit.** When space is short, make the whole slide smaller or move it full width under the text.
  - **The layout must not cut it either.** Show the entire image on the card and on the PDF page: no `object-fit: cover`, no fixed-height box with hidden overflow, no thumbnail of one region.
  - This holds wherever a handout slide appears: concept cards, question figures (`fig`), both PDFs, the Anatomy 101 deck and the spot trainer.
  - When a PDF page holds several slides (2, 4 or 6 per page), cut along that slide's own border: one entire slide per figure, nothing of its neighbours. When the slide fills the page, use the whole page, trimming only blank margin outside the slide.
  - If a card needs two parts of different slides, use both whole slides, not two crops.
  - Give each figure a caption and a source line: file short name and page, e.g. `Heart contraction & vagus lab slides, p.26`.
  - Every figure is click-to-zoom and opens at full resolution.
  - Figures sit in a column beside the text. Whole slides carry more detail than crops, so give that column about 40–50 % of the card width, or put the slide full width under the text (`---`) when it is wide.
- **Blanks**: 3–8 per card, as `{{blank}}`, only on the key idea each question tests: a mechanism word, a direction, a structure, a cut-off the rule depends on.
  - Never blank minor numbers.
  - Never blank inside a title, heading, figure caption or source line.
  - Never blank a word that also appears unblanked anywhere on the card, figure captions and source lines included; reword the other place instead.
- **How to write them**: the card text lives in `data/lite.js` as a short spec per card. The section file keeps only the card's figures and any flowchart placeholder; `lite.js` loads last and rebuilds the card around them. Block syntax, one string per line:
  - `'> A → B → C'` a chain, drawn as a shaded line with red arrows
  - `'- text'` a bullet
  - `'| a | b |'` a table row (the first row is the header)
  - `'## Label'` a small group label
  - `'! text'` an exam trap or past-paper note
  - `'= formula'` a short centred equation
  - `'@F1'` places figure 1 inline (otherwise figures go beside the text)
  - `'@X1'` places flowchart 1
  - `'---'` sends what follows full width under the text and figures (use it for flowcharts)
  - `'Head:\n- point\n- point'` sub-points: inside any block or table cell, each `\n- ` starts a sub-bullet under the head. Use it for one fact per line. With no head (`'! \n- a\n- b'`), the box holds just the list.

### Interactive flowcharts

Wherever the lecture teaches a **decision procedure**, build an interactive flowchart on that concept card. Examples: reading spirometry, reading an ABG, localising a murmur, working out the ECG axis, or any slide that is itself a flowchart.

- **Use the lecture's own chart.** The boxes, order, cut-offs and wording come from the slide (cite it). Don't invent steps.
- **Built as SVG boxes and arrows** by `src/flows.js` (copy it from rs-peer-tutoring). The card holds `<div class="flowx" data-flow="name"></div>`; the script mounts every placeholder in both decks.
- **Click any box** to read one line on why that step exists.
- **Cases to walk through**: presets from the lecture's worked examples and the past-paper items, plus fields to type your own values. **Next step** lights the path one box at a time, shows the real value at each box and says why it goes that way, ending at the diagnosis.
- Space and Enter inside a flowchart must not move the deck.
- **PDF**: print a static copy of the chart without the controls (`FLOWS.printHtml(name)` in `print.js`).
- **Test**: `tools/flowtest.js` prints every preset's path. Each preset must end at the answer its source gives (the lecture's own answer or the past-paper key).
- Place it full width under the card text: `'---', '@X1'`. A chart that the card's own html does not hold is placed with `'---', '@flow:name'`.

### Interactive anatomy maps

Anatomy cards are the ones the **AC spot tests** hit hardest, and a cadaver photo on its own is hard to read. So on the anatomy cards where a relationship is tested (what drains where, which nerve runs which muscle and what an injury causes, layer order, branching, levels, lymph routes), add an interactive map beside the real figures. Keep the cadaver and handout figures; the map explains them.

- Same engine as the flowcharts: register extra charts with `FLOWS.add(name, {...})` in `src/flows-anatomy.js`. The reference is rs-peer-tutoring, which has sinus drainage, laryngeal nerves → muscles → injury, chest-wall layers with the drain and nerve-block paths, diaphragm openings by level, the airway tree and thoracic lymph drainage.
- Boxes are structures; arrows are the relation (drains into, supplies, branches into, passes through). Use a dashed arrow and a dashed box for "if cut / if blocked → effect".
- **Routes** instead of number fields: each route is a short list of steps (box → next box → why) that answers one spot or MCQ item, e.g. "Recurrent nerve cut", "Inhaled peanut", "Chest drain". Name each route after the clinical question, and give the card and question IDs it serves.
- Click a box → one or two lines on what it is and why it matters.
- Facts come only from the card, its slides and its questions. `tools/flowtest.js` checks that every route step names a real box.
- The map shows the answers, so place it under the card (`'---', '@flow:name'`), never above the blanks.

### Questions

- Every question sits **directly after the concept card it tests**: the data order is concept, its questions, next concept, its questions.
- Types:
  - `q`: MCQ with options and an answer index, or an array for multi-answer items
  - `tf`: true/false
  - `open`: think and explain, with a model answer
- Mark about half as **core**: the ones done on the video. Every section needs some core items.
- Each question has a short English explanation (`ex`) plus Thai explanation bullets (see below).

### Thai layers

Thai med-student register: Thai sentences, English medical terms kept in English, arrows for chains. Faithful to the card or question, with no new exam facts.

- **Thai answer bullets** (`THAI_Q[id]`): 1–3 bullets per question. They say why the right answer is right and why the traps are wrong.
- **Thai key points** (`THAI_CONCEPT[id]`): 1–3 bullets per concept card.
- **Thai section intro** (`THAI_SEC[id] = {big, traps}`): one "big picture" sentence plus 3–5 common exam traps.
- **Thai explanation of every concept card** (`THAI_EXPLAIN[id]`):
  - 3–5 short lines, about 250–400 characters in total.
  - Each line is a bold topic, then the cause → effect chain (`<b>RAAS</b> angiotensinogen → Ang I → Ang II → หดหลอดเลือด + aldosterone`).
  - Shown as a bulleted list, not paragraphs.
- **One fact per line here too.** Two facts under one topic become sub-points: `<b>ATP</b>:\n- ADP + Pi ได้ ~30 kJ/mol\n- AMP + PPi ได้ ~100 kJ/mol`. Unrelated facts become separate bullets, within the bullet limits above. Never join them with ` · `.

### Tutor-only layers

These appear only in the tutor deck.

- **English recording script** (`SCRIPT`):
  - A video plan on the start card: about 5 videos, which sections each covers, and target minutes.
  - Per section: an opening SAY line and an "Understand it: the 80%" summary of 5–8 points.
  - A **SAY** line (1–2 spoken sentences) on every concept card and every core question.
- **Tutor notes in Thai** (`TUTOR_NOTES[id] = {b: [...], d: [...]}`):
  - **Brief Thai bullets** (3–5 per card) with knowledge **beyond the slide** that helps explain it: mechanisms, analogies, mnemonics, clinical links, drug links, common confusions. Write chains as `A → B → C`.
  - Optional small **plain-text diagram**, kept in English and ASCII/arrows. Thai vowel marks have zero width in monospace and would break the alignment.
  - Mark any candidate explanation that is not settled (for example "why did HR fall in this lab trace?") with `อาจเป็นเพราะ`.
  - Textbook-level facts only. Accuracy first.

## Deliverable 1: student deck

Page `student.html` (also `index.html` and `dist/deck.html`).

- **Bar**: section tabs, Present / Browse toggle, **Core only** filter, light/dark toggle, full screen.
- **Start card**: kept plain.
  - Chips and title.
  - Two large numbers (concepts, questions) on the left. On the right, a row of QR blocks, so students can scan them off a shared screen. Each block is stacked: a one-line caption, the QR code (about 112 px), and the link in small monospace without `https://`.
    - **"Scan to open the interactive deck"**: the site root, e.g. `kaopunnawit.github.io/ns-peer-tutoring`.
    - **"Scan to download AC-based learning (PDF)"**: `<course-topic>-ac-based-learning.pdf` (the link has `download`).
    - **"Scan for the spot trainer"**: `spot/`, only for anatomy courses that have one (Deliverable 4).
  - Each QR block links to its target. On phones (≤560 px) hide the captions and QR codes and keep only the links.
  - Thin rules above and below the numbers-and-QR row; no boxes or colored panels.
  - The section "stations".
  - A one-line legend: `core done in the video`.
  - No how-to boxes and no explanatory prose; the keyboard hints live in the pager line. It must not look AI-generated.
- **Section card**: Thai big-picture sentence, counts, Thai exam-traps box, list of its concept cards.
- **Concept card**:
  - Thai key points box on top, then the short card body (chains, bullets, small tables, figures beside), then any interactive flowchart full width.
  - Cloze blanks:
    - Space reveals the next blank.
    - Enter reveals all.
    - R hides them again.
    - Clicking a blank flips it.
    - The Reveal button shows how many are left.
  - Under the body, a collapsible panel labelled **Explanation** with small text "ภาษาไทย · click or press L". It holds the Thai explanation.
    - It starts **closed**, because it gives away the blanks.
    - Its open state is remembered (localStorage) for the following cards.
- **Question card**:
  - Options as buttons.
  - **Clicking an option reveals the answer immediately**: green for correct, red for a wrong pick, with the Thai bullets and any recall note.
  - Keys: letter keys A–F only select; Space reveals; T/F for true/false; R resets.
- **Browse mode**: one scrolling worksheet, search box, "Show all answers" toggle.
- **Sync and saved state**:
  - URL hash = current card ID.
  - Position is stored in localStorage `<prefix>:pos` and broadcast on a BroadcastChannel, so the tutor deck can follow.
  - **Reset progress**: a button in the top bar asks to confirm, then removes every localStorage key this deck wrote (position, Explanation open state, revealed or answered state) and returns to the first card.
- Swipe left/right on phones. Layout must work at 390 px wide with no horizontal scroll.

## Deliverable 2: tutor deck

Page `tutor.html` (also `dist/notes.html`).

- Same cards and order as the student deck, with everything revealed: answers marked, all blanks filled.
- Shows:
  - Thai bullets.
  - SAY boxes.
  - The video plan on the start card.
  - The 80% summary (collapsible) on section cards.
  - On each concept card: the **โน้ตผู้สอน · นอกเหนือจากสไลด์** box (Thai tutor notes plus diagram), then the Thai Explanation panel, open.
- **Follow student** checkbox: when ticked, the tutor deck jumps to whatever card the student deck shows (same browser; localStorage plus BroadcastChannel).
- A "Student deck ↗" link in the bar.

## Deliverable 3: AC-based learning PDF and Tutor PDF

Always name every PDF file after the **exact course and topic** (never generic `student.pdf`):
- **AC-based learning PDF**: `<course-topic>-ac-based-learning.pdf` at the repo root (e.g. `ns1-anatomy-physiology-physics-ac-based-learning.pdf`). Use the label **"AC-based learning"** (not "Student handout") on the cover chip, page footer, QR caption, and README.
- **Tutor PDF**: `<course-topic>-tutor.pdf` at the repo root (e.g. `ns1-anatomy-physiology-physics-tutor.pdf`).

### AC-based learning PDF (`<course-topic>-ac-based-learning.pdf`)

- A4 portrait, light theme, page footer with title, `AC-based learning`, and `page / pages`.
- **Cover**: the same plain style as the start card.
  - Chips (including `AC-based learning`) and title.
  - Two large numbers (concepts, questions) on the left. On the right, two QR blocks in the start-card style, each a caption above a QR code about 36 mm wide, then the link in small monospace:
    - **"Scan to open the interactive deck"**: the Pages root URL (the student deck).
    - **"Scan to download AC-based learning (PDF)"**: the PDF's own URL, so a printed or projected copy leads to the file.
  - Decode every QR back to prove it scans.
  - A contents table. Per section it gives: starts p., concepts and questions count, quiz answers p., blank answers p., Thai explanations p. All page numbers are real.
  - The one-line `core` legend.
  - No how-to text.
- **Body, in deck order**: concept 1, then its quiz, then concept 2, then its quiz, and so on.
  - **Each concept gets exactly one page.**
    - It is never split.
    - If it is too tall, shrink it to fit (CSS `zoom`, binary search).
    - The first concept of a section carries a section band.
  - **Include all lecture screenshots — even slides that reveal answers**: unwrap `<details class="figans">` in `print.js` so answer-revealing lecture slides render open right on the concept page. That way students can read from the lecture screenshot and fill in the numbered cloze blanks.
  - Screenshots are **whole slides** here too, never crops. Students open this PDF in GoodNotes on an iPad and zoom in on their own, so the slide must be complete and stay sharp when zoomed:
    - Embed each slide at its full rendered size (about 2×). The print step must not downsample it or recompress it into blur.
    - When a concept page is shrunk to fit, shrink the slide; never crop it. Keep each slide at least about 80 mm wide (move it full width under the text if needed) so it also stays readable in print.
  - **Cloze blanks stay empty**: each is a numbered box sized to its answer, and the answer text is **not in the file**.
  - The concept page footer says how many blanks it has, plus "answers p. X · Thai explanation p. Y".
  - The **Thai key points are not on concept pages**, because they would fill in the blanks. They go to the back.
  - **Quiz on that concept**:
    - Header: `Quiz · <concept ID> · <title>`, the question count, "answers p. X".
    - Two columns, numbered by question ID, core chip, **no answers**. Expect about 10–20 items per page.
    - A short quiz sits under its concept only if the **whole** quiz fits in the space left; otherwise it starts the next page.
    - The next concept always starts a new page.
- **Back of the file**, all answers and explanations:
  1. Quiz answer key: answer letter and text, Thai bullets and recall notes, grouped by concept with "quiz p. N".
  2. Answers to the numbered blanks, concept by concept.
  3. Each concept's Thai key points plus Thai explanation.

### Tutor PDF (`<course-topic>-tutor.pdf`)

Built from the same deck via `node print.js --tutor` (`dist/print-tutor.html`). A4 portrait, light theme, page footer with title, `Tutor guide`, and `page / pages`.

- **Cover**: `Tutor guide · all answers revealed` chip, counts (`concepts`, `questions`, `core`), QR blocks for `tutor.html` and `<course-topic>-tutor.pdf`, the video recording plan table, and a contents table with real page numbers.
- **Section intro page** before each section's first concept: Thai big picture, opening **SAY** box, **Exam traps**, and the **"Understand it: the 80%"** summary.
- **Concept pages** (one page per concept, scaled to fit):
  - All **cloze blanks revealed inline** (highlighted, no empty boxes).
  - **Thai key points** and the card's **SAY** box on top.
  - All lecture screenshots open (including `figans`), as whole slides at full resolution like the AC-based learning PDF, and static flowcharts.
  - **โน้ตผู้สอน · นอกเหนือจากสไลด์** (`TUTOR_NOTES` Thai bullets + ASCII diagram) under the body.
- **Quiz after each concept** (two columns, **all answers revealed inline**):
  - Correct option(s) highlighted in green, with the answer line, Thai explanation bullets, recall note (if any), and the **SAY** box on core questions.
- **Back of the file**: `Concepts in Thai` (`THAI_EXPLAIN`) for quick reference.

### Building and verifying both PDFs

- `print.js` writes `dist/print.html` (AC-based learning) and `print.js --tutor` writes `dist/print-tutor.html` (Tutor guide).
- `tools/pdf.sh` prints each with headless Chrome until page numbers settle (`tools/pdftext` via PDFKit on macOS, poppler `pdftotext` on Linux, or PyMuPDF on Windows, then `tools/pages.js` / `tools/pages.js --tutor`).
- Verify that every cross-reference is unchanged, no concept page clipped its content, no table is clipped (`data-tclip`), and all four font families are embedded in both PDFs.

## Deliverable 4 (anatomy courses only): Anatomy 101 deck and spot trainer

Build these **only when the course has enough gross anatomy**: a gross-lab attendance checklist plus at least three gross-anatomy lectures or labs with cadaver dissection, or AC spot tests that are mostly cadaver stations. A physiology- or radiology-only block gets neither. Say in the final report whether you built them and why.

Reference: [ns-peer-tutoring](https://github.com/KAOPUNnawit/ns-peer-tutoring) builds both for NS I and RS I. The NS repo holds the sources (`anatomy/src/`, `spot/src/`); each course repo gets its own `anatomy/` and `spot/` folders.

### Anatomy 101 deck (`/anatomy/`)

Cadaver to lecture, one section per gross-anatomy lecture.

- **Concept cards**: whole handout slides (never crops) and short cloze points.
- **Cadaver steps**: an atlas plate with numbered labels to name, the matching whole handout slide beside it, and what to find and compare (relations).
- **Lab-clip notes**: what the group said at the bench, with the myths corrected.
- **Connection maps**: nerves, arteries, veins and lymph as clickable flowcharts.
- **Past spot stations**: after the section, with their station photos.
- A tutor deck and a PDF, as for Deliverables 1–3.
- **QR codes** on the start card and the PDF cover: open this deck (`anatomy/`), download its PDF (`anatomy/student.pdf`), and open the spot trainer (`spot/`).

### Spot trainer (`/spot/`)

Image-occlusion practice of **every checklist structure** on cadaver photos. It must actually teach, not just show labelled pictures. The same rules, standalone and in more detail: https://github.com/KAOPUNnawit/anatomy-spot-trainer-prompt

- **Checklist → structures**: split compound items into separate cards. "Infrahyoid (strap) muscles" becomes four; "CN III, VI, VII, VIII, XII" becomes five.
- **Photos**: up to four per structure, from different dissections, so students learn the structure and not one picture.
  - Find them in the atlas by legend name, within the right page range.
  - Use cadaver photos only: no drawings, MRI/CT or angiograms.
  - Prefer legend entries that name only that structure.
- **No printed numbers, no boxes over the specimen.**
  - Point with a thin arrow along the atlas's own leader line, ending at the structure.
  - Where the atlas labels are vector overlays, export the raw photo: it is clean.
  - Where numbers and lines are part of the photo, find the numbers (OCR), follow each line to its **real** tip, then crop the number margins and inpaint the lines. A straight walk stops early where a leader bends, crosses a dark cavity (a black line cannot be seen there) or ends in a small printed arrow, and the arrow then points at the start of the rest of the printed line, not at the structure. At the end of each walk, follow any thin straight piece of printed ink (black over light tissue, white over dark, the same on both sides) leaving at another angle, up to three bends; go on where the same straight line comes out of a dark patch; then walk through a printed arrowhead. Erase **every** printed line, not only the ones whose number was read: also trace lines crossing the number margin or the photo edge, erase fork branches, and after inpainting erase thin ink stubs still touching an erased line. Past a gap, continue only into a solid stretch of printed ink (10+ px, strong, black or white): a weak blip or a red / cream / brown stretch in line with the leader is tissue, and taking it puts the tip on the structure next to it. Where a last piece is too short or faint for the tracer, record its heading for that (page, figure, number) after looking at the original, and let the tracer walk it; never place a tip by hand. Keep the bends in the path, and draw the short arrow straight onto the tip from 17 % back along the leader. Make the tracer fast by sampling every angle and distance of a search at once with NumPy (the same float32 / float64 arithmetic as one pixel at a time) and batching its rays, and prove old and new give identical paths and cleaned photos on every figure before switching, feeding both the same OCR result (Vision OCR can vary between runs): correctness comes before speed.
  - Drop any tip that sits on the photo border (the line was lost) and any number that was not read directly.
- **After the answer**, show:
  - *how to find it* on the cadaver (landmarks, relations)
  - *why it matters* (function, clinical point, exam trap)
  - a Thai line
  - a **connection map** for every structure, drawn like the Anatomy 101 flowcharts, with the structure's own box lit: what supplies or drains it, what it branches into, its layer, or what lies next to it. Reuse the deck's maps where the structure is a box in one; write new ones (same tree syntax) for muscles, bones and joints, meninges, the eye and the walls of the nose and larynx. Map each structure to one or two maps by box name, and make the build fail when a structure has no map or its box is missing. Put the map under the photo on wide screens (it is too small in the answer panel) with a link to it from the panel, and after the panel on a phone. Show it after quiz and find-it answers too, and with the tutor sheet's notes. Expand opens it full screen
  - the whole lecture slide (never a crop), click-to-zoom
  - the neighbours on the same photo (hover shows their arrow)
  - the other photos
  - the past spot stations that asked it
- **Modes**:
  - Drill: a round is **every structure** of the chosen lab (or item), once each, in random order. Keep it simple, not Anki: no grading buttons, no intervals, no due dates, no cap on new cards.
    - Answer with four choices by default (distractors from the same photo), or switch to typing. A typed answer is checked automatically (with an "I was right" override); with nothing typed, the student marks *Got it* or *Missed it*.
    - A correct answer counts and the card leaves the round. A miss does **not** count: the card comes back three cards later. The counter shows *named / total*, and the round ends only when every structure has been named.
    - The end screen lists the structures missed at least once, with a button to drill just those. Hints are available.
  - Quiz: four choices, with distractors from the same photo. A miss shows where the chosen structure really is.
  - Find it: four lettered arrows on one photo.
  - Spot exam: timed past stations, auto-marked with a manual override.
  - Atlas: every label on a photo, with a hide-names self-test.
  - The home page mirrors the lab checklist. Give each lab a big *Drill Lab N* button: that is what most students use.
  - Tick a checklist item as soon as each of its structures has been named correctly once (choice, typed answer, *Got it*, quiz or find-it). Students can untick or tick by hand.
  - Every page carries the note ห้ามส่งต่อนอก MDCU · รูปติดลิขสิทธิ์.
  - The arrow ends where the printed leader really ends (round its bends, at the point of a printed arrowhead). As a fallback for a line the tracer missed, show under every arrowed question, in *How it works* and on the tutor sheet the note: ถ้าลูกศรสีเหลืองชี้ลูกศรสีดำเล็ก หรือขีดสีดำอยู่ ให้ยึดตามสีดำเล็ก (ใช้ลูกศรสีเหลืองใหญ่ชี้เลยมันจะเห็นไม่ชัด).
  - **QR codes** of both courses' trainers: small on the home page, and full screen from a **QR** button in the top bar of the trainer and the tutor answer sheet, for a shared screen.
  - The four choices never include the same structure twice under different names (e.g. "Parotid (Stensen's) duct" and "Parotid duct", or "Facial a." and "Facial artery"). Compare names with parentheses removed and abbreviations expanded.
  - A **tutor answer sheet** (`spot/tutor.html#lab=N`) shows every item and structure of a lab on one page: the photo with its arrow, the checklist number and the answer, with optional notes. It fits on one screen and prints as one landscape page per lab. Link it in the README.
  - Progress stays in the browser (`localStorage`); no server.
  - A **Reset progress** button on the home page asks to confirm, then clears the checklist ticks and every drill's saved state, so a student can start the labs again.
- **Verify**:
  - Build contact sheets of every chosen view with its arrow, and look at all of them: the tip must sit on the named structure.
  - Audit every arrow against the atlas as printed, not against your own output: render the page (vector labels) or the original image (printed labels) at each tip and check that it sits on the very end of Rohen's line and that the line starts at its own number. Re-audit every arrow that moves after any tracer change.
  - Scan every arrow tip on photos with printed labels for a thin line of printed ink running on past it; each hit is a bend or hidden stretch the tracer missed. Fix the tracer and compare all tips before and after. Look at every photo with printed labels at full size for leftover lines.
  - Open every mode in headless Chrome with no JS errors, at desktop and phone width.
- **Copyright**: atlas photos and course slides are for educational, non-profit use inside the class. Keep a `legal.md`, put the source credit in the footer, and never commit the atlas PDF.

## Engine

Reuse the reference repo:

```
git clone https://github.com/KAOPUNnawit/rs-peer-tutoring.git ref
```

- **Copy the engine** (from rs-peer-tutoring, the newest):
  - `data/lib.js`, `data/lite.js` (keep the engine at the top; replace the card specs)
  - `src/flows.js`, `src/flows.css`, `tools/flowtest.js` (keep the drawing code; replace the charts)
  - `src/base.css`, `src/deck.css`, `src/notes.css`, `src/print.css`
  - `src/deck-app.js`, `src/notes-app.js`, `src/deck-body.html`, `src/notes-body.html`
  - `build.js`, `check.js`, `print.js`
  - `tools/pdf.sh`, `tools/pdftext.swift`, `tools/pages.js`
- **Replace all content**:
  - `data/<section>.js`
  - `THAI_*`
  - `src/thai-explain.js`, `src/tutor-notes.js`, `src/tutor-script.js`
  - `img/`
  - The branding strings
- Keep `THAI_Q` / `THAI_CONCEPT` / `THAI_SEC` in one shared `src/thai-data.js` loaded by both pages and by `print.js`, as rs-peer-tutoring does.
- **Sub-points** (one fact per line): `CVS.sub` in `data/lib.js` turns `'Head:\n- a\n- b'` into the head plus a nested list.
  - Every list in both decks, the flowchart panels and both PDFs emits its items through `CVS.li`.
  - The `lite.js` blocks and table cells go through `CVS.sub`, and the chain, trap and paragraph boxes are `div`s so they can hold a list.
  - `check.js` rejects ` · ` with spaces in any text field except `src`.
  - If the reference engine lacks these, port them from [cellbio-peer-tutoring](https://github.com/KAOPUNnawit/cellbio-peer-tutoring): `data/lib.js`, `data/lite.js`, the `.sub` rules at the end of `src/base.css`, and the lint in `check.js`.
- Skip the reference's `gen.js` / `patch.js` / `old/` pipeline. Write the `data/*.js` files directly.

**Data schema**, one file per section:

```js
CVS.add({ id: "R", short: "Regulation", title: "…", kind: "Lecture", blurb: "…", items: [
  { t: "c", id: "R-C1", title: "…", src: "Lab slide", html: "<figure class=\"scan\">…</figure>" },  // text comes from data/lite.js
  { t: "q", id: "R1", src: "AC77", core: true, q: "stem", o: ["A", "B", "C", "D", "E"], a: 0, ex: "English explanation", flag: "recall note (optional)", fig: "<figure…> (optional)" },
  { t: "tf", id: "F5", src: "Lab quiz", core: false, q: "…", a: true, ex: "…" },
  { t: "open", id: "R23", src: "AC75", q: "…", ans: "model answer" }
]});
```

- Card text, in `data/lite.js` (listed last in `data/sections.json`):
  ```js
  S_('R-C4', [
    '> BP ↑ → wall stretch → carotid sinus ({{CN IX}}) + aortic arch (CN X) → {{NTS}}',
    '> Then:\n- vagus ↑ → HR ↓\n- RVLM inhibited → sympathetic ↓ → BP back down',
    '! \n- Carotid sinus = {{baroreceptor}}\n- Carotid body = chemoreceptor'
  ]);
  ```
- IDs: `<section>-C<n>` for concepts and `<section><n>` for questions, in deck order.
- `node check.js` must report no errors: unique IDs, valid answer indexes, every question after a concept, every `THAI_*` key matching a real card, no ` · ` joining facts. It also warns when a card has fewer than 3 or more than 8 blanks, or a blank's answer shows elsewhere on the card; clear every warning.
- `node build.js all` bundles each page into one self-contained HTML file with inline CSS and JS. Images are referenced from `img/` (root pages) and `dist/img/` (pages in `dist/`).
- Fonts (Google Fonts):
  - Bai Jamjuree (display)
  - IBM Plex Sans + IBM Plex Sans Thai (body)
  - IBM Plex Mono

## Verification

Do all of this before reporting.

- `node check.js`, then `node build.js all`, then `tools/pdf.sh`. All three must pass with no clipped pages and no moved cross-references.
- **Headless Chrome screenshots**: a concept card, a revealed question and the tutor deck, at desktop width and at phone width.
  - Include a card with sub-points: each fact sits on its own line, in the deck and on its PDF page.
  - Headless screenshots won't go narrower than about 500 px. For a true 390 px check, load the page in a 390 px iframe served over http.
  - Port 8765 is Anki's, so don't use it.
- **Reset progress**: reveal or answer a few items, reload and see them kept, press Reset progress, reload again, and confirm that everything starts hidden and no key of the deck is left in localStorage.
- Render 4–6 PDF pages to PNG and look at them: cover, a concept page with its quiz, a full quiz page, an answer-key page, a blank-answers page.
- Check every course figure against its source page: each must be one entire slide with all four edges, its title and any footnote present, and nothing of a neighbouring slide. Re-render any that cut a slide off.
- Check the slides as they are shown, not only the image files: on a concept card and on a PDF concept page, all four edges of every slide are visible.
- Check the zoom students will use in GoodNotes: list the images embedded in each PDF (`pdfimages -list` or PyMuPDF) and confirm every slide kept its full pixel size, then render one concept page at about 4× and read the smallest label on its slide.

### Pitfalls already hit

- Headless Chrome's print width (about 703 px for A4) trips `max-width: 760px` breakpoints. Pin the concept layouts in print CSS and avoid `vh` units, or the on-screen fit measurement won't match print.
- Remove `loading="lazy"` from images in the print HTML.
- Headless Chrome may fail to fetch Google Fonts and silently print with system fonts (more pages, wrong look).
  - Keep local copies (`tools/fonts.sh` writes `dist/fonts/`, git-ignored) and link them from the print HTML.
  - Make `tools/pdf.sh` fail unless the PDF embeds Bai Jamjuree and IBM Plex.
- QR codes (deck, PDF download, spot trainer): make each with macOS Core Image (`CIQRCodeGenerator`, `tools/qr.swift`), save it as SVG in `img/`, and decode it back with `CIDetector` to prove it scans. No packages needed.
- PDF text extraction splits words ("a n d") and garbles Thai. Match page markers on English phrases with spaces removed.
- Chrome may not be in `/Applications`. Find it, or pass `CHROME=/path/to/Google Chrome`.
- The swift tools need `swiftc`. Don't install packages without asking.
- In `lite.js`, split table rows on spaces only (`/ *\| */`), never `\s*`. With `\s*` the split eats the newline that starts a `\n- ` cell, and the first sub-point shows as a literal "- ".

## Deploy

Start this as soon as Verification passes. Don't stop to ask first; the live links belong in the final report.

- Create the repo (`gh repo create <owner>/<name> --public`).
  - GitHub Pages on a free account needs a **public** repo.
  - Course figures are already in the user's material, but say in the report that the repo is public.
- Enable Pages from `main` / root: `gh api -X POST repos/<owner>/<name>/pages -f source[branch]=main -f source[path]=/`.
- Set the repo About website to the Pages root and a description that names `student.html`, `tutor.html`, `<course-topic>-ac-based-learning.pdf` and `<course-topic>-tutor.pdf`.
- **README**:
  - Top: an "Open it" table with the live links to the student deck, tutor deck, **AC-based learning PDF**, and **Tutor PDF**, plus one line on *Follow student*.
  - Then: sections, pages, build commands.
  - Each PDF link carries a version tag `<pdf-name>?v=<first 8 hex of its sha1>`. `tools/pdf.sh` refreshes both on every build, because Pages lets browsers cache files for 10 minutes.
- Commit with clear messages and push. Then wait for the Pages build (`gh api repos/<owner>/<name>/pages/builds/latest`) and check all live URLs:
  - HTTP 200.
  - Each live PDF's hash equals the local one.
  - The live decks contain the new content.

## Working style

- Brief progress lines while you work. Don't paste large content into chat.
- If the user also has other agents (e.g. Gemini) committing to the repo, run `git fetch` and check `git status` and `git log` before each edit and push.
- When the user asks for a change to one deliverable (e.g. the PDF), don't restructure the others.

## Final report

- Live links: student deck, tutor deck, PDF (and the Anatomy 101 deck and spot trainer when built).
- Counts per section: concepts, questions, core, blanks, figures, PDF pages.
- What was verified and how. What was not verified.
- Source conflicts and slide errors, as a table.
- Departures from this prompt, with the reason.
- Uncertain answer keys and recall notes the tutor should check before recording.
