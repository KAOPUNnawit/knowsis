# Handout ProMax prompt

Handcrafted by : Punnawit Wasinrat   
Medical student at Faculty of Medicine Chulalongkorn University, Thailand

**An AI prompt that turns a lecture handout into a follow-along handout for GoodNotes.** Give an AI your lecture PDF, your past papers and this prompt. You get back a PDF with one page per topic, in the order the lecturer teaches it, to open in GoodNotes during the lecture.

Each page has:

- the slide range in the header, so you find your place as the slides change
- the lecture's own pages for that topic, shown whole as the source you read and check facts against
- an optional AI-generated Mermaid diagram when a pathway, decision tree, or branching structure is clearer visually, labelled as AI-generated
- short bullet points that summarize those pages as a study aid, with the words to remember in bold and underlined, ready for GoodNotes tape
- a notes column for what the lecturer adds
- the past-paper (AC) items on that topic, each tagged with every year it appeared
- the answer key at the foot of the page, printed upside down, with a short explanation of each answer
- when a TV episode covers the same disease, a line naming it with a brief summary of what happens in that episode

The file opens with a contents page and ends with one or two summary pages.

**→ Get the prompt: [PROMPT.md](PROMPT.md)**

## What a page looks like

<img src="assets/demo-page.png" alt="A handout page titled The porphyrias for slides 31 to 34, styled with the arterial crimson subject-coded editorial accent from data-subject='cvs'. It shows four lecture slides in a two-by-two grid, an AI-generated Mermaid diagram of heme pathway blocks with crimson-highlighted disease boxes, bullets with underlined key words, a 5 mm dotted notes margin on the right, three demo past-paper items, a House M.D. episode line with a short plot summary, and the answer key printed upside down at the foot." width="595" />

*This is the sample page from the template in [PROMPT.md](PROMPT.md). It uses the arterial crimson subject-coded editorial accent for `data-subject="cvs"`, a 5 mm dotted notes margin on the right, an AI-generated Mermaid diagram, and a brief episode summary on the House M.D. line. The slides are mocks drawn for this README, and the questions are written for the demo, not taken from a past paper. With a real lecture, the page shows your lecture's own pages.*

## Pick your path

| | **A. Any AI chat** | **B. AI app with access to your files** |
|---|---|---|
| Where | ChatGPT, Claude or Gemini, in the browser or the phone app | Claude Code, Codex, Antigravity, or the Claude or ChatGPT desktop app |
| Past papers | You attach them | Read from this repository's [past-papers](past-papers) folder |
| Lecture pages, diagrams, and math | Your browser places slide pages when you choose the lecture PDF, renders any Mermaid diagrams, and renders any MathJax equations. Each loads once from the internet only when needed. | The AI renders slide pages from the lecture PDF and renders any Mermaid diagrams and MathJax equations when printing. Rendering diagrams or math needs the internet once. |
| PDF | You print the AI's HTML file to PDF in Chrome or Edge | The AI makes the PDF and checks every page |
| A page that is too long | Marked **TOO LONG** in red in the print preview | The AI splits it before you see it |

## Recommended models and effort

Pick the latest release in one of these Claude or Gemini tiers, and set thinking or effort to `High` for full handouts.

| Model | Effort / thinking | Best for | How to pick |
|---|---|---|---|
| **Claude Opus** (latest release) | `High`, or `Medium` on short clean decks | Best overall for single lectures with heavy past papers, Thai and English exam deduplication, and selective Mermaid diagrams | Claude Code: `/model opus` and `/effort high`. claude.ai or Claude Desktop: Opus with Extended thinking on. |
| **Claude Sonnet** (latest release) | `High` | Default choice for 10 to 20 lecture block batches when you want faster runs or need to preserve Opus quota | Claude Code: `/model sonnet` and `/effort high`. claude.ai or Claude Desktop: Sonnet with Extended thinking on. |
| **Gemini Pro** (latest Pro or Thinking release) | `High` | Large past-paper folders or image-heavy slide PDFs that benefit from a 1M+ context window and strong native PDF vision | Gemini app: Pro or Thinking mode. Antigravity or Google AI Studio: latest Gemini Pro with `High` thinking. |
| **Gemini Flash** (latest Flash release) | `High`, or `Medium` on short text-heavy decks | High-speed option for large block batches when quota or speed matters. Double-check printed slide numbers and Mermaid labels on dense pages. | Gemini app: Flash or Fast mode with thinking on. Antigravity or Google AI Studio: latest Gemini Flash with `High` thinking. |

### When to adjust effort

- **Use `High` by default.** A full five-stage handout run reads printed slide numbers, filters and merges multi-year AC items, and matches `dramas/episodes.tsv`. It also decides where a Mermaid diagram helps without duplicating slides and runs the self-check before handing over.
- **Drop to `Medium` for small jobs.** Use it on decks under 30 slides with few past papers, or for targeted follow-up edits such as `Split topic 4 into two pages` or changing `data-subject`.
- **Skip `Low`, `Minimal`, and lightweight tiers for full handouts.** Claude Haiku, Gemini Flash-Lite, and low-effort runs drop printed slide numbers, miss AC items, or output broken Mermaid diagrams. Keep `Low` for mechanical follow-ups after the PDFs are finished, such as Stage 5 Google Drive uploads or GitHub README updates.
- **Save `Xhigh` or `Max` for unusually large decks.** Use it only on 100+ slide decks with a large past-paper pool where `High` still misses items. On normal lectures, it raises latency and token cost with diminishing returns.

## Path A: any AI chat

1. Download [PROMPT.md](PROMPT.md) and [dramas/episodes.tsv](dramas/episodes.tsv) from this repository.
2. Open ChatGPT, Claude or Gemini. Attach PROMPT.md, episodes.tsv, your lecture PDF and the past papers for the course from the AC drive. [past-papers/index.tsv](past-papers/index.tsv) shows which files belong to each course. Then type: *Follow PROMPT.md for the attached lecture.*
3. Save the HTML file that the AI gives you. If it gives a code block instead, copy it into a plain-text file and name it `lecture-handoutPM.html`.
4. Open the file in Chrome or Edge on a computer. In the bar at the top, choose your lecture PDF and wait for *All pages placed*.
5. Choose **Print**, then **Save as PDF**. Set the paper size to A4, margins to None, background graphics on, and headers and footers off.
6. Open the PDF in GoodNotes.

## Path B: AI app with access to your files

1. Clone this repository once: `gh repo clone KAOPUNnawit/handout-promax-prompt`. On a new computer, also unzip the AC drive from Google Drive into its `past-papers` folder.
2. Open your AI app in the repository folder.
3. Attach the lecture PDF, or give its path, and type: *Follow PROMPT.md for this lecture.*
4. The AI renders the lecture's pages into `<lecture>-handoutPM-slides/`, then saves `<lecture>-handoutPM.html` and `<lecture>-handoutPM.pdf` in the lecture PDF's folder. Every file it makes has `handoutPM` in its name. Open the PDF in GoodNotes.

The AI needs Chrome, Chromium or Edge on the computer to make the PDF, and internet access once when any page includes a Mermaid diagram or a MathJax equation. Without a browser, it hands you the HTML file as in Path A. On a Mac it renders the pages with [tools/render_pages.swift](tools/render_pages.swift).

## Whole-block batch, Google Drive, and GitHub

You can give the AI a whole folder of 10 to 20 lecture PDFs for one subject block, such as CVS I or GI I. The AI processes the lectures in order and builds each lecture as its own separate handout PDF, never merged into one file, named in teaching order: `01-abdominal-wall-handoutPM.pdf`.

After the handouts are finished, the AI asks once per block before it publishes anything. It names the public repository, the Drive folder, and any original lecture PDFs that still show patient details, and publishes only what you agree to. A Drive folder you give for the cover's QR codes is not a yes.

- **Google Drive.** The AI saves each handout as a separate PDF in the subject block's folder, such as `Y1 2/GI I`, and copies the original lecture PDFs you agree to share into its `Original handouts` folder. Give it the block's folder, or a parent folder such as `Y1 2`, in which it makes the block's folder.
- **GitHub block repository.** The AI creates or updates one public repository per subject block, such as `gi-1-handouts` or `ns-2-handouts`, and turns on GitHub Pages so each cover's QR code opens the interactive handout. Anyone with a page's link can view it, lecture pages included. It never commits the PDFs to Git. Its `README.md` lists every lecture, its topics, a **View** link, and a **Download PDF** link to Google Drive. Searching a disease, drug, hormone, or mechanism on GitHub jumps straight to the matching handout.
- **Patient privacy.** Scans in lecture slides (ultrasound, CT, MRI, X-ray, angiogram) often show the patient's name, hospital number and exam date in a corner. Before printing, the AI looks for these and blacks them out in the handout's images, so neither the PDF nor the public site shows them. It leaves your original lecture PDFs untouched and lists every image it changed. Before publishing, it names the originals that still show patient details, so you can keep them out of Drive. On Windows it uses [tools/ocr_windows.ps1](tools/ocr_windows.ps1) and [tools/redact_identifiers.py](tools/redact_identifiers.py).
- **Guided setup.** If Google Drive or GitHub is not connected yet, the AI guides you through connecting them. It covers the GitHub CLI (`gh`), a Google Drive plugin or connector in your AI app, or `rclone` in a terminal. If you skip Drive setup or use browser chat, the AI builds a ready-to-paste `README.md` index or accepts pasted Drive share links.

## In GoodNotes

- **During the lecture.** Follow the slide range in the header, read the lecture's pages at the top, and write on them or in the notes column.
- **After the lecture.** Choose the tape tool and draw over each bold, underlined word. Tap a strip to see the word under it, and tap again to cover it.
- **Answers.** Turn the iPad around to read the key at the foot of the page.

## Past papers (AC)

The [past-papers](past-papers) folder holds the AC drive on your computer: 1,068 files in 33 courses, from Y1_1 to Y3_1. The drive is 11.3 GB, too big for GitHub, so GitHub keeps only its index, [past-papers/index.tsv](past-papers/index.tsv). See [past-papers/README.md](past-papers/README.md).

- The prompt reads the whole pool and keeps only the items on this lecture.
- It merges an item that repeats across years and tags it with every year, such as AC70 · AC74 · AC81.
- It keeps the original wording, including Thai, and adds a short English gloss to a Thai stem.
- It takes answers from an attached official key first, then from the handout, then from settled textbook knowledge marked "(not in the handout)". A doubtful recalled key gets a recall note.
- A topic with no AC item gets one or two practice items written from the slides, tagged Check.
- An item that needs its picture (a graph, ECG, scan or labelled photo) keeps it: the AI crops the picture from the past paper and shows it beside the item, labelled Figure. When only the text survives, it leaves the item out and lists it in the reply.

## Medical drama list

[dramas/episodes.tsv](dramas/episodes.tsv) has 429 rows, each an episode with its disease or topic and a brief plot summary:

| Show | Rows | Source |
|---|---|---|
| House M.D. | 182 | [House wiki, List of medical diagnoses](https://house.fandom.com/wiki/List_of_medical_diagnoses) and Wikipedia ([House season 1](https://en.wikipedia.org/wiki/House_season_1) through [House season 8](https://en.wikipedia.org/wiki/House_season_8)) |
| Grey's Anatomy | 78 | [ABC, Grey's Anatomy Medical Case File](https://abc.com/show/b7d90f97-dbb2-4ab5-b141-f9cbeae53581/category/740480) |
| The Good Doctor | 133 | [The Good Doctor wiki](https://the-good-doctor.fandom.com/wiki/The_Good_Doctor) |
| Cells at Work! | 23 | [Wikipedia, List of Cells at Work! episodes](https://en.wikipedia.org/wiki/List_of_Cells_at_Work!_episodes) |
| Cells at Work! Code Black | 13 | [Wikipedia, Cells at Work! Code Black](https://en.wikipedia.org/wiki/Cells_at_Work!_Code_Black) |

A page names an episode only when the episode's listed diagnosis or topic is what the page teaches, and writes the episode summary from the file's `summary` column. The AI never adds an episode or plot detail from memory. [dramas/README.md](dramas/README.md) explains how each row was checked against its source, the known gaps, and how to rebuild the list.

## If something goes wrong

- **The reply stops partway through a long lecture.** Type *continue*. The AI carries on from the next page. Paste each part after the previous one in the same file.
- **A page says TOO LONG in red.** Ask the AI to split that topic, for example *Split topic 4 into two pages.*
- **Red dashed boxes where the slides should be.** Choose your lecture PDF in the bar at the top before you print.
- **The bar says it could not place the pages.** Check the internet connection, then choose the same lecture PDF you gave the AI.
- **A diagram shows a red error line or raw Mermaid text.** Check the internet connection so the browser can load Mermaid.js once, then reload the page before printing. If the red error line stays, ask the AI to fix that page's Mermaid block.
- **An equation shows raw LaTeX or a red error.** Check the internet connection so the browser can load MathJax once, then reload the page before printing. If the red error stays, ask the AI to fix that page's equation syntax.
- **Thai text shows as boxes.** Print from Chrome or Edge on a Mac or Windows computer, which include Thai fonts.
- **The PDF has blank pages in between.** Print again with paper size A4 and margins None.

## Features

- **Follows the lecture.** One topic per page in slide order, with the slide range in every header. Every handout page is used: content-light slides are folded into their topic, and the reply names every skipped page.
- **The lecture's own pages first.** Each page shows its topic's handout pages whole, never cropped, as the source to read and fact-check. The summary under them is a study aid.
- **Accuracy first.** Bullets and any AI-generated diagrams come only from the handout. Outside knowledge appears only in labelled lines and answer explanations, and only as settled textbook fact. After the build, a second AI model cross-checks the parts where errors cluster against the slide images: diagrams, answer keys, spot keys, and every number, side or direction. Scripts check that past-paper items keep their recalled wording and every year they appeared.
- **Selective AI diagrams.** When a topic teaches a clinical decision tree, pathway failure ladder, or branching map that the slides do not already show clearly, the prompt adds a compact Mermaid diagram labelled as AI-generated. The diagram matches the page's subject accent. Mermaid.js loads only when a handout has a diagram and renders crisp vector graphics for print.
- **Math and chemical equations.** MathJax v3 with `mhchem` renders inline and display math, fractions, physiological equations, and balanced chemical reactions as crisp vector graphics for print. It loads only when a handout contains equations.
- **Tape-ready key words.** Two or three per subtopic, one to five words each, never split across two lines.
- **AC-based learning.** Every past-paper item sits on the page whose bullets answer it, with every year it appeared and an explanation that says why the answer is right.
- **Kept from the [Anki prompt](https://github.com/KAOPUNnawit/Anki-AI-Prompt-Med-School).** Printed slide numbers read off the slides and never guessed, one fact per bullet, continuation lines for contrasts, ⟨enzyme⟩ and {process} markup, synonyms in round brackets, m.) mnemonic and x.) lookalike lines only where they help, the [USMLE] line, summary pages, the component table and a self-check before handing over.
- **Netflix-based learning.** Episodes from five shows, checked against their sources, each with a brief episode summary beside the diagnosis.
- **Minimal, subject-coded pages.** Each A4 page uses one accent color from nine subject-block presets in [PROMPT.md](PROMPT.md), with neutral slate by default. Examples include arterial crimson for CVS and hematology, terracotta orange for GI, steel blue for respiratory, and deep plum for nervous system. The notes column has a 5 mm dot grid for GoodNotes. Pages add no other images, gradients, shadows, or clutter. A script shrinks a crowded page to fit and marks any page that still does not fit.
- **A cover that explains itself.** The cover carries a how-to note, a key to every mark the pages use, and two QR codes: one opens the interactive handout on the block's GitHub Pages site, the other the block's Google Drive folder.
- **Block batch and publishing.** Processes whole-block folders of 10 to 20 lectures into separate PDFs. Once you say yes, Stage 5 saves each PDF in the block's folder with the original handouts beside them, and publishes one public, searchable GitHub block repository whose Pages site serves the interactive handouts, with guided setup when either connection is missing.
- **Interactive pages for review.** Each published handout keeps its A4 pages. Tape targets, flowchart boxes and answers start hidden, and a tap reveals one. Reveal next steps through them in order, progress is saved in the browser, and Reset progress starts over. The layer is two files in [`study/`](study/).
