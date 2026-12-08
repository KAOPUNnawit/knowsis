# Knowsis on Vercel, with Docchula sign-in (plan, 7 Dec 2026)

Status: partly done (8 Dec). PR 1 shipped, and so did the cutover (PR 8): production is on Vercel, and GitHub Pages is off. A code-gated version of PRs 3 and 6 shipped as judge mode for the pitch. The repository went private on 7 Dec. Two steps of "Making the repository private" were skipped: step 2, the Studio's links to the repository (now #207), and step 4, a notice at the old address. Docchula sign-in (PR 2), large PDFs (PR 5), the per-member cap (PR 7) and the Docchula Preset (PR 4) wait until after 18 Dec. ADR 0006 (beside this plan) is accepted in part.

## What happened (7 to 8 Dec)

The owner's answers, in their chat message of 7 Dec (quoted in #187):
- **D1:** a Claude Console API key, with no spend limit for now.
- **D2:** Hobby.
- **D3 = b:** a billed Gemini key from the Google AI Pro plan's Cloud credit.
- **D6:** `knowsis.vercel.app`, moved before the pitch, with the repository private.

What shipped:
- **#188:** the Studio on Vercel, built by Vercel on every merge to `main`, with previews off for other branches.
- **#195:** README and licence. All rights are reserved until after the competition.
- **#197 and #198:** judge mode.
  - `/api/session` turns `JUDGE_CODE` into a signed 12-hour cookie.
  - `/api/anthropic/messages` and `/api/gemini/*` rebuild each request with the owner's keys.
  - Only the Balanced Preset's models are allowed, and any field that names another model is refused.
  - The Studio offers the hosted connection to a judge.
- **#199:** sample decks.
- **#202:** GitHub Pages removed. The `github-pages` environment is deleted, and CI runs on the PC's self-hosted runner once it is registered (#194).

What the owner still does:
- add `ANTHROPIC_API_KEY` and `GEMINI_API_KEY` to Production with `npx vercel@latest env add`;
- after the pitch, decide D4 and D5 for Docchula members.

The rest of this file is the plan as written on 7 Dec.

## What changes

- Knowsis Studio moves from GitHub Pages to Vercel.
- A person who signs in with a Google account at `@docchula.com` uses the owner's Anthropic quota for every Claude Role. Their Claude requests go through one Vercel Function, which holds the key.
- Everyone else works as today. They paste their own keys on the Connections screen, and the browser calls each provider directly. None of their requests reach the server.
- Gemini Roles (verifier, transcriber, vision) depend on D3.

## Facts that shape the plan

1. **A Claude Max plan cannot be the quota.** Anthropic does not allow routing requests through Free, Pro or Max plan credentials on behalf of other users ([Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance.md); [The Register, 20 Feb 2026](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access)). The quota must be a Claude Console organization with a Developer API key, billed per token under the Commercial Terms. Max stays the owner's own plan for Claude Code and claude.ai. ADR 0002 already says the same for users.
2. **The key stays on a server.** Anthropic's guidance is to call the API from your own back end, because anyone can read a credential in a web page. A back end that passes on a browser's request must build a new request. A forwarded `Origin` header makes the API treat the call as a browser request ([Authentication, Browser-based applications](https://platform.claude.com/docs/en/manage-claude/authentication#browser-based-applications)).
3. **Vercel Function limits** ([Functions limits](https://vercel.com/docs/functions/limitations)):
   - Request bodies: 4.5 MB by default. Up to 20 MiB in public beta on Pro, with 4 GB function memory and `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`.
   - Duration: 300 s on Hobby, up to 800 s on Pro.
   - Streamed responses have no size limit.
4. **Real lectures are bigger than 4.5 MB.** The planners send the whole lecture PDF, base64 in JSON, which adds a third: `handout/plan.ts:78`, `deck/plan.ts:69` and `case/write.ts:150`. Measured on the 34 PDFs in the owner's NS I folder:
   - Median 2.9 MB, 75th percentile 5.0 MB, largest 103.6 MB.
   - 15 of the 34 are over 3.3 MB, which is 4.5 MB once encoded.
   - 2 are over 15 MB.

   A plain proxy fails for almost half of real lectures.
5. **A path for large files exists.** Anthropic's Files API stores a file once, and later requests refer to it by id. The AI SDK Anthropic provider installed here (4.0.114) supports these references. Vercel Blob accepts client uploads straight from the browser, outside the function body limit ([Vercel KB](https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions)).
6. **Who counts as Docchula.** Docchula accounts are Google Workspace accounts at `docchula.com`. FlickPlayer asks Google for `hd: 'docchula.com'` (`src/app/auth.service.ts:33`). FlickMan accepts only verified `@docchula.com` emails (`app/Providers/AuthServiceProvider.php:54`).
7. **Gemini's free tier is unsafe for this material.** On the free tier, Google uses inputs to improve its products and human reviewers may read them. A billed key does not ([Gemini API terms](https://aistudio.google.com/docs/terms)). Lecture slides and past papers should not go to a free-tier key.
8. **The spend cap needs no code.** The Claude Console sets a monthly spend limit and per-minute rate limits on each workspace ([Workspaces, Setting workspace limits](https://platform.claude.com/docs/en/manage-claude/workspaces#setting-workspace-limits)).

## How it works

```mermaid
flowchart LR
  B[Studio in the browser] -->|own keys, as today| P[api.anthropic.com and Gemini]
  B -->|Google ID token| S[/api/session/]
  S -->|HttpOnly session cookie| B
  B -->|cookie, Messages request| M[/api/anthropic/messages/]
  M -->|new request with the owner's key| A[api.anthropic.com]
  B -->|large PDF, client upload| BL[(Vercel Blob)]
  B -->|cookie, blob path| F[/api/anthropic/files/]
  F -->|reads, uploads, deletes the blob| AF[Anthropic Files API]
```

- **Sign-in.** Google Identity Services gives the browser an ID token. `/api/session` checks the token's signature, audience, expiry, `email_verified` and `hd == docchula.com`. It then sets a signed, HttpOnly session cookie that lasts 12 hours. One cookie covers handout runs that take longer than the ID token's hour.
- **Proxy.** `/api/anthropic/messages` checks the cookie and the model allowlist. It builds a new request with the owner's key and only the `anthropic-version`, `anthropic-beta` and `content-type` headers, then streams the reply back. It keeps no body and logs no body.
- **Gateway.** A signed-in member's Anthropic connection becomes `{ hosted: true }`. `packages/ai/src/gateway.ts:263` then creates the Anthropic provider with `baseURL` set to `/api/anthropic` and a placeholder key. Same-origin fetches carry the cookie.
- **Large PDFs.** When a PDF part is over the body limit, the browser uploads it to Blob. `/api/anthropic/files` moves it to the Files API, deletes the blob and returns the file id. The planner request refers to that id. The Job deletes the file when planning ends.

## Decisions for the owner

- **D1. Anthropic account.** Create or choose a Claude Console organization. Add a workspace `knowsis-docchula` with one Developer API key, a monthly spend limit and rate limits. The limit amount and the payer are your call. Max credit cannot be used (fact 1).
- **D2. Vercel plan.** Hobby gives 4.5 MB bodies and 300 s. Pro gives 20 MiB bodies (beta) and 800 s. Recommendation: start on Hobby. PR 5 makes large PDFs work without Pro. Move to Pro if PR 0 finds Stages that run longer than 300 s.
- **D3. Gemini for members.**
  - (a) Members bring their own Gemini key. Most will pick the free tier (fact 7).
  - (b) You also hold a billed Gemini key, and PR 6 serves it the same way.

  Recommendation: (b). Without it, "uses my quota" still sends every member off to make a key, and lecture material reaches Google's product training.
- **D4. Who is admitted.** Any verified `@docchula.com` account, the rule FlickMan uses (recommended). Or an email allowlist on top of it.
- **D5. Fair use between members.** Workspace limits alone, which need no code. Or also a per-member daily cap (PR 7, which needs a Redis store from the Vercel Marketplace). Recommendation: start with workspace limits, and add PR 7 if one member crowds out others in the pilot.
- **D6. Domain and timing.** `knowsis.vercel.app` or a custom domain. Whether GitHub Pages keeps a page that points to the new address. Whether production moves before or after the 15 to 18 Dec pitch. Recommendation: demo the pitch from a Vercel preview, and keep GitHub Pages as the production site until PR 8.

## PRs in landing order

```text
PR 0  spike (throwaway branch, not merged) ───────────────┐
PR 1  Studio on Vercel ── PR 2 sign-in ── PR 3 Claude proxy ┼─ PR 4 gateway + Docchula Preset ── PR 5 large PDFs
                                              ├─ PR 6 Gemini proxy (if D3 = b)
                                              └─ PR 7 per-member cap (if D5)
PR 8  cutover (after PR 4, PR 5, and PR 6 if D3 = b)
```

PR 1 branches from `main`. PRs 2 to 5 stack in order. PRs 6 and 7 branch from PR 3 and are independent of each other. Every PR needs the owner's Vercel project for its live box, because only the owner can log in to Vercel and set its environment variables.

### PR 0. Spike: measure every request, prove the proxy (not merged)

- [ ] Depends on: D1, D2 (a test key with a $5 workspace limit is enough).
- [ ] Files: a throwaway branch only.
- [ ] Change: log the body size and duration of every model request while one handout, one deck, one case and one spot Job run on three real lectures. Deploy a 30-line pass-through function to a Vercel preview.
- [ ] Result: a table of the largest request per Stage and the longest call per Stage.
- [ ] Verification: the table is attached to this plan. It names each Stage over 4 MB or 250 s. A preview request through the function returns the same answer as a direct call.

### PR 1. Studio on Vercel, still static

- [ ] Depends on: D6.
- [ ] Files: `apps/web/vite.config.ts` (base from an env var: `/knowsis/` on Pages, `/` on Vercel), `vercel.json` (root `apps/web`, pnpm workspace build), `companion/src/knowsis_companion/server.py` (`DEFAULT_ORIGINS` gains the Vercel domain).
- [ ] Change: Vercel builds and serves the same Studio. GitHub Pages keeps deploying. The Studio uses hash routes (`#/handout`), so no rewrites are needed.
- [ ] Result: the Studio opens at the Vercel address, and a person with their own keys runs a handout there.
- [ ] Verification:
  - Unit: `pnpm check`.
  - Live: the e2e smoke flows run against the preview URL, and one handout runs with a test key at desktop and phone width.
  - Perf: Lighthouse load time on the preview within 10% of GitHub Pages.
- Size: about 20 lines.

### PR 2. Docchula sign-in

- [ ] Depends on: PR 1, D4, a Google Cloud OAuth client ID (owner creates it; the authorized origins are the Vercel domain and localhost).
- [ ] Files: `apps/web/api/session.ts` (new; Node runtime), `apps/web/src/session.ts` (new), `apps/web/src/views/ConnectionsView.vue`.
- [ ] Change:
  - **Sign in with Docchula** on the Connections screen.
  - `/api/session` verifies the Google ID token with `jose` (`createRemoteJWKSet` on Google's keys) and sets a 12-hour session cookie signed with `SESSION_SECRET`. The cookie is HttpOnly, Secure and SameSite=Lax.
  - `GET /api/session` returns the member's email. `DELETE /api/session` signs out.
- [ ] Result: a `@docchula.com` account shows "Signed in as …". A gmail.com account is refused with a plain reason.
- [ ] Verification:
  - Unit: tests for the token checks (wrong audience, expired, unverified email, `hd` missing or wrong, wrong signature).
  - Live: the owner signs in on the preview with a Docchula account and a personal Gmail account.
  - Perf: n/a.
- Size: about 120 lines. Rung 3, `jose`: maintained, no dependencies, runs in Node and the browser. Rejected: Auth.js, which is built around Next.js and full sessions. Rejected: reusing docchula's Firebase project, because that needs docchula's admins to add an authorized domain to their production project.

### PR 3. Claude proxy

- [ ] Depends on: PR 2, D1 (`ANTHROPIC_API_KEY` set in Vercel for Preview and Production).
- [ ] Files: `apps/web/api/anthropic/messages.ts` (new).
- [ ] Change: one handler.
  - No valid cookie gets 401.
  - A model not on the allowlist gets 400. The allowlist is the Docchula Preset's models.
  - Otherwise it builds a new `fetch` to `https://api.anthropic.com/v1/messages` with the owner's key, forwards `anthropic-version`, `anthropic-beta` and `content-type` only, and streams the reply back.
  - `maxDuration` is the plan's maximum. It logs the member's email, model, status and duration, never a body.
- [ ] Result: a signed-in member's request is answered. A signed-out one, or a request for an unlisted model, is refused.
- [ ] Verification:
  - Unit: the handler with a fake `fetch`. The cookie is checked, the allowlist is enforced, `Origin`, `cookie` and the client's `x-api-key` never reach Anthropic, and a stream passes through.
  - Live: on the preview, a member's request reaches Anthropic and its cost shows in the `knowsis-docchula` workspace.
  - Perf: time to first byte through the proxy against a direct call, 20 requests each. It fails if the median is more than 300 ms slower.
- Size: about 80 lines.

### PR 4. Hosted connection and the Docchula Preset

- [ ] Depends on: PR 3.
- [ ] Files:
  - `packages/ai/src/catalog.ts`: `Connections.anthropic` also takes `{ hosted: true }`.
  - `packages/ai/src/gateway.ts:255-266`: a hosted connection uses `baseURL: '/api/anthropic'`.
  - `packages/ai/src/presets.json`: a `docchula` Preset.
  - `apps/web/src/ai.ts` and `ConnectionsView.vue`: signing in selects the Preset, signing out restores the person's own keys.
- [ ] Change: the Docchula Preset uses the hosted Claude for planner, writer, coder and fast. Its verifier is Gemini, through PR 6 or the member's own key. ADR 0004 keeps the verifier in another family.
- [ ] Result: a member with no Anthropic key runs a handout, and every Claude call goes through the proxy.
- [ ] Verification:
  - Unit: gateway tests. A hosted connection sends no key and goes to `/api/anthropic`. A person with their own key is unchanged, byte for byte.
  - Live: a member runs a handout and a deck on the preview at desktop and phone width.
  - Perf: n/a.
- Size: about 60 lines.

### PR 5. Large PDFs through Blob and the Files API

- [ ] Depends on: PR 4, PR 0's table, a Vercel Blob store (owner creates it; sets `BLOB_READ_WRITE_TOKEN`).
- [ ] Files: `apps/web/api/anthropic/files.ts` (new; token for the client upload, transfer, delete), `packages/ai/src/gateway.ts` (a hosted PDF part over the limit becomes a file reference), the Job types (keep the file id, delete it when planning ends).
- [ ] Change: the browser uploads a large PDF to Blob with `@vercel/blob/client`, under a random path, only with a member's cookie. The function streams it to the Files API, deletes the blob at once, and returns the file id. Planner requests refer to the id.
- [ ] Result: the 103.6 MB lecture, and every lecture over 3.3 MB, plans through the proxy.
- [ ] Verification:
  - Unit: a PDF part under the limit is sent inline as today, and one over it becomes a file reference.
  - Live: the 5.0 MB and 103.6 MB NS I lectures plan on the preview. Afterwards the Blob store is empty and the Files API holds no file.
  - Perf: planning time for the 5.0 MB lecture against a direct call with the owner's key. It fails if it is more than 20% slower.
- Size: about 150 lines. Rung 2/3: `@vercel/blob` and the Files API. Rejected: Pro's 20 MiB body alone, because it still fails 2 of 34 lectures and resends the PDF on every planner retry.

### PR 6. Gemini proxy (only if D3 = b)

- [ ] Depends on: PR 3, a billed Gemini API key (`GEMINI_API_KEY`).
- [ ] Files: `apps/web/api/gemini/[...].ts` or one route per method the gateway calls, `packages/ai/src/gateway.ts:270` (hosted Google uses the proxy's `baseURL`).
- [ ] Change: PR 3's handler for Google. The Docchula Preset's verifier, transcriber and vision then use the owner's billed key.
- [ ] Result: a member needs no key at all.
- [ ] Verification:
  - Unit: as PR 3.
  - Live: a member runs a handout and a YouTube lecture with no keys saved.
  - Perf: as PR 3.
- Size: about 70 lines. YouTube transcription sends a video URL, not the video, so its bodies are small.

### PR 7. Per-member daily cap (only if D5)

- [ ] Depends on: PR 3, a Redis store from the Vercel Marketplace.
- [ ] Files: `apps/web/api/anthropic/messages.ts`, `apps/web/api/usage.ts` (new), `ConnectionsView.vue` (today's use).
- [ ] Change: the proxy adds each reply's `usage` tokens, priced from the catalog, to the member's daily total. Over the cap it answers 429 with a plain message.
- [ ] Result: a member sees today's use, and a member over the cap is stopped while others carry on.
- [ ] Verification:
  - Unit: tokens add up for streamed and plain replies, and the cap resets at midnight Bangkok time.
  - Live: a test member with a tiny cap is stopped.
  - Perf: n/a.
- Size: about 80 lines.

### PR 8. Cutover

- [ ] Depends on: PR 4, PR 5, PR 6 if D3 = b, D6.
- [ ] Files: `.github/workflows/pages.yml` (deploys one page that links to the new address), `README.md`, `docs/PLAN.md` (deploy row), `docs/adr/0006-*.md` (Accepted).
- [ ] Change: production is Vercel. GitHub Pages shows where Knowsis moved.
- [ ] Result: the old address leads people to the new one, and both kinds of user work there.
- [ ] Verification:
  - Live: one handout as a member and one with a person's own keys, on production, at desktop and phone width.
  - Unit and perf: n/a.

## What stays unproven until PR 0

- Whether any single writer or deck request is over 4 MB. Topic page images are 1,024 px JPEGs, and a long topic may need splitting.
- Whether any Stage runs longer than 300 s on Hobby.
- The real Anthropic cost of one handout. Set D1's spend limit before the pilot, then read the workspace's cost after PR 0.

## Making the repository private

The owner wants `KAOPUNnawit/knowsis` private. It can be done safely only after PR 1 is live on Vercel and the steps below are done. GitHub Free serves no Pages site from a private repository, so the current site stops the moment the repository goes private.

What changes, measured or read on 7 Dec 2026:

- **CI minutes.** Public repositories run GitHub Actions for free. A private repository on GitHub Free gets $12 of Actions a month, about 2,000 Linux minutes at $0.006 a minute ([GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)). This repository used 1,785 minutes in the last 7 days, about 7,600 a month, and billing counts each job separately, so the real figure is higher. Without a payment method, CI stops after about 8 days each month. With one, the overage is about $34 a month on Free, or about $28 on GitHub Pro ($18 included). Ways to fit:
  - Run CI on a self-hosted runner, the PC for example. GitHub does not charge for self-hosted runners.
  - Cancel superseded runs with `concurrency: cancel-in-progress`, and run the phone and WebKit projects only on `main`.
- **Links in the Studio.** "Get the Skill Pack" (`ConnectionsView.vue:346`) and the Lecture Kit link (`BuildIntoPlayer.vue:6`) point at GitHub and stop working for everyone else. Fix them before the switch: serve the Skill Pack zips from the Vercel site, and publish the Lecture Kit to npm (#62).
- **Saved work.** Browser storage belongs to one site. People export a project ZIP from the old address and import it at the new one, and they paste their keys again.
- **Open source.** README, `docs/PLAN.md` and ADR 0001 call Knowsis open source, and Skill Pack stamps point at `prompts/PROVENANCE.md` here. All of these need new wording. docchula reviewers and pitch judges can no longer read the code unless invited.
- **What it protects.** Four prompts in `prompts/` came from repositories that were private when copied (handout, peer-tutoring, anatomy-spot-trainer, spot-qa; see `prompts/PROVENANCE.md`). Today they are public here, and going private closes that.
- **Small things.** The repository has 1 star, no forks, no watchers and no branch protection, so none of these are lost.

Order:

1. PR 1 merged, and production live on Vercel.
2. The Skill Pack and Lecture Kit links no longer point at GitHub.
3. A CI plan that fits the minutes, chosen and merged.
4. The Studio at the old address shows the new address and how to move saved work, for at least a week.
5. Make the repository private (Settings, General, Danger Zone). Point the repository's homepage at the new address.

## Privacy and terms

- The server stores no Job, no slide and no key of any user. Lecture PDFs pass through Blob for seconds, and through Anthropic's Files API until planning ends.
- Bodies are never logged. Vercel's request log keeps the path, status and duration.
- The Connections screen tells members that their Claude requests go through Knowsis's server to Anthropic, under Anthropic's Commercial Terms, on the owner's account.
- The consent screen of the Google OAuth client names Knowsis and asks only for `openid email profile`.
