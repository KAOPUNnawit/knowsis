# Peer-tutoring deck builder prompt

A reusable prompt for Claude Code. It turns a set of course materials into a question-first peer-tutoring package and deploys it on GitHub Pages:

- **Student deck**: concept cards built from whole course handout slides (never cropped, so nothing on the slide is lost; click to zoom), with click-to-reveal cloze blanks, followed by deduplicated, year-grouped past-paper (AC) exam-pool and lab-quiz questions. Clicking an option shows the answer at once, and every concept has a Thai explanation.
- **Tutor deck**: the same cards fully revealed, with an English recording script, tutor notes in Thai, and *Follow student* sync.
- **AC-based learning PDF** (`<course-topic>-ac-based-learning.pdf`): each concept on one page with its blanks left empty and all lecture screenshots shown open as whole slides at full resolution, so students can zoom in on them in GoodNotes (including answer-revealing slides so students can read the slide to fill the blanks), then its quiz, with all answers and Thai explanations at the back.
- **Tutor PDF** (`<course-topic>-tutor.pdf`): the matching printable tutor guide with all blanks and quiz answers revealed inline, Thai key points, SAY lines, tutor notes beyond the slide, section 80% summaries, and the recording plan.
- **Anatomy courses only**: an *Anatomy 101* deck (cadaver to lecture) and a *spot trainer*: every gross-lab checklist structure on cadaver photos as image-occlusion drills (every structure of a lab per round, misses come back until all are named) with a connection map for each explanation, quizzes and timed past spot stations. Reference: [ns-peer-tutoring/spot](https://kaopunnawit.github.io/ns-peer-tutoring/spot/). The spot trainer alone, as its own prompt: [anatomy-spot-trainer-prompt](https://github.com/KAOPUNnawit/anatomy-spot-trainer-prompt).

The prompt is in [PROMPT.md](PROMPT.md).

## How to use

1. Put the lecture handouts, lab manuals, past papers (AC) and any answer keys in one folder, or attach them in Claude Code.
2. Copy everything below the line in [PROMPT.md](PROMPT.md) and fill in the **Inputs** block: course, scope, branding line, GitHub owner and repo name.
3. Paste it into Claude Code with the files attached.

The prompt points at the first build as its reference implementation, so the agent reuses that engine instead of starting from scratch:
[KAOPUNnawit/cvs-peer-tutoring](https://github.com/KAOPUNnawit/cvs-peer-tutoring) · live at https://kaopunnawit.github.io/cvs-peer-tutoring/
