# CI

`.github/workflows/ci.yml` runs on every pull request and every push to `main`: typecheck, unit tests, the Studio build, the Skill Pack build, the Playwright screens (desktop, phone, WebKit), and the Companion's ruff and pytest.

After the Studio build, `scripts/check-entry.sh` fails the run when the Job code is in the first download. `App.vue` reaches `jobs.ts` only through `import()`, and `handouts.ts` and pdf.js sit behind the screens that use them. One plain import of any of them in `App.vue` undoes that without failing any other check. The script checks two things: that a `jobs-<hash>.js` chunk exists, and that the entry chunk stays under a ceiling. To run it locally:

```sh
pnpm build && bash scripts/check-entry.sh
```

When the shell itself grows past the ceiling, raise `ceiling` in the script.

## When a screen test fails

The run keeps Playwright's trace of each failed test for five days, as the artifact `screen-test-traces`. A green run uploads nothing. To read one, from the repository root:

```sh
gh run download <run id> -n screen-test-traces -D apps/web/test-results/ci
pnpm --filter @knowsis/web exec playwright show-trace test-results/ci/<test folder>/trace.zip
```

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
