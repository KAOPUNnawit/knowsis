# Design system

Knowsis looks like the material it makes: a quiet clinical-paper workspace with cool paper, white sheets and slate ink. The only colour is the course's subject accent, the same nine presets as the handout template. The stylesheet is [apps/web/src/styles/knowsis.css](../apps/web/src/styles/knowsis.css); the screens are drawn on the design canvas (private link, owner only until shared): https://claude.ai/artifact/TQV53YECydMAPnooTmX6Ss. Static copies of the five screens are in [design/screens](design/screens), and they open in any browser.

## Rules

- **Colour:** `--paper`, `--sheet`, `--ink`, `--ink-2`, `--rule` carry the page. `--accent` is neutral slate until a course is in view; then `data-subject` (cvs, gi, resp, ns, renal, endo, msk, repro, immuno) sets it, exactly as on the handouts. Verdict colours (`--ok`, `--warn`, `--bad`) always come with a word, never colour alone. `--live` (#1e5288) marks work in progress.
- **Type:** Bai Jamjuree for headings, IBM Plex Sans with IBM Plex Sans Thai for text, IBM Plex Mono for slide numbers, timestamps, AC tags and table headers. The Studio serves the four families itself (`apps/web/src/styles/fonts.css`), so its own screens ask no other server for a font. A deck or a case presentation shown in a frame is a document that leaves the Studio, and still links Google's. A handout carries IBM Plex Sans Thai inside the page, for its Thai letters only, because the Chrome and Edge PDF viewers read the Thai of a handout printed in Leelawadee UI back garbled (#248); its Latin text keeps the template's faces.
- **Signature:** documents are drawn as small handout pages (`.leaf`): a 4 px accent rule on top, square corners and a dotted notes margin, like the A4 pages they stand for.
- **Restraint:** no gradients, drop shadows, pill badges, emoji or rounded-everything. Borders are 1 px hairlines; one primary (ink) button per view. A set of equal choices is the exception: each of Home's three ways to start, and each row of the Library, has its own. The only motion is the running dot's pulse, which stops under `prefers-reduced-motion`.
- **Real content:** screens show real course names, slide ranges and AC tags, and sample data is labelled "sample data".
- **Access:** real buttons, links and labels, 44 px touch targets, 4.5:1 text contrast, Thai text marked `lang="th"`.

## Screens

| Screen | File | What it shows |
| --- | --- | --- |
| Library | `Main.dc.html` | Courses as handout leaves, the review queue, recent material |
| Handout ProMax | `Handout.dc.html` | The eight stages, the topic plan, cost so far, code checks |
| Review | `Review.dc.html` | One Flag beside its cited slide, the verifier's Verdict and the suggested fix |
| Lecture | `Lecture.dc.html` | Player with flagged moments, Chapters, a Thai–English transcript with a correction, a quiz that jumps to its moment |
| AI connections | `Connections.dc.html` | Presets, Roles, Connections and the Skill Pack note |

Dark theme, the Peer Tutoring Studio deck builder and Playground screens are still to draw.
