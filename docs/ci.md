# CI

`.github/workflows/ci.yml` runs on every pull request and every push to `main`: typecheck, unit tests, the Studio build, the Skill Pack build, the Playwright screens (desktop, phone, WebKit), and the Companion's ruff and pytest.

After the Studio build, `scripts/check-entry.sh` fails the run when the Job code is in the first download. `App.vue` reaches `jobs.ts` only through `import()`, and `handouts.ts` and pdf.js sit behind the screens that use them. One plain import of any of them in `App.vue` undoes that without failing any other check. The script checks two things: that a `jobs-<hash>.js` chunk exists, and that the entry chunk stays under a ceiling. To run it locally:

```sh
pnpm build && bash scripts/check-entry.sh
```

When the shell itself grows past the ceiling, raise `ceiling` in the script.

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

A self-hosted runner keeps its packages between jobs in `~/.pnpm-store`, so `pnpm install` reads them from disk and a slow connection does not fail a run. It downloads only what a changed `pnpm-lock.yaml` adds. To free the space, delete that folder; the next job fills it again.

While the machine is off, CI waits, and `main` takes no merges. The `concurrency` block cancels a pull request's checks when a newer push replaces them, so a busy evening does not queue stale runs.
