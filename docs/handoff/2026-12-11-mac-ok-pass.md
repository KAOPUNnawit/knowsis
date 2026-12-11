# Handoff: the `mac-ok` pass, 11 Dec 2026

This session took every open `mac-ok` issue as far as it could go, then every `needs-triage` issue, which the owner asked to have decided with the recommended choice. This note follows [2026-12-10-to-3070ti.md](2026-12-10-to-3070ti.md); where they differ, this one is newer. That note's lists of plan work ("Next, in order") and of the owner's earlier decisions still stand, apart from what is below.

The pitch is on 15 to 18 Dec 2026.

## What changed in how work runs

- **The repository is public** (the owner, 10 Dec). The Skill Pack and Lecture Kit links open signed out, so #207 is closed.
- **CI runs on GitHub's machines.** The `CI_RUNNER` variable is deleted, so the workflow falls back to `ubuntu-latest`. A run takes 15 to 20 minutes. The last note's section on a self-hosted runner in WSL is not needed; [../ci.md](../ci.md) "Where it runs" still says how to go back.
- **This session ran on a Lenovo laptop** (Core Ultra 7 165H, Intel Arc graphics, 32 GB), not on the RTX 3070 Ti PC the 10 Dec note expected and not on the RX 9070 XT PC. "This machine" below means the laptop. Plan P2.2, speech-to-text on CUDA, is still to do on the RTX 3070 Ti PC.
- **The screen suite is not run on this machine.** The owner declined a local Playwright run and said to use CI. For a test that must fail first, push the test-only commit alone, read the red run, then push the fix. Unit tests, builds and the Companion's pytest run locally as before.
- **"Knowsis Local" is now "the Knowsis App"** (#368): written Knowsis™ App where the name stands as a name (`APP` in `apps/web/src/brand.ts`), "the Knowsis App" in sentences. The glossary lists the old name under _Avoid_.
- **`main`'s own CI runs again.** A run from 10 Dec, 09:02 UTC, waited for the old runner and held `main`'s place in the workflow's `concurrency` group, so no merge's own run finished for a day. The owner had it cancelled on 11 Dec. Several merges in a row still cancel each other's `main` runs, all but the last; each PR's own run, on the PR merged with `main`, is the one `scripts/land.sh` reads.
- **The repository is MIT again** (#380, the owner, 11 Dec). `LICENSE` holds the MIT text alone so that GitHub names it; `NOTICE.md` lists the parts under other licences (#388). `KAOPUNnawit/knowsis-skills` is public (the owner, 11 Dec), and its own `LICENSE` still says "not open source for now".
- **When the laptop is busy, `scripts/land.sh` can fail on a test's time limit** (the Skill Pack build test at 30 s, a handout Engine test at 5 s). It happened twice while three reviews ran mutants. Run it again when the machine is quiet; nothing was wrong with the merge.

## What landed

| Issue | PRs | State |
| --- | --- | --- |
| #362 an imported Job without its Stage output broke Review | #365 | Closed. On production. |
| #328 the deck Engine lacked sub-points | #367 | Closed. On production. Follow-up #371. |
| #366 the rename to the Knowsis App | #368 | Closed. On production. |
| #361 the history waited for every Pipeline, the gateway and pdf.js | #370, #374, #375, #373 | Code on production. **Reopened** for its second box (below). |
| #61 Sign in with ChatGPT | #372, #376, #377, #381 | On production. **Open**: never run with a real account (below). |
| #207 links to the private repository | none | Closed: the repository is public. |
| #196 Get the Skill Pack points at `knowsis-skills` | #196 | Merged once that repository was public. On production. |
| #331 the handout's cover note claimed too much | #386 | Closed. On production. |
| #371 deck sub-points: mis-nested markup, an extra table column | #384 | Closed. On production. |
| #369 an imported Job with a reference it does not hold | #383 | Closed. On production. |
| #378 the ChatGPT plan's four leftovers | #382, #385 | Closed. On production. |
| #330 fields the one-fact check did not read | #389 | Closed. |
| #246 a flaky Playground screen test | none | Closed: no failure in any run since #299. |

Each PR had a test that failed first, an independent review that ran code, and green CI. Production was checked by reading the served script chunks, not by a browser at 1280 and 390 px: the history's chunk imports 140,841 bytes of other chunks, against 2,058,685 before #370.

## Waiting on the owner

1. **#61, the first real sign-in.** The steps and what to look at if it fails are in #61's comments. The owner decided on 11 Dec that the licence is MIT and that the row may show on knowsis.vercel.app (ADR 0002 is amended, #381). Whether OpenAI counts Knowsis as eligible is OpenAI's call. If the row reads "Connected" with a note that Knowsis does not know the plan's models, post the ids on #61 so the catalog can learn them.
2. **#361, the timed measurement.** Its second box asks for #357's measurement (Chromium as a Pixel 7, Slow 4G, a 4x slower CPU), before and after. Only built sizes were taken. It needs a machine where Chromium may be run; the column to watch is the sidebar history, 5.1 s in #357.
3. **#248, Thai text in a printed handout's PDF.** Triaged `ready-for-human`: ship a Thai font with the handout whose text PDFium reads clean. First a person reproduces it in the Edge or Chrome viewer; the font starts in the owner's `handout-promax-prompt` repository, and its licence must allow shipping it.
4. **#62, npm.** Publishing the Lecture Kit needs the owner's npm account. PR #387, opened from this machine's main checkout by another session on 11 Dec, makes the package publishable; this session did not touch it, nor #390.
5. **#12, evals.** The harness exists (`evals/README.md`). It needs API keys on this machine (there is no `.env`), paid live runs, and a person to write the 20 seeded errors.
6. **The cover note's wording** (#386) is Thai written by this session and checked clause by clause against the code, not the owner's own words. Edit `COVER_ABOUT_TH` in `packages/engines/src/handout/render.ts` and its test. It is 1,266 characters, up from 798: CI holds that a 21-page handout's cover does not overflow, and nothing measures a longer lecture.
7. **The licence of `knowsis-skills`**, if it should be MIT too.

## Decided at triage, 11 Dec

Each decision is in a comment on its issue and can be overruled.

- **#330:** the one-fact check reads every model-written field that states content a student reads and no field that is a name; no new repair round. A spaced dot in notation stays refused, and the rule tells the writer to use × or an unspaced dot.
- **#369:** both shapes: import refuses a Job whose references do not resolve, and Review says so when it cannot draw a handout.
- **#378, the model list:** the Companion keeps OpenAI's list for 10 minutes; the browser still stores nothing about the plan.
- **#371:** the fixes live in Knowsis's copy of the deck Engine, recorded in `prompts/PROVENANCE.md` and the pins.

## Left by the reviews, not filed

Each is written under "After the independent review" in its PR. None blocks anything.

- **#389:** the repair sentence names the form that passes (× or an unspaced dot), which a writer could use between two facts to get past the check. Not measured: no live model was asked. Worth a look in the evals (#12).
- **#384:** `prompts/peer-tutoring/PROMPT.md` (the source prompt, copied unchanged) still tells an agent to split table rows on spaces only and to port the engine from upstream, which would undo the two fixes. The change belongs in the owner's `peer-tutoring-prompt` repository.
- **#383:** a case slide's section number past the plan's sections still imports from a hand-made ZIP, and the case Review then shows no tutor preview.
- **#382:** the "pick a plan model" note also shows in judge mode, where the Role pickers are disabled.
- **#386:** a Specialty profile with no Hooks and no `cover.about` of its own would print the drama clause. None ships today.

## Things a later change should know

- **What the history may import** is held by two checks: `scripts/check-entry.sh` (160,000 bytes for what the `RecentJobs` and `numbers` chunks import plainly) and `packages/pipelines/src/jobs.test.ts` (the import graph of `@knowsis/pipelines/jobs` reaches no `*/job.ts`, no Engine but the map's kinds, no gateway). Code that lists Jobs imports `@knowsis/pipelines/jobs`; code that only names the gateway's types or its error imports `@knowsis/ai/contract`; `pdf.ts` loads pdf.js on first use. About 33 kB still rides in the `jobs` chunk through `LectureAnalysis` and `CheckedVerdict`, and 50 kB of fflate.
- **A Job's schema lives in `<pipeline>/schema.ts`**, its runners in `job.ts`, which re-exports the schema. `nextStage` reads `RUN_STAGES`; a new handout runner needs its Stage on that list.
- **The ChatGPT plan is never stored in the browser.** The Studio reads it from the Companion after `detectCompanion`, through a dynamic import, and clears it when the plan is not usable. The plan's requests are not retried by the library and carry no token: the Companion adds it.
- **The Companion's plan routes are async**; the sign-in module is sync and runs on its own four threads. Its tests fake OpenAI with `httpx.MockTransport`. Nothing in the suite may reach `auth.openai.com` or `api.openai.com`, and a probe that serves the Companion must point its client at a fake.
- **`scripts/land.sh` in a stack:** open each PR against `main` with its branch built on the one below, land bottom-up, then merge `main` into the top branch so its diff shows only its own part.
- **AGENTS.md's split at 400 changed lines counts moved lines too.** #373 as first opened was 740, mostly moves, and was split into three.
- **Give each agent its own scratch folder.** Two builders wrote `pr-body.md` in the shared scratchpad, and one published the other's description on its PR for a few minutes.
- **An import check runs on the page's thread on whatever a ZIP holds.** `unresolved` in `packages/pipelines/src/references.ts` is linear on purpose and has a test that times it; a new reference check there should stay so.
- **A case plan's style problem is kept as an issue on `cover`; its structural problems still stop the Stage** (`planCase`).

## Prompt for the next session

> Read docs/handoff/2026-12-11-mac-ok-pass.md first, then AGENTS.md. Ask the owner for what is under "Waiting on the owner", starting with the first real ChatGPT sign-in (#61). Then take the plan work in the 10 Dec note's "Next, in order".
