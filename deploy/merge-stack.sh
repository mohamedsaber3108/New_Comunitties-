#!/usr/bin/env bash
# Merge the stacked PRs of New_Comunitties- into main, in order, safely.
# Run it on a machine where `gh auth status` works for mohamedsaber3108/New_Comunitties-.
#
#   bash merge-stack.sh            # dry run: prints what it would do and stops at the first problem
#   bash merge-stack.sh --do       # really merges
#
# Rules it enforces (so a stacked PR is never closed by a deleted base branch):
#   1. for each PR in order: its base is first changed to main (the previous PR is already in main),
#   2. CI (secrets, verify, e2e) must all be SUCCESS on that PR's current head,
#   3. it merges with a merge commit, pinned to the head SHA it just checked,
#   4. it NEVER deletes a branch. Delete the old branches yourself at the very end.
set -u
REPO="mohamedsaber3108/New_Comunitties-"
DO="${1:-}"
# Order matters. Add new PR numbers at the end as they are opened (see OWNER_FINAL_STEPS.md).
ORDER=(125 126 127 128 129 130 131 132 133 134 135 136 137 138)

for n in "${ORDER[@]}"; do
  state=$(gh pr view "$n" --repo "$REPO" --json state --jq .state 2>/dev/null)
  if [ "$state" = "MERGED" ]; then echo "#$n already merged"; continue; fi
  if [ "$state" != "OPEN" ]; then echo "STOP: #$n is $state (closed without merge). Reopen it or fix the order."; exit 1; fi
  base=$(gh pr view "$n" --repo "$REPO" --json baseRefName --jq .baseRefName)
  head=$(gh pr view "$n" --repo "$REPO" --json headRefOid --jq .headRefOid)
  bad=$(gh pr view "$n" --repo "$REPO" --json statusCheckRollup --jq '[.statusCheckRollup[]? | select((.conclusion // .status) != "SUCCESS")] | length')
  total=$(gh pr view "$n" --repo "$REPO" --json statusCheckRollup --jq '[.statusCheckRollup[]?] | length')
  echo "#$n base=$base head=${head:0:7} checks=$total notgreen=$bad"
  if [ "$total" -lt 3 ] || [ "$bad" != "0" ]; then echo "STOP: #$n CI is not fully green yet. Wait, or look at: gh pr checks $n --repo $REPO"; exit 1; fi
  if [ "$DO" != "--do" ]; then echo "  (dry run) would: gh pr edit $n --base main; gh pr merge $n --merge --match-head-commit ${head:0:7}"; continue; fi
  if [ "$(gh pr view "$n" --repo "$REPO" --json isDraft --jq .isDraft)" = "true" ]; then
    gh pr ready "$n" --repo "$REPO" || { echo "STOP: could not mark #$n ready"; exit 1; }
  fi
  if [ "$base" != "main" ]; then
    gh pr edit "$n" --repo "$REPO" --base main || { echo "STOP: could not retarget #$n"; exit 1; }
    sleep 8
    head2=$(gh pr view "$n" --repo "$REPO" --json headRefOid --jq .headRefOid)
    [ "$head2" = "$head" ] || { echo "STOP: head of #$n moved while retargeting"; exit 1; }
  fi
  gh pr merge "$n" --repo "$REPO" --merge --match-head-commit "$head" || { echo "STOP: merge of #$n failed. Read the message above, fix, then run this script again."; exit 1; }
  echo "  merged #$n"
  sleep 5
done
echo "DONE. main now contains every PR in ORDER. Next: deploy (see OWNER_FINAL_STEPS.md)."
