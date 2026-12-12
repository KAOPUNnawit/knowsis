# Handoff: the `mac-ok` run on the Mac, 12 Dec 2026

This session picked up a run that was cut on another device. It brought PR #410 back in line with `main`, then took every open `mac-ok` issue marked `ready-for-agent` to a landed PR, except #422, which waits for a release. This note follows [2026-12-11-mac-ok-pass.md](2026-12-11-mac-ok-pass.md); where they differ, this one is newer.

The pitch is on 15 to 18 Dec 2026.

## What landed

| Issue | PR | Merge on `main` |
| --- | --- | --- |
| #400 Pause, Continue and Stop for every running Job (its last part, Stop at the Knowsis App) | #410 | 76fe730 |
| #430 a key removed while its test runs showed as Connected | #438 | 8695ca4 |
| #420 Ready while the local Preset's models are missing, and "Ollama's" under any address | #439 | 7fa8ebc |
| #434 a transcription on this computer lost its Stop when its screen was left | #440 | 6241076 |
| #436 quitting the Knowsis App mid-transcription left the upload in the temp folder | #441 | e6e4214 |
| #421 Stop for the Playground's coder turn and for reading PDFs | #444 | 7fb4d16 |
| `scripts/land.sh` gave up on a PR with a skipped check | #443 | a5f8d5f |

Each PR had a test that failed first, an independent review that ran code, a second look by the same reviewer at any commit added after its report, and green CI on the head that landed. Production was checked by reading the script chunks knowsis.vercel.app serves: they hold sentences that #410, #439 and #444 added ("ended the transcription on this computer", "did not list at its last test", "Stopped. The coder"), and none from #442. No screen was opened there.

## Waiting on the owner

1. **#422, the release with the `.dmg`.** PR #442 gives each system its own download and first-run steps in the Studio. It is reviewed and green, and it must land only after a release holds `KnowsisApp-mac.dmg`: the newest release, `app-v0.1.1`, holds only the `.exe`, so the Mac link would 404. `main` is already version 0.1.2 (#410), so the release is `git tag app-v0.1.2 origin/main && git push origin app-v0.1.2` (`companion/README.md`, "The download"). Then merge `main` into `feat/422-download-per-system` if it has moved, wait for CI, and land #442. Two notes on its Mac text are the owner's to judge: it leaves out that Open Anyway is there for about an hour after the first try, and it has no link to the full steps.
2. **#436 on Windows.** Closing the console window, which is how the Knowsis App is quit there, was read but never run: this session had no Windows machine. The checklist is in PR #441's description; use the built `KnowsisApp.exe`, not `uv run`. The same release gives that file.
3. **#435**, whether the Knowsis App serves the Studio itself, so that Safari reaches it.
4. **#61**, the first real ChatGPT sign-in. Unchanged from the last note.
5. **#12.** Every box is ticked and the issue is still open.

## What changed in how work runs

- **Screen tests run on the Mac.** No Playwright browser is installed, but the repo's Playwright runs against the Chrome app with a scratch config that spreads `apps/web/playwright.config.ts`, sets `launchOptions.executablePath` to Chrome on the one `desktop` project, and gives `webServer` its own port. Four tests fail with that Chrome on `main` and pass in CI: `playground.spec.ts` at lines 211, 239 and 534, and `deck-flow.spec.ts` at line 10.
- **`scripts/land.sh` lands a PR that touches `companion/`** (#443). Such a PR has the release job, which GitHub reports as skipped, and the script took that for not green.
- **Running the screen tests before the push found two wrong tests** in #421 that CI would have reported 20 minutes later: a probe that created the files database empty before the Studio could, and a Library that was never read again after its Jobs were seeded.

## Left by the reviews, not filed

None blocks anything. Each is in its PR under "After the independent verification" or in the reviewer's notes.

- **#438:** the GitHub token row on AI connections has the same fault: `testGithub` in `ConnectionsView.vue` writes "Signed in as" after Remove token.
- **#439:** in the connect question's key way, the line says the model server "did not list" models without testing it then. The download list still offers all three Fully local models, the coder's 27B included, while Home counts only a handout's Roles.
- **#440:** a reload mid-transcription loses its Stop, as before. After a Stop, the "Stopped." line can stay beside a saved lecture until the person types, picks a file or leaves. `LibraryView.vue` does not read Jobs saved while it is open.
- **#441:** `kill -9`, Force Quit and a closed Mac terminal still leave the folders; a sweep at the next start would cover them and needs a way to tell a running Companion's folders from stale ones. The registry of folders is one per process, so in tests one app's shutdown ends another's job. `tests/test_sources.py` has a test that fails when the file runs in reverse order, on `main` too.
- **#444:** after a Stop on a queue of handouts the form still holds every file, so queueing again repeats the ones already read. The case and spot test screens do not show a read again after the person leaves and returns. A read that fails, as opposed to one that is stopped, still leaves its stored pages.
- **#443:** `land.sh` reads the checks that exist at that moment and has no list of required ones, so a workflow that has not registered yet is not waited for.

## Things a later change should know

- **A transcription on this computer lives in `apps/web/src/transcription.ts`**, one value for the tab: running, ended and waiting for a Lecture screen, or none. A transcript that comes back with no Lecture screen shown is held, and analysed only when one is.
- **`unlisted` in `apps/web/src/ai.ts`** is the local models a handout's Roles name that the model server did not list at its last test. Home and the connect question read it between `missing` and `stuck`.
- **A new Job's read has a `halt` until `readDone`**, just before the Job is saved (`runs.ts`). A Stop before it saves no Job and removes the stored pages with `discardFiles`; a Stop after it is the Job's own.
- **The Companion's `in_use`** maps each folder a transcription uses to its stop. The transcription's end and the Companion's end both take folders out of it, from `atexit`, the server's shutdown and a Windows console handler.
- **After #442, `apps/web/src/app-download.ts`** is the one place that names a system's download and steps.

## Prompt for the next session

> Read docs/handoff/2026-12-12-mac-ok-on-the-mac.md first, then AGENTS.md. Ask the owner for what is under "Waiting on the owner", starting with the release for #422 and the Windows check for #436. Then take the plan work in the 10 Dec note's "Next, in order".
