# Anatomy spot trainer from a gross-lab checklist: prompt

Paste everything below the line into Claude Code, with the checklist and other files attached or their folder path given. Fill in the **Inputs** block first. Leave a field blank and the agent infers it from the files and states the assumption.

---

## Inputs

- **Course / block**: e.g. `NS I` (Year 1, MDCU)
- **Gross-lab checklist** (required): e.g. `112-69 Gross Checklist NS I.pdf`. Labs, and under each lab the items every student must find on the cadaver.
- **Atlas PDF** (required, local only): e.g. Rohen, *Anatomy: A Photographic Atlas* 8e. Give its path. It is read on this machine and **never committed or uploaded**.
- **Lecture handouts** (optional): the gross-anatomy lecture slides. A slide or two per structure is shown after the answer.
- **Past spot tests** (optional): AC spot-test PDFs with their keys. They feed the *Spot exam* mode, and they back up the structures that have no clean atlas photo.
- **Where it goes**: GitHub owner and repo, e.g. `KAOPUNnawit` / `ns-peer-tutoring`. The trainer is served from `<repo>/spot/`, its source lives in `<repo>/spot/src/`.
- **Sister trainer** (optional): the URL of another course's trainer, e.g. RS I. Both get QR codes on each other's pages.
- **Copyright note**: default `ห้ามส่งต่อนอก MDCU · รูปติดลิขสิทธิ์`.
- **Reference implementation**: https://github.com/KAOPUNnawit/ns-peer-tutoring/tree/main/spot/src. It builds the NS I and RS I trainers. Live: https://kaopunnawit.github.io/ns-peer-tutoring/spot/ and https://kaopunnawit.github.io/rs-peer-tutoring/spot/

## Goal

A static spot trainer on GitHub Pages that teaches **every structure on the checklist** on real cadaver photos, plus a tutor answer sheet per lab. It must teach, not just show labelled pictures: each structure comes with how to find it, why it matters, a Thai line and a connection map.

You are authorized to commit and push to the named repo and to enable Pages. When the build is finished and verified, commit, push and check the live site without waiting to be asked. Still ask before deleting anything, force-pushing, or touching any other repo.

## Step 0: inventory

- Read the checklist. List the labs, their items and the item count. Split compound items (see 1) and count the structures.
- List every other attached file: name, pages, type.
- Show the user the plan in one short message: labs, items, structures, and which structures you expect to have no clean atlas photo. Then continue without waiting, unless something is truly ambiguous.

## 1. Checklist → structures (`targets.py`)

- One entry per structure: `id`, display `name`, legend regexes (atlas legend text, lower case), atlas page ranges to search, accepted typed answers, and the lecture or deck card it belongs to.
- **Split compound items** into separate structures, keeping the checklist item as the group. "Infrahyoid (strap) muscles" becomes four; "CN III, VI, VII, VIII, XII" becomes five. Number them as on the checklist (`5`, `8a`, `8b`).
- Accepted answers include eponyms, synonyms and the usual short forms (`Stensen's duct`, `zygapophysial joint`, `DRG`).
- A structure that appears in two labs is one structure listed under both.

## 2. Photos from the atlas (`atlas.py`, `views.py`, `raster.py`)

- **Index the atlas once** and cache it: every page's photos, its legend (number → name, merged across a two-page spread), the label numbers and their leader lines. Work out the offset between book page and PDF page once.
- **Up to four photos per structure**, from different dissections, so students learn the structure and not one picture.
  - Search by legend regex within the structure's page range.
  - Cadaver photos only: leave out drawings, MRI/CT and angiograms (white-background and colour tests, plus a block list).
  - Prefer legend entries that name only this structure, and plates the lectures use.
- **No printed numbers, no boxes over the specimen.** The app draws its own arrow along the atlas's leader line, ending at its tip.
  - Vector labels: follow each leader line from its number to its tip. Join collinear pieces (the dark-margin part and the white photo part overlap) and follow elbows and forks. Export the raw photo, which is clean.
  - Numbers and lines printed into the photo: find the numbers by OCR (macOS Vision on upscaled edge strips and single blobs), then follow each line from its number (snap start and angle onto the line, re-snap every 60 px, bridge short gaps) **to its real end**. A straight walk stops early in three ways, and each time the arrow then lands on the start of the rest of the printed line instead of on the structure:
    - **A bend.** At the end of each walk, look for a thin straight line leaving at another angle and walk it too (up to three bends). Rohen's leaders are black over light tissue and white over dark tissue, often both along one line, so accept either colour.
    - **A patch where the line cannot be seen**: a black line over a dark cavity (or a white one over a bright patch). If the same straight line comes out the other side, within about 160 px, go on from there.
    - **A printed arrowhead** at the end: walk on to its point while the ink stays narrow.
    - Accept a bend or a bridge only when it is printed ink (near-black or near-white and grey, not a cream nerve, red vessel or brown crevice) and looks the same on both sides of the line (a white rim or a nerve beside the tip does not).
    - **Where the line ends.** It ends where its line evidence ends. Past a gap, go on only into a solid stretch of printed ink (10+ px, strong, black or white). Never into a weak blip, a short run, or a red / cream / brown stretch in line with it: that is a crevice, a vessel or a nerve, and taking it puts the tip a few px past Rohen's line, on the structure next to it.
    - **Hand-checked leads.** Where a last piece is too short, too faint or hugs a tissue edge for the tracer, record its heading for that (page, figure, number) in a small table after looking at the original; the tracer still snaps onto the printed line and walks it. Never place a tip by hand.
  - **Erase every printed line, not just the ones whose number OCR read**: also trace each line that crosses the white number margin, or, where the numbers sit off the image, each thin line crossing the photo edge (white over the black background), and erase it the same way. Where a leader forks (one structure in two places), the arrow takes one branch and the others are erased. After inpainting, erase any thin straight stub of printed ink still touching an erased line, away from the arrow tips. Inpaint a printed arrowhead with a wider brush. Keep each target's bends in its path (entry, each bend, tip).
  - Then crop the number margins. Use this only for structures with fewer than two clean vector views.
  - Never use a number that was not read directly (no filling in a sequence). Drop a tip on the photo border (the line was lost) and a trace shorter than 7 % of the photo.
- **No clean photo**: fall back to a past spot station, then to a lecture slide. List these structures in the README.
- Data: `I[file] = {w, h, page, labels: [[n, name, path]]}` and per structure `views: [{img, n, path}]`.

## 3. The arrow

- A thin yellow arrow with a dark halo, ending at the tip. *Short arrow* by default: a straight pointer onto the tip from the point 17 % (of the photo size) back along the leader, round its bends, so it comes in from the side the leader came from. *Full leader line* (every bend) as a setting.
- A blue arrow shows where a wrong choice really is.
- Under each photo: `Rohen, Photographic Atlas 8e p.N · leader line redrawn, labels removed`, and *view k of n · another photo*.
- The arrow ends where the printed leader really ends: round every bend and at the point of a printed arrowhead (see 2), never at the start of the last piece of line. As a fallback for a line the tracer could not follow, show this note under every arrowed question, in *How it works* and on the tutor sheet: ถ้าลูกศรสีเหลืองชี้ลูกศรสีดำเล็ก หรือขีดสีดำอยู่ ให้ยึดตามสีดำเล็ก (ใช้ลูกศรสีเหลืองใหญ่ชี้เลยมันจะเห็นไม่ชัด). Put it right under the question, where it is visible without scrolling on an iPad.

## 4. After the answer: the explanation

For every structure (`notes.py`, checked against the lectures and the atlas; invent nothing):

- **How to find it** on the cadaver: landmarks and relations, as you would point it out at the bench.
- **Why it matters**: function, a clinical point or the usual exam trap.
- **A Thai line**: short, in the way a Thai tutor would say it, keeping the English terms.
- **A connection map**: a flowchart with this structure's own box lit (`flows.py`). It shows what supplies or drains it, what it branches into, its layer or what lies next to it.
  - Tree syntax, one box per line, two-space indent per level: `[*]Name [| note] [{kind}] [#id]`. `*` marks a key box (bold border), `| note` is a small second line, `#id` shares a box between blocks or targets a link.
  - Each block is a direction: `out` draws arrows parent → child (arteries, nerves, nerve → muscle), `in` draws child → parent (veins, lymph, drainage). Extra links: `conn` for a real two-way connection (anastomosis), `rel` for "lies next to" (dotted, no heads).
  - Box kinds and colours: artery, vein, nerve, ganglion, lymph, dural sinus, airway, opening, space, organ / part, **muscle**, **bone / cartilage / joint**, **membrane / meninges**. A line between two parts (neither vessel nor nerve) is grey.
  - Reuse an existing map where the structure is already a box in it (e.g. the course's Anatomy 101 deck). Write new ones for what those maps do not show: muscle layers with their nerve, joints and ligaments, meninges and dural folds, the coats of the eye, the walls of the nose and larynx, the trachea and pleura. One map covers a whole group (all the deep back muscles, all the muscles of mastication).
  - `MAP` sends each structure to one or two maps and names the boxes to light. The build stops when a structure has no map or a named box is not in its map.
  - Draw each map once at build time as SVG (text measured with the real font), and store it once in the data.
  - In the drill, put the map **under the photo** on wide screens (the answer panel is too narrow for it), with a *Connection map ↓* link in the panel; on a phone it comes after the panel. Keep its text at 80 % or more of full size; a wide map scrolls sideways, centred on the lit box. A second map goes in a tab; *Expand* opens it full screen.
- The lecture slide, the neighbours on the same photo (hover shows their arrow), the other photos, and the past spot stations that asked it.

Write every note **one fact per line**. Never join separate facts with ` · `. Students read the pieces as one fact, and the line is hard to scan.

- Facts that share a subject go as sub-bullets under a short head: under *How to find it*, one landmark or relation per sub-bullet.
- Unrelated facts go on separate lines.
- Never put a fact under a head that doesn't cover it.
- A map box's `| note` is one small line with no room for a list. Use `, ` between names of the same kind and `; ` between attributes.
- Only labels that are not facts keep the dot: the copyright note, the credit and view lines under each photo, and the drill button's counts.

## 5. The app: modes

The home page mirrors the lab checklist. Give each lab a big **Drill Lab N** button: that is what most students use.

- **Checklist (home)**:
  - Stats: items ticked, structures named correctly / total, structures to go.
  - A lab picker with *named / total* per lab, and *Drill every lab*.
  - Each lab card: the big drill button ("items · all N structures · n named so far"), then the items with a tick box and one dot per structure.
  - **Ticks**: tick an item as soon as each of its structures has been named correctly once (choice, typed answer, *Got it*, quiz or find-it), with a short toast. Students can untick or tick by hand.
  - A *Choices / Typing* switch, a *How it works* list, the QR codes, and *Reset progress*.
- **Drill**: keep it simple, **not Anki**. No grading buttons, no intervals, no due dates, no cap on new cards.
  - A round is **every structure** of the chosen lab (or item, or list of ids), once each, in random order.
  - Four choices by default, or typing. A typed answer is checked automatically: normalise case, accents, punctuation, parentheses and words like muscle / nerve / artery / left, accept any listed answer within an edit distance of length / 7, and offer *I was right*. With nothing typed, the student marks *Got it* or *Missed it*.
  - A correct answer counts and the card leaves the round. A miss does **not** count: the card comes back three cards later. The counter shows *named / total*, and the round ends only when every structure has been named.
  - The end screen shows how many were right the first time, lists the structures missed at least once, and offers *Drill the N you missed* (`#/drill?ids=…`) and *Drill all again*.
  - Hints: the checklist item, then the initials. Keys: A–D or 1–4 choose, Space = I don't know, Enter = next, Y / N = got it / missed it, H = hint, V = another photo.
- **Quiz**: four choices, 10 / 20 / 30 questions from chosen labs. A miss shows where the chosen structure really is. The end screen drills the misses.
- **Find it**: four lettered arrows on one photo; pick the one on the named structure.
- **Spot exam**: past stations against the clock, auto-marked with a manual override, then a review.
- **Atlas**: every label on a photo; hover a name to show its arrow; a hide-names self-test.
- **Choices**: distractors are other checklist structures on the same photo first, then other labels on that photo, then other structures of the same labs. The four choices never include the same structure twice under different names ("Parotid (Stensen's) duct" and "Parotid duct", "Facial a." and "Facial artery"): compare names with parentheses removed and abbreviations (m., n., a., v., lig.) expanded.
- Progress lives in `localStorage` under one key per course. No server, no accounts.

## 6. Tutor answer sheet (`spot/tutor.html#lab=N`)

- Every item and structure of one lab on one page: the photo with its arrow, the checklist number (`8a`) and the answer.
- *Fit on one screen* by default: choose the column count that gives the biggest tiles with no scrolling. *Print* gives one A4 landscape page per lab.
- Toggles: *notes* (how to find it, why it matters, Thai, the first connection map with its box lit), *full leader line*, another photo per tile (↻). Click a photo or map to zoom. Left / right arrow keys change lab.
- Link one sheet per course in the README.

## 7. Copyright, notices and QR codes

- A notice bar on every page: `COPYRIGHT ห้ามส่งต่อนอก MDCU · รูปติดลิขสิทธิ์` (or the note from Inputs). On the tutor sheet, the arrow note goes in a second bar.
- Footer credit: the atlas (authors, title, edition, publisher), the lecture slides, the past-paper teams, "Educational, non-profit use inside <school> only", and a link to `legal.md`. Keep a `legal.md` in the repo. Never commit the atlas PDF.
- **QR codes** for a shared screen: this trainer and the sister trainer, small on the home page and full screen from a **QR** button in the top bar (trainer and tutor sheet). Make each with macOS Core Image (`CIQRCodeGenerator` in a small swift tool), save it as SVG, and decode it back with `CIDetector` to prove it scans. No packages needed.

## Engine

- `spot/src/build.py` (Python 3.12 with pymupdf, pillow, opencv-python-headless, numpy; macOS `swiftc` for the OCR and QR tools) writes the site into `spot/`: `index.html`, `tutor.html`, `app.js`, `tutor.js`, `app.css`, `data.js`, `img/a/` (exported photos), `fonts/`.
- `data.js`: `window.SPOT = {course, title, labs: [{lab, title, items: [{name, ts: [id]}]}], T: {id: {name, acc, find, why, th, views, lec, card, past, fl}}, I, P, F}`. `F` holds each connection map once: `{title, svg, legend, links}`; `fl` lists the structure's maps and lit boxes.
- `app.js` / `tutor.js`: vanilla JS, no dependencies, hash routing (`#/drill?labs=2`, `#/drill?item=2.3`, `#/drill?ids=a,b`), one IIFE.
- Fonts as local woff2 with Thai unicode ranges: Bai Jamjuree (display), IBM Plex Sans + IBM Plex Sans Thai (body), IBM Plex Mono. Light and dark themes.
- Version the asset links (`app.js?v=<hash>`) so Pages caching never serves an old script with new data.
- Env: `ATLAS` (the PDF), `W` (work folder: atlas index, raster cache, `ttf/` fonts for measuring map text), `COURSE`, `OUT`.
- **Keep the tracer fast without changing a single result.** Sample the pixels of a direction search for every angle and distance at once with NumPy, and batch the rays of each search (snapping onto a line, looking for a bend), instead of one Python call per pixel: about 10x faster. Keep the arithmetic identical: under NumPy 2 a float32 pixel times a plain Python float stays float32 while a NumPy float64 makes it float64, so the batched sampler follows whichever the one-at-a-time code would have used, and anything unexpected falls back to it. Leave the per-ray smoothing and percentiles as they are (re-deriving them changes the last bits of the rounding and can flip a borderline decision). Correctness comes first: before switching, prove old and new give identical results, function by function on real figures (values and dtypes) and end to end on every figure (the same paths and the same cleaned photos). Vision OCR can read a number differently from one run to the next, so give both versions the same OCR result when you compare.

## Verification

Do all of this before reporting.

- **Contact sheets** of every chosen view with its arrow. Look at all of them: the tip must sit on the named structure. Fix or drop the views where it does not.
- **Audit every arrow against the atlas as printed, not against your own output.** Map each tip back to the page (vector labels) or the original image (printed labels, lines still in it).
  - Vector labels: render the page and check that the printed line runs right up to the tip, nothing printed runs on past it, and the line starts at its own number (not a neighbour's).
  - Printed labels: look at every arrow on the original image: the tip on the very end of Rohen's line, and the printed number where the line starts (an OCR misread puts the arrow on the next label's structure).
  - Re-audit every arrow that moves after any tracer change, and every view that is newly chosen.
- **No printed line runs on past an arrow tip**: on every exported photo with printed labels, scan around each tip for a thin straight line of printed ink leaving it (not back along the arrow). Every hit is a bend or a hidden stretch the tracer missed; look at each one and fix the tracer, not the single view. Compare the tips before and after any tracer change on a contact sheet.
- **No printed lines left on the photos**: look at every exported photo with printed labels at full size. A leftover line next to the arrow makes students ask which line is the answer.
- **Every structure** has a photo (or a fallback), notes and a connection map whose lit box exists.
- **One fact per line**: no note, Thai line or map `| note` joins separate facts with ` · `, and sub-points show as a nested list under their head in the drill and on the tutor sheet.
- **No duplicate choice sets**: generate the four choices for every view and check that no two name the same structure.
- **Headless Chrome**, with no JS errors, at desktop, iPad (1210 × 834) and phone (390 px) width, light and dark:
  - home, a full *Drill Lab N* round with one deliberate miss (the miss comes back, the round ends at N / N and lists it), typing mode with *I was right* and *Got it*, quiz, find it, spot exam, atlas;
  - the arrow note is visible without scrolling on the iPad;
  - the connection map: lit box, tab switch, *Expand*;
  - the tutor sheet fits one screen and prints one page per lab.
- After pushing: wait for the Pages build and check that the live `app.js` and `data.js` are the new ones.

### Pitfalls already hit

- Several structures share one photo: choose the right option by matching the arrow tip to the view's path, not by the photo.
- A tip a few px past the end of its printed line lands on the structure next to it. It is the most common error and is only found by checking against the atlas: a line walker that bridges gaps took a crevice or a vessel in line with the leader as more line.
- A printed leader that bends, crosses a dark cavity or ends in a small black arrow: a straight-line tracer stops there, and the arrow points at the origin of the rest of the black (or white) line, not at the structure. Follow it to its real end (2), and check with the tip scan in Verification.
- Lines whose number OCR missed (often a whole column of numbers set as page text beside the photo) are never traced and stay on the photo. Erase lines from the margin and the photo edge whatever their number.
- Rohen's leaders change colour along their length (white over dark tissue, black over light); a tracer or ink test that only knows black misses half the bends.
- OCR fills in number sequences; never trust a number it did not read.
- Leader tips on the photo border are lost lines.
- A map in the narrow answer panel is unreadable; it belongs under the photo.
- An inline `max-width` on an SVG is lost if you reset `style.maxWidth = ''`; keep the original.
- Headless screenshots won't go narrower than about 500 px; for a true 390 px check, set a 390 px viewport on a new page.
- Chrome may not be in `/Applications`; pass its path. Port 8765 is Anki's.
- Don't install packages without asking.

## Deploy

- Commit `spot/` and `spot/src/` (never the atlas PDF or the work folder) and push. Pages must serve the repo from `main` / root.
- **README**: an "Open it" table with the trainer and the tutor sheet links, then what the trainer covers (labs, items, structures, photos, the structures without a clean photo), the modes in a few lines, and the build command.
- Wait for the Pages build (`gh api repos/<owner>/<repo>/pages/builds/latest`) and check the live pages return HTTP 200 and carry the new version.

## Working style

- Brief progress lines while you work. Don't paste large content into chat.
- When the user asks for a change, change that and keep everything else as it is. Keep it simple.
- Run `git fetch` and check `git status` before each push if other agents also commit to the repo.

## Final report

- Live links: trainer, tutor sheet.
- Counts: labs, items, structures, photos, views, structures without a clean photo (and their fallback), connection maps (reused / new).
- What was verified and how. What was not verified.
