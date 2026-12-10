# Prompt: spot-test question / answer-key PDF

Copy everything inside the box into Claude, in a chat or project where it can run code and create files. Fill in the `[ ]` parts and attach the files.

````text
Make a printable study PDF from a spot test (practical identification exam) for medical students. The pages alternate: a question page, then that station's answer page.

INPUTS
1. Question source: [Google Doc link or PDF]. Take every question, option and picture on the question pages from this file only.
2. Official answer key: [PDF]. It has one station per page, with the correct option printed in red. It decides the station order, the question numbers and the answers.
3. Lecture handouts for each chapter: [PDFs]. Use them for the explanations and the lecture screenshots.
4. Table of specification (chapters and number of questions): [paste it, or "in the question source"].
5. Optional: my build source (repo KAOPUNnawit/demo-spot-qa-prompt, src/) and my flowchart engine (flowsvg.py + flows.py in KAOPUNnawit/ns-peer-tutoring, anatomy/src). Reuse them if you can reach them. Otherwise draw clean SVG flowcharts in the same style.

ORDER AND NUMBERING
- Put the stations and questions in exactly the order of the official answer key (Station 1 to N, Q1 to Q2N).
- Match each official question to the question source by its wording and options, never by position. The source may group questions by chapter or restart numbering in each chapter.
- One station = one set of pictures plus its questions (usually 2).

PAGES (A4 portrait)
1. Cover: the title only (e.g. "Demo Spot II"), the colour key for the connection maps (artery, vein, nerve, ganglion, lymph, dural sinus, structure/target, opening, space/chamber, airway) and a chapter table (chapter, stations, questions, question pages). Nothing else: no subtitle, instructions, "how to use" boxes, study tips or branding.
2. Page 2: the table of specification and this one note: "The summary tables and connection diagrams on the answer pages were made by AI and may contain mistakes. Check anything doubtful against your lecture handouts."
3. Then for every station: its question page, then its answer page.

Header on every station page:
- Left: a pill saying QUESTION (filled with the chapter colour) or ANSWER KEY (green outline), with its text centred, then "Station n / N".
- Right: the chapter name in the chapter colour, then an empty box in the top-right corner labelled GROSS TABLE (about 38 × 12 mm, grey border, a dotted line to write on) where I can write the gross table number by hand.
- A thin line in the chapter colour under the header.
- Footer: exam name · course | short hint | page number.

Question page:
- The station's pictures as large as they fit. Keep every label and arrow visible; never crop a label off.
- Then each question with its options exactly as in the source: no fixes, no additions.
- When the options are only letters (A, B, C, D), show them as letter chips.

Answer page:
- Top: a small thumbnail of the pictures. Next to it, for each question: the stem, "✓ letter · option text", and a 1–3 sentence explanation. Say what the labelled structure is, how to recognise it on the cadaver or slide, and why the tempting wrong options are wrong.
- Middle: a connection map, or a small "at a glance" table where a map makes no sense (histology, bones).
  - The map traces where the vessel or nerve comes from, what it branches into or drains to, and what it runs beside.
  - Boxes are coloured by kind. An arrow means "branch / drains to", a double arrow "connected both ways", a dotted line "runs beside, not connected".
  - Tag every map and table "Made by AI: may contain mistakes".
- Bottom: "From the lecture": 1–2 screenshots of the matching handout page(s), cropped to the relevant figure. Caption each one "handout name · p.X — what it shows".
- No "Heads-up" boxes, exam tips or project branding anywhere.

ONE FACT PER LINE
- Never join separate facts with " · ". Students read the pieces as one fact, and the line is hard to scan.
- In an "at a glance" table cell, facts that share a subject go as sub-bullets under a short head. Unrelated facts go in separate rows or cells.
- In an explanation, give each fact its own sentence.
- A map box's second line has no room for a list. Use ", " between names of the same kind and "; " between attributes ("cupula; rotational acceleration").
- Only labels that are not facts keep the dot: the footer, the answer line ("✓ letter · option text"), panel headings and screenshot captions.

ANSWER ACCURACY (this is for an exam)
- Use the official answer key, and check every answer against anatomy and the handouts.
- If you think the official key is wrong, don't change it silently. Before building, list the station, question, official answer, your answer and your reason, and ask me what to use.
- Also list questions where a second option could fairly be argued.
- Every explanation must agree with its key letter and option text.

BUILD AND CHECKS
- Build HTML + CSS and print it to PDF with headless Chromium (Playwright): A4, backgrounds on, no browser margins.
- Fonts: Bai Jamjuree for titles, IBM Plex Sans / IBM Plex Sans Thai for body text, IBM Plex Mono for labels.
- Check every page before delivering:
  - nothing overflows or is cut off, and the footer stays on the page;
  - flowchart text is readable (scale at least 0.6);
  - lecture images are at least about 55 mm wide;
  - pictures are not stretched;
  - no explanation, table cell or map box joins separate facts with " · ".
- Read the text of the finished PDF back. For every question, confirm that the station number, question number, stem and keyed letter match the official answer key, and report the count (e.g. 124/124).
- Deliver the PDF with a short list of anything you flagged.

OPTIONAL: GOOGLE FORM ANSWER KEY
If I give you a Google Forms quiz link, use Apps Script (FormApp) to set each item's correct choice and put the explanation in its feedback for both correct and incorrect answers. Match items by their title number = official question number (src/form_apply_keys.gs in my repo does this). Then read every item back, compare it with the official key, and report any mismatch.
````

## Notes

- The station order comes from the official answer key, not the question doc. In Demo Spot I the doc was grouped by chapter, so doc Q15–16 were official Q9–10. Matching questions by wording avoids keying the wrong question.
- If the answer key marks answers some other way (bold, highlight, a separate table), say so in input 2.
