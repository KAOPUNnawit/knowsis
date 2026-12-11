# CI

`.github/workflows/ci.yml` runs on every pull request and every push to `main`: typecheck, unit tests, the Studio build, the Skill Pack build, the Playwright screens (desktop, phone, WebKit), and the Companion's ruff and pytest.

After the Studio build, `scripts/check-entry.sh` fails the run when the Job code, the Pipelines or the model gateway are in the first download. `App.vue` reaches `jobs.ts` only through `import()`, `handouts.ts` and pdf.js sit behind the screens that use them, and the shell imports `@knowsis/ai/catalog`, `@knowsis/ai/automatic` and `@knowsis/pipelines/companion`, never the two packages' own indexes. One plain import of any of them in `App.vue`, or in a module it imports plainly, undoes that without failing the typecheck or the build. The script checks three things: that a `jobs-<hash>.js` chunk exists, that the entry chunk stays under a ceiling, and that the chunks the sidebar's history and Home's Continue rows import plainly stay under a ceiling of their own. Both list Jobs, so they need the Job store and the Job schemas, not the model gateway, pdf.js, the handout runner, the Stage code or the Engines: the Job store, Job ZIPs, the status words and Home's numbers import `@knowsis/pipelines/jobs`, where each Job schema sits apart from its Stage runner, never the package's index; code that only names the gateway's types or its error imports `@knowsis/ai/contract`; the history reads a handout's run from `handout-live.ts`; and `pdf.ts` loads pdf.js when a PDF is first opened (#361). The unit test `packages/pipelines/src/jobs.test.ts` fails when `@knowsis/pipelines/jobs` reaches a Stage runner, the Engines or the gateway. To run it locally:

```sh
pnpm build && bash scripts/check-entry.sh
```

When the shell itself grows past the ceiling, raise `ceiling` in the script.

## When a screen test fails

The run keeps Playwright's trace of each failed test for five days, as the artifact `screen-test-traces`. That includes the first try of a test that passed its second. A green run with no flaky test uploads nothing. To read one, from the repository root:

```sh
gh run download <run id> -n screen-test-traces -D apps/web/test-results/ci
pnpm --filter @knowsis/web exec playwright show-trace test-results/ci/<test folder>/trace.zip
```

A failed screen test is tried once more in CI (`retries` in `apps/web/playwright.config.ts`). The runner's network changes now and then, and the browser then drops every request in flight, so whichever tests were loading fail, a different few in each run (#352). A test that passes on its second try is counted as flaky in the summary at the end of the run, and the run is green. A test that is flaky in run after run has a cause of its own: file it. On your own machine there is no second try, with `scripts/pw.sh` or without.

## Screen tests and the network

A screen test reaches no server outside the machine it runs on. `apps/web/playwright.config.ts` names the tests' own dev server as the browser's proxy. That server is always up and is no proxy, so a request that a test does not answer itself ends there: an https request fails at once, and a plain http one gets a 403. Before this, each page a test opened waited for the Google Fonts stylesheet that `apps/web/index.html` then linked, and a slow answer from Google timed tests out at random (#315).

The proxy must be a port that listens. On the runner's Linux a connection to a port nobody listens on hangs instead of failing.

The Studio's own screens draw in their real faces all the same: the Studio serves its four font families itself (#326). What this costs: a document that still links Google's fonts, which the deck, the case presentation and the spot test do, draws with the machine's own fonts in a test. A test that checks whether its text fits, and every picture of one that a test writes to `.audit/shots`, shows those fonts and not IBM Plex or Bai Jamjuree. A spec whose result depends on the real faces asks for them with `test.use(realFonts)` from `apps/web/e2e/fixtures.ts`. `ac-pdf.spec.ts` does: it counts printed pages, and with the runner's own fonts the long deck prints 38 pages, not 39. Such a spec waits on no server either: the fixture answers both font hosts itself, with the same families from the `@fontsource` packages the Studio is built from.

For a whole run that must show the real faces, let the two font hosts through:

```sh
E2E_REAL_FONTS=1 pnpm --filter @knowsis/web test:e2e                  # bash
$env:E2E_REAL_FONTS = '1'; pnpm --filter @knowsis/web test:e2e        # PowerShell
```

Such a run waits on Google again, and the deck flowchart tests still leave a failed font request out of their console errors.

## Where it runs

By default, on GitHub's `ubuntu-latest` machines. A private repository on GitHub Free gets about 2,000 of those minutes a month, and this workflow needs about 7,600. So a private Knowsis runs CI on its own machine instead: a self-hosted runner, which GitHub does not charge for.

To move CI to a self-hosted runner:

1. **Get a Linux shell on the machine.** On the Windows PC, use WSL 2 with Ubuntu 24.04. The workflow's steps are bash.
2. **Install the tools once:** git, curl, Node 24, Python 3.12 and `uv`. Then install the browsers' system libraries:

   ```sh
   npx playwright@latest install-deps chromium webkit
   ```

   This needs sudo once. CI later installs the browsers without sudo.
3. **Register the runner.** Go to the repository's Settings, Actions, Runners, New self-hosted runner, Linux x64, and follow the commands it shows. When `config.sh` asks for labels, add `knowsis-pc`. To get a registration token from the command line instead:

   ```sh
   gh api -X POST repos/KAOPUNnawit/knowsis/actions/runners/registration-token --jq .token
   ```
4. **Keep it running.** Run `sudo ./svc.sh install && sudo ./svc.sh start` in the runner folder, so it survives a restart.
5. **Point CI at it.** Set the repository variable to the runner's label:

   ```sh
   gh variable set CI_RUNNER --body knowsis-pc
   ```

   To go back to GitHub's machines, run `gh variable delete CI_RUNNER`.

A self-hosted runner keeps its packages between jobs in `~/.pnpm-store`. `pnpm install` reads a package from there if the store has it and downloads it if not. When a change to `pnpm-lock.yaml` adds a package, the first run that needs it downloads it, and later runs on any branch read it from disk. To free the space, delete that folder. The next `pnpm install` then downloads every package again, and a slow connection can fail it. Leave `~/.cache/pnpm` in place: pnpm keeps its check of the lockfile there, and without it a run asks the registry about every package again.

While the machine is off, CI waits, and `main` takes no merges. The `concurrency` block cancels a pull request's checks when a newer push replaces them, so a busy evening does not queue stale runs.

## Landing a PR

`bash scripts/land.sh <pr>:<head sha>` merges a reviewed PR into `main`. It checks that the PR's head is still that commit and that its checks are green.

A green run saw `main` as it was when the run was created. If another PR has landed since, nothing has checked the two together, and git can merge them without a conflict into a `main` that fails. So when `main` has commits the head does not contain, `land.sh` first runs `scripts/check-merged.sh`: it merges the head with today's `main` in a throwaway worktree and runs `pnpm check` there. If that fails, the PR does not land. Merge `main` into the branch, fix what the message names, and push.

The errors can come from `main` itself. If `main`'s latest CI run, or `pnpm check` on `main` alone, fails with the same errors, land the fix for `main` first, then run `land.sh` again. If the message shows no error, read the log it names; a failed download during `pnpm install` is worth one more try.

What this does not catch:

- The check runs `pnpm check` only. A clash that only the build, `scripts/check-entry.sh`, the Skill Pack build, a screen test or the Companion's checks would show still lands.
- `main` can still move in the few seconds between the last check and the merge. If the merge itself has to be retried, that window grows to about two minutes.
- If `main` moves during three checks in a row, `land.sh` stops without merging. Run it again.
