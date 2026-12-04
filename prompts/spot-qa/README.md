# Demo Spot I: question and answer-key PDF + reusable prompt

A printable PDF for the Demo Spot I spot test (NS I, CVS I and RS I): 62 stations, 124 questions. The pages alternate: a question page, then that station's answer page. The repo also holds the prompt to make the same kind of PDF for another spot test.

| File | What it is |
|---|---|
| `Demo_Spot_I_QA.pdf` | 126 A4 pages: cover with chapter table, table of specification, then question and answer pages for stations 1–62 |
| `PROMPT.md` | Prompt to give Claude to build a similar PDF from a new question file, answer key and handouts |
| `src/` | The build used for this PDF (HTML + CSS → Chromium → PDF), the 124 explanations (`items.py`), the station order (`station_order.json`) and the Google Form key script (`form_apply_keys.gs`) |

## What's on each page

- **Question page:** the station's pictures and its two questions, exactly as in the Demo Spot I problem file.
- **Answer page:** the keyed answer with a short explanation, a connection map or summary table, and screenshots of the matching lecture handout page.
- **Every station page:** a blank **Gross table** box in the top-right corner, for writing the gross table number by hand.

The order and numbering follow the official answer key, `AnswerKey_demoSPOT.pdf`. The connection maps and summary tables were made by AI and may contain mistakes; check anything doubtful against the handouts.

## Answer key notes

- **Q40 (Station 20, superior articular process):** the official key marks **C**, but C points to the tip of the spinous process. This PDF and the Google Form use **D**, the facet behind the pedicle. Switch back to C if the official answer must stand.
- **Questions where a second answer could be argued:**
  - **Q1:** the pale process at B also lacks Nissl substance.
  - **Q30:** options D and E both describe respiratory epithelium.
  - **Q53:** the picture has two D labels and no E.
  - **Q119:** label B also looks left-lung-only.

## Rebuilding

`src/build.py` writes the HTML and `src/render.py --pdf` prints it. They need things this repo leaves out:
- the picture and handout crops (`assets/`);
- the flowchart engine `flowsvg.py` / `flows.py` from `ns-peer-tutoring/anatomy/src`;
- Playwright with Chromium.

The paths in the scripts point at the original build folder, so adjust them before running.

For educational, non-profit use within MDCU. The exam pictures belong to the Demo Spot organisers and the lecture screenshots to the faculty handouts.
