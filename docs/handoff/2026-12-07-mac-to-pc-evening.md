# Handoff: Mac to PC, 7 Dec 2026 (evening)

The next session runs on the Windows PC. It takes over CI as a self-hosted runner, then finishes judge mode for the pitch (15 to 18 Dec) and the small bugs left. Read [../../AGENTS.md](../../AGENTS.md), [../PLAN.md](../PLAN.md), the [ADRs](../adr) and [../../GLOSSARY.md](../../GLOSSARY.md) first; this note does not repeat them.

## Where things stand

- **Live site:** https://knowsis.vercel.app, the Vercel project `knowsis` (owner account `punnawit9285`). Every merge to `main` deploys to production in under 30 seconds; branch pushes do not deploy (`vercel.json`). `kaopunnawit.github.io/knowsis` only redirects there.
- **Merged on 7 Dec:** #158, #160, #163, #164, #166, #169, #170, #173, #174, #176 to #180, #182 to #184, #186, #188, #190, #192 to #195, #200. Issues #47, #51, #60, #172 and #175 are closed.
- **Repository:** still public. The owner will make it private once CI runs on the PC (see below). The licence is now all rights reserved until after the competition (#195).
- **Skill Pack:** its own repository, `KAOPUNnawit/knowsis-skills` (private until the owner makes it public), a Claude Code plugin marketplace. Merge #196 only after that repository is public.

## Open pull requests

| PR | What | State on 7 Dec |
| --- | --- | --- |
| #197, #198 | Judge mode: session, Claude and Gemini proxies, then the Studio side (stacked; merge #197 first) | CI green; independent review running |
| #199 | Sample lecture decks with a one-click start | CI green; needs review, including every fact in `scripts/samples/FACTS.md` |
| #196 | Studio "Get the Skill Pack" points at knowsis-skills | Merge after knowsis-skills is public |
| #187 | Plan and ADR 0006 (Vercel, Docchula sign-in, going private) | Owner's decisions D1 to D6 mostly answered: D3 billed Gemini key (yes), D5 no limit for now |

## First hour on the PC

1. **Self-hosted runner.** Follow [../ci.md](../ci.md): WSL 2 Ubuntu 24.04, Node 24, Python 3.12, uv, `npx playwright@latest install-deps chromium webkit`, register the runner with the label `knowsis-pc`, install it as a service, then `gh variable set CI_RUNNER --body knowsis-pc`. Open any small PR and confirm both CI jobs run on the PC and pass.
2. **Go private.** When step 1 passes, tell the owner it is safe: Settings, General, Danger Zone, Change visibility. Before that, the owner makes knowsis-skills public and #196 merges. The Lecture Kit link (`BuildIntoPlayer.vue:6`) stays broken for others until #62 publishes it to npm.
3. **Judge mode live.** After #197 and #198 pass review and merge, the owner adds `ANTHROPIC_API_KEY` and `GEMINI_API_KEY` for Production (`npx vercel@latest env add <NAME> production`, pasting the value when asked; never paste keys into a chat). `JUDGE_CODE` and `SESSION_SECRET` are already set for Production. Redeploy (`npx vercel@latest deploy --prod` or merge anything), open `https://knowsis.vercel.app/?judge=<code>`, and run one sample handout end to end. That is the first live run against cloud models: read every Flag and the printed page before the pitch.
4. **Pitch rehearsal (#13).** Build the backup recording from that run.

## Work queue after that

- #189 multi-letter official key; #191 answer reader edge cases; #185 three "has text" rules and the long-footer case; #181 fallback writer checked by its own family (needs triage).
- #187 plan PR 2 onward: Docchula sign-in, large PDFs through Vercel Blob and the Files API (judge mode stops at 4.4 MB request bodies, so lectures over about 3.3 MB need it).
- `pc-only`: #9 speech-to-text on the RX 9070 XT, #11 Fully local Preset with real Ollama models. #12 evals need the owner's keys.

## Gotchas

- `.audit/` is git-ignored and stays on the Mac: the PC has no `land.sh`. Merge with `gh pr merge <n> --merge --match-head-commit <sha>` after the PR's checks pass, and read `git log --format=%B origin/main..HEAD` for attribution lines before every push.
- The Vercel CLI is signed in on the Mac only. The PC does not need it unless it deploys by hand or edits env vars (`npx vercel@latest login`).
- `vercel link` adds `.vercel` and `.env*` to `.gitignore`. Do not commit that edit: `.env*` would also hide `.env.example`.
- Claude Max cannot be the shared quota; the server uses a Claude Console API key (Anthropic's terms). Gemini must be a billed key: the free tier lets Google train on uploaded slides.
- Disk on the Mac ran low (under 2 GB at times) during parallel Playwright runs; the PC has room, but keep `--workers=1` when reviewers share it.
