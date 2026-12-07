#!/bin/bash
# Lands PRs bottom-up into main with merge commits (the repo's convention; auto-merge and merge queues are off, so no
# pending request can exist). Usage: land.sh <pr>:<verified-head-sha> ...
# For each: the head must still be the verified SHA, checks must be green on it, retarget to main, merge guarded by
# that SHA, read the PR back, then fetch main and confirm the merge commit is in its history. Stops at the first anomaly.
REPO="$(cd "$(dirname "$0")/.." && pwd)"
R=$(cd "$REPO" && gh repo view --json nameWithOwner --jq .nameWithOwner) || exit 1
cd /tmp || exit 1   # outside any clone, so gh never touches local branches
for arg in "$@"; do
  n="${arg%%:*}"; want="${arg#*:}"
  head=$(gh pr view $n --repo $R --json headRefOid --jq .headRefOid)
  [ "${head:0:${#want}}" = "$want" ] || { echo "#$n head is ${head:0:7}, not the verified $want"; exit 1; }
  for i in $(seq 1 60); do
    b=$(gh pr checks $n --repo $R --json bucket --jq '[.[].bucket] | unique | join(",")' 2>/dev/null)
    case "$b" in pass) break;; *fail*) echo "#$n CHECKS FAILED ($b) at ${head:0:7}"; exit 1;; esac
    sleep 20
  done
  [ "$b" = pass ] || { echo "#$n checks not green after waiting ($b)"; exit 1; }
  base=$(gh pr view $n --repo $R --json baseRefName --jq .baseRefName)
  [ "$base" = main ] || { gh pr edit $n --repo $R --base main >/dev/null || { echo "#$n retarget failed"; exit 1; }; sleep 5; }
  ok=""
  for i in $(seq 1 12); do
    if gh pr merge $n --repo $R --merge --match-head-commit $head >/dev/null 2>&1; then ok=1; break; fi
    sleep 10
  done
  [ -n "$ok" ] || { echo "#$n MERGE FAILED"; gh pr view $n --repo $R --json mergeable,mergeStateStatus; exit 1; }
  read -r state baseName mc <<<"$(gh pr view $n --repo $R --json state,baseRefName,mergeCommit --jq '"\(.state) \(.baseRefName) \(.mergeCommit.oid)"')"
  [ "$state $baseName" = "MERGED main" ] || { echo "#$n read back as $state $baseName"; exit 1; }
  git -C "$REPO" fetch -q origin main
  git -C "$REPO" merge-base --is-ancestor "$mc" origin/main || { echo "#$n merge commit $mc not in origin/main"; exit 1; }
  echo "#$n merged into main at head ${head:0:7} (merge ${mc:0:7})"
done
echo LANDED
