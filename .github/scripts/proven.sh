#!/usr/bin/env bash
# Whether `verify` already passed on `main` for the tree this push landed, as
# `proven` on GITHUB_OUTPUT.
#
# **The tree and not the commit**, because every check here is a function of the
# files: a revert of the last commit lands a new commit holding files `main` has
# already checked.
#
# **From GitHub's own list of `main`'s runs**, which names each run's branch,
# event, result and tree. No job records anything for this.
#
# **Never fails.** A lookup that cannot answer answers `false`, and the push is
# verified in full. A failure here would also fail the gate, and a run that
# verified everything must not go red because the shortcut was unavailable.
#
# Reads: TREE, REPOSITORY, GH_TOKEN. Writes `proven` on GITHUB_OUTPUT.
set -uo pipefail

no() {
  echo 'proven=false' >> "$GITHUB_OUTPUT"
  echo "$1" >> "$GITHUB_STEP_SUMMARY"
  exit 0
}

[ -n "${TREE:-}" ] || no "This run names no tree, so every job runs."

# The last hundred that passed. An older one is checked again. Each condition is
# asked of the run as well as of the search.
if ! runs=$(gh api "repos/$REPOSITORY/actions/workflows/verify.yml/runs?branch=main&status=success&per_page=100" \
  --jq '.workflow_runs[]
    | select(.event == "push" or .event == "workflow_dispatch")
    | select(.head_branch == "main" and .conclusion == "success")
    | [.id, .head_repository.full_name, .head_commit.tree_id] | @tsv'); then
  no "The lookup of main's runs failed, so every job runs."
fi

while IFS=$'\t' read -r run from tree; do
  if [ "$from" = "$REPOSITORY" ] && [ "$tree" = "$TREE" ]; then
    echo 'proven=true' >> "$GITHUB_OUTPUT"
    echo "Run $run on main verified tree $TREE, so this push runs nothing again." \
      >> "$GITHUB_STEP_SUMMARY"
    exit 0
  fi
done <<< "$runs"

no "No run on main verified tree $TREE, so every job runs."
