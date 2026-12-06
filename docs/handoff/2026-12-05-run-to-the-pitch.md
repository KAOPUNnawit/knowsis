# Handoff: the run to the pitch, 5 Dec 2026

Any session that picks Knowsis up (Mac, PC, another Claude account or Claude Fable) starts here. The plan for the run is [../plans/2026-12-05-pitch-run.md](../plans/2026-12-05-pitch-run.md). Read [../PLAN.md](../PLAN.md), the [ADRs](../adr) and [../../GLOSSARY.md](../../GLOSSARY.md) first.

## Where things stand

- Phase 1 is on `main`: AI connections, Handout Pro Max (plan, past papers, cited pages, build, blind cross-family fact-check, Review and the publish gate), Lecture from a YouTube link, the Companion's local API, and the evals harness. The Grey's Anatomy rows are rewritten in our own words.
- Phase 2 so far (spec #36, tickets #37 to #62, milestone "Pillar parity (31 Jan)"): publishing a handout to GitHub Pages with cover QR codes (#37), the Anki deck (#38), the question-bank sheet (#39), the deck Engine (#40), the deck section plan and concept cards with the Peer Tutoring Studio screen (#41), and the deck's past-paper Pipeline (#42, its Studio upload still to do).
- Every PR merges to `main` only with green CI, through a merge commit. The site deploys from `main` to https://kaopunnawit.github.io/knowsis/.

## Who takes what

- **Mac (any Claude session):** the plan's order, ticket by ticket. Each ticket is a worktree at `.worktrees/<issue>`, a PR of at most 400 changed lines, Playwright at desktop and phone width, and one independent reviewer before it merges.
- **PC (RX 9070 XT):** #9 local speech-to-text, #11 the Fully local Preset, training and the speech benchmark. The first hour is in [2026-12-04-mac-to-pc.md](2026-12-04-mac-to-pc.md).
- **Owner:** #12's live eval runs (needs keys in `.env`) and the 20 seeded errors, #13 the pitch rehearsal, #61 the OpenAI app registration, #62 npm publishing, and any pull request to docchula's repositories.
- **Claude Fable:** items the plan marks FABLE, starting with tracing an atlas photo's leader lines for the spot trainer.

## Gotchas found this run

- A PDF printed on the Ubuntu CI runner reads Thai tone marks back as private-use glyphs (U+F70A to U+F70E) and can drop vowel marks; compare Thai letters with the marks removed (`apps/web/e2e/handout-pages.spec.ts`).
- The deck Engine is ns-peer-tutoring's, copied unchanged into `prompts/peer-tutoring/engine`. The renderer patches only course names, links and storage keys, and fails loudly when a patch no longer matches; a test pins each copied file's SHA-256.
- In the source deck, the B key opens Browse, so B cannot pick option B (2 or a click does).
- The plan doc and design canvas live in the owner's first Claude account. Another account cannot open them, so the repo copies are the reference.
