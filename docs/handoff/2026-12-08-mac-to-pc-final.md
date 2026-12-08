# Handoff: Mac to PC, 8 Dec 2026 (final)

The Mac session ends here. Claude Fable continues on the Windows PC with the RX 9070 XT. A second PC with an RTX 3070 Ti joins later for testing. Read [../../AGENTS.md](../../AGENTS.md), [../PLAN.md](../PLAN.md), the [ADRs](../adr), [../../GLOSSARY.md](../../GLOSSARY.md), and then the plan [../plans/2026-12-08-knowsis-v2.md](../plans/2026-12-08-knowsis-v2.md). This note replaces the draft in #201.

## Where things stand

- **Live:** https://knowsis.vercel.app, the Vercel project `knowsis` on the owner's account `punnawit9285`. Every merge to `main` deploys to production in under 30 seconds. Branch pushes do not deploy (`vercel.json`). GitHub Pages is turned off.
- **Repository:** private since 7 Dec, so GitHub-hosted CI minutes now cost money (about 2,000 free a month; one full CI run is about 21 minutes). Move CI to the PC first (below).
- **Licence:** all rights reserved until after the competition (#195).
- **Merged on 7 Dec:** the fixes from the audit and the live run, among them:
  - #174: printed exam answers;
  - #169: the publish gate;
  - #160 and #176: local models and rate limits;
  - #183: the tutor check, closing #47;
  - #182: Skill Pack skills, closing #60;
  - #186: footer-only slides;
  - #188, #193, #194, #195: Vercel, CI and licence;
  - #200: the new logo.

  Run `git log --oneline origin/main` for the full list.
- **Judge mode:** #197 (server) and #198 (Studio) were merging at hand-off. Review found two holes in #197; be6022e closed them, and the reviewer's own probes then got 400 where they had got 200. `JUDGE_CODE` and `SESSION_SECRET` are set for Production. The owner holds the code and adds `ANTHROPIC_API_KEY` (a Claude Console key; a Claude Max plan cannot be shared) and `GEMINI_API_KEY` (a billed key; the free tier lets Google train on slides) with `npx vercel@latest env add <NAME> production`.
- **Sample decks:** #199 (Biology, Medicine, Physics) passed a fact review and was merging at hand-off.
- **Skill Pack:** `KAOPUNnawit/knowsis-skills`, private until the owner makes it public. Merge #196 only after that.

Check that #197, #198 and #199 show as merged. If one is still open, read its checks and land it with `scripts/land.sh <pr>:<head sha>`.

## First hour on the RX 9070 XT PC

1. **CI runner.** Follow [../ci.md](../ci.md):
   1. Set up WSL 2 Ubuntu 24.04 with Node 24, Python 3.12, uv, and `npx playwright@latest install-deps chromium webkit`.
   2. Register the runner with the label `knowsis-pc` and install it as a service.
   3. Run `gh variable set CI_RUNNER --body knowsis-pc`.
   4. Open a tiny PR and confirm both jobs run on the PC and pass.
2. **Judge mode live, P0.1 in the plan.** Once the owner has added both keys, redeploy and open `https://knowsis.vercel.app/?judge=<code>`. Run all three samples through Handout and the deck builder, at desktop and at 390 px. This is the first run against real cloud models. Read every Flag and every printed page, and file what breaks.
3. **Companion on this GPU** (#9): `uv sync --extra asr --extra dev`, then `uv run python scripts/setup_whisper_cpp.py --variant vulkan --model large-v3`, then `uv run knowsis-companion doctor`. Time a 10-minute Thai clip.

## Later, on the RTX 3070 Ti PC

- CUDA path: faster-whisper with large-v3-turbo fits its 8 GB. Compare its time and transcript with the Vulkan run on the RX 9070 XT.
- A second CI runner with the same `knowsis-pc` label, so CI keeps going when one PC is off.
- Test the desktop app installers (plan P2) on both GPUs.

## How to work here

- AGENTS.md's rules hold:
  - one issue per PR, aiming at 200 changed lines;
  - build less, and name the rung in Tradeoffs;
  - no AI attribution;
  - stage files by path;
  - never invent a medical fact, exam item, answer key or citation.
- Every PR gets an independent review that tries to break it by running code. Merge only on its PASS and green CI. A security-sensitive change (anything in `api/`) gets a reviewer who did not write it.
- `scripts/land.sh <pr>:<sha> …` lands reviewed PRs bottom-up: it checks the head, waits for green checks, retargets to `main`, merges, and confirms. `scripts/pw.sh <worktree> <port> …` runs Playwright on a free port, so parallel runs never share 5173.
- The Mac's `.audit/` trail does not travel. Start a new one on the PC.

## Open issues and PRs

- **Plan:** [../plans/2026-12-08-knowsis-v2.md](../plans/2026-12-08-knowsis-v2.md). P0 is for the pitch; P1 to P3 come after.
- **Bugs:** #181 (fallback writer checked by its own family, needs triage), #185 (three "has text" rules and the long-footer case), #189 (multi-letter official key), #191 (answer reader edge cases).
- **Owner and human:** #13 rehearsal and backup recording, #62 Lecture Kit on npm, #61 ChatGPT sign-in (verify the official route first), #89 Drive library (now plan P0.5 and P1.7), #90 Docchula login (plan #187), #150 Vercel (done; close it once judge mode is live).
- **PRs:** #187 (the Vercel and Docchula plan with ADR 0006: update its decisions with the owner's answers, then merge it as the record), and #196 (after knowsis-skills is public).
- `pc-only`: #9, #11. Evals: #12, which needs the owner's keys.

## Gotchas

- `vercel link` adds `.vercel` and `.env*` to `.gitignore`. Never commit that edit: `.env*` would also hide `.env.example`.
- The Vercel CLI is signed in on the Mac only. On the PC, run `npx vercel@latest login` before deploying by hand or editing env vars.
- Judge mode refuses request bodies over 4.4 MB. Real lectures over about 3.3 MB need plan #187, PR 5.
- The dev server and Playwright serve the Studio under `/knowsis/`. Vercel serves it at `/` (`VERCEL=1` sets Vite's base).
- Anthropic, Google and OpenAI subscription logins never go inside Knowsis (ADR 0002). The server uses API keys only.

## Prompt for Claude Fable

Paste this as the first message on the PC, in the repository root:

> Read docs/handoff/2026-12-08-mac-to-pc-final.md, then AGENTS.md, docs/PLAN.md, the ADRs, GLOSSARY.md and docs/plans/2026-12-08-knowsis-v2.md. Goal: make Knowsis the studio a non-technical student uses to make the academic resources I made by hand (the links in the plan), and make the pitch judges say "wow" on 15 to 18 Dec. Best UI and UX possible; do not cut corners. Start with the handoff's "First hour" (CI runner, judge mode live, Companion on this GPU), then the plan's P0 in order, then P1. Each PR: a test that fails first, an independent review that tries to break it, green CI on the PC runner, then land it with scripts/land.sh. Ask me only for what the plan lists as my decisions. You have push, merge and issue permission.
