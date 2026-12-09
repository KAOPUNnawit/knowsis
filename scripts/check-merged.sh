#!/bin/bash
# Checks a commit together with main, the way they will be once it lands (#292). A PR's checks ran on its head merged
# with main as main was then; if another PR has landed since, nothing has checked the two together, and git can merge
# them without a conflict into a main that fails `pnpm check`.
# Usage: check-merged.sh <head sha> [main commit, default origin/main]. Both commits must be in this clone already.
# Exit 0 when the head already contains that main, or when their merge passes `pnpm check`. It runs nothing else of CI:
# no build, no screen tests, no Companion checks.
REPO="$(cd "$(dirname "$0")/.." && pwd)"
head="$1"; main="$(git -C "$REPO" rev-parse --verify -q "${2:-origin/main}^{commit}")"
[ -n "$head" ] && [ -n "$main" ] || { echo "check-merged: usage: check-merged.sh <head sha> [main commit]"; exit 2; }
git -C "$REPO" merge-base --is-ancestor "$main" "$head" && { echo "check-merged: ${head:0:7} contains main ${main:0:7}"; exit 0; }

dir="$(mktemp -d)" || exit 2
# Git Bash prints /tmp/...; other Windows tools need C:/..., which pwd -W gives. Other shells have no -W.
tree="$dir/merged"; log="$(cd "$dir" && { pwd -W 2>/dev/null || pwd; })/check.log"
git -C "$REPO" worktree add -q --detach "$tree" "$main" || { echo "check-merged: could not make a worktree in $dir"; exit 2; }
# An interrupted run must not leave its worktree registered in the clone.
trap 'git -C "$REPO" worktree remove --force "$tree" 2>/dev/null' EXIT
step="git merge"
( cd "$tree" && git -c user.name=check-merged -c user.email=check-merged@localhost merge -q --no-edit "$head" ) >"$log" 2>&1 &&
  step="pnpm install" && ( cd "$tree" && pnpm install --frozen-lockfile --prefer-offline ) >>"$log" 2>&1 &&
  step="pnpm check" && ( cd "$tree" && pnpm check ) >>"$log" 2>&1 && step=""
if [ -n "$step" ]; then
  echo "check-merged: ${head:0:7} merged with main ${main:0:7} fails at $step. The log is $log; its first errors:"
  grep -E "error TS|ERR_PNPM|\[ERROR\]|CONFLICT|FAIL|AssertionError|fatal:" "$log" | head -n 6 | cut -c1-220
  exit 1
fi
git -C "$REPO" worktree remove --force "$tree" && rm -rf "$dir"
echo "check-merged: ${head:0:7} merged with main ${main:0:7} passes pnpm check"
