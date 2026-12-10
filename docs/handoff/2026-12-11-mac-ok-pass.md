# Handoff: the `mac-ok` pass on the RTX 3070 Ti PC, 11 Dec 2026

This session took every open `mac-ok` issue as far as it could go without the owner. This note follows [2026-12-10-to-3070ti.md](2026-12-10-to-3070ti.md); where they differ, this one is newer. That note's lists of plan work ("Next, in order") and of the owner's earlier decisions still stand, apart from what is below.

The pitch is on 15 to 18 Dec 2026.

## What changed in how work runs

- **The repository is public** (the owner, 10 Dec). The Skill Pack and Lecture Kit links open signed out, so #207 is closed.
- **CI runs on GitHub's machines.** The `CI_RUNNER` variable is deleted, so the workflow falls back to `ubuntu-latest`. A run takes 15 to 20 minutes. The last note's section on a self-hosted runner in WSL is not needed; [../ci.md](../ci.md) "Where it runs" still says how to go back.
- **The screen suite is not run on this PC.** The owner declined a local Playwright run and said to use CI. For a test that must fail first, push the test-only commit alone, read the red run, then push the fix. Unit tests, builds and the Companion's pytest run locally as before.
- **"Knowsis Local" is now "the Knowsis App"** (#368): written Knowsis™ App where the name stands as a name (`APP` in `apps/web/src/brand.ts`), "the Knowsis App" in sentences. The glossary lists the old name under _Avoid_.
- **`main`'s own CI run has not finished for any merge since 10 Dec, 09:02 UTC.** Run 48510383780 from that push still waits for the old runner `knowsis-pc-9070xt`, and it holds `main`'s place in the workflow's `concurrency` group (`cancel-in-progress` is off for `main`). Every later push to `main` waits behind it and is cancelled by the next push. Cancel it with `gh run cancel 48510383780`; this session did not, because it did not start that run. Each PR's own run, on the PR merged with `main`, was green before its merge, and that is the run `scripts/land.sh` reads.

## What landed

| Issue | PRs | State |
| --- | --- | --- |
| #362 an imported Job without its Stage output broke Review | #365 | Closed. On production. |
| #328 the deck Engine lacked sub-points | #367 | Closed. On production. Follow-up #371. |
| #366 the rename to the Knowsis App | #368 | Closed. On production. |
| #361 the history waited for every Pipeline, the gateway and pdf.js | #370, #374, #375, #373 | Code on production. **Reopened** for its second box (below). |
| #61 Sign in with ChatGPT | #372, #376, #377 | On `main`. **Open**: never run with a real account (below). Follow-up #378. |
| #207 links to the private repository | none | Closed: the repository is public. |

Each PR had a test that failed first, an independent review that ran code, and green CI. Production was checked by reading the served script chunks, not by a browser at 1280 and 390 px: the history's chunk imports 140,841 bytes of other chunks, against 2,058,685 before #370.

## Waiting on the owner

1. **#61, the first real sign-in.** The steps and what to look at if it fails are in the last comment on #61. Three things to decide there: whether Knowsis is eligible (`LICENSE` says "not open source for now", and OpenAI offers the flow to open-source or local apps); whether the row may show on knowsis.vercel.app when a Companion answers (ADR 0002 says "the Knowsis App only"); and how a person switches ChatGPT accounts.
2. **#361, the timed measurement.** Its second box asks for #357's measurement (Chromium as a Pixel 7, Slow 4G, a 4x slower CPU), before and after. Only built sizes were taken. It needs a machine where Chromium may be run; the column to watch is the sidebar history, 5.1 s in #357.
3. **#331, the cover note.** A draft is in the issue's last comment, with each changed claim and what it rests on. Accept it, edit it or replace it; the PR after that is the constant `COVER_ABOUT_TH` in `packages/engines/src/handout/render.ts` and its test.
4. **#330, boxes 1 and 4.** Which other writers and fields the one-fact check covers, and what to do with a formula such as "CO = HR · SV".
5. **#62, npm.** Publishing the Lecture Kit needs the owner's npm account.
6. **#12, evals.** The harness exists (`evals/README.md`). It needs API keys on this PC (there is no `.env`), paid live runs, and a person to write the 20 seeded errors.
7. **#196** must stay unmerged while `KAOPUNnawit/knowsis-skills` is private: the button works as it is on `main`.

## Filed here, not started

All three are `mac-ok` and `needs-triage`.

- **#369**: an imported Job that names a topic or a file it does not hold breaks the handout screens. #365 checks that a done Stage wrote its output, not that the outputs agree with each other.
- **#371**: deck sub-points. A cloze or bold across the break is mis-nested, a table row that ends in a newline gains a column, and the PDF's 80% list and tutor notes have no sub-point test. The first two are the same upstream.
- **#378**: the ChatGPT plan. A length-cut answer is asked for twice, a plan whose ids the catalog does not know fills no Role in silence, and two smaller things.

## Things a later change should know

- **What the history may import** is held by two checks: `scripts/check-entry.sh` (160,000 bytes for what the `RecentJobs` and `numbers` chunks import plainly) and `packages/pipelines/src/jobs.test.ts` (the import graph of `@knowsis/pipelines/jobs` reaches no `*/job.ts`, no Engine but the map's kinds, no gateway). Code that lists Jobs imports `@knowsis/pipelines/jobs`; code that only names the gateway's types or its error imports `@knowsis/ai/contract`; `pdf.ts` loads pdf.js on first use. About 33 kB still rides in the `jobs` chunk through `LectureAnalysis` and `CheckedVerdict`, and 50 kB of fflate.
- **A Job's schema lives in `<pipeline>/schema.ts`**, its runners in `job.ts`, which re-exports the schema. `nextStage` reads `RUN_STAGES`; a new handout runner needs its Stage on that list.
- **The ChatGPT plan is never stored in the browser.** The Studio reads it from the Companion after `detectCompanion`, through a dynamic import, and clears it when the plan is not usable. The plan's requests are not retried by the library and carry no token: the Companion adds it.
- **The Companion's plan routes are async**; the sign-in module is sync and runs on its own four threads. Its tests fake OpenAI with `httpx.MockTransport`. Nothing in the suite may reach `auth.openai.com` or `api.openai.com`, and a probe that serves the Companion must point its client at a fake.
- **`scripts/land.sh` in a stack:** open each PR against `main` with its branch built on the one below, land bottom-up, then merge `main` into the top branch so its diff shows only its own part.
- **AGENTS.md's split at 400 changed lines counts moved lines too.** #373 as first opened was 740, mostly moves, and was split into three.

## Prompt for the next session

> Read docs/handoff/2026-12-11-mac-ok-pass.md first, then AGENTS.md. Ask the owner for the decisions under "Waiting on the owner" that are still open, starting with the first real ChatGPT sign-in (#61). Then take the plan work in the 10 Dec note's "Next, in order", and triage #369, #371 and #378.
