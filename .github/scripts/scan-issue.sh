#!/usr/bin/env bash
# Keeps one GitHub issue for the weekly security scan, so a failed scan tells
# someone.
#
#   scan-issue.sh <passed: true|false> <address of the run>
#
# **A failed scan opens the issue and assigns it**, which is what sends the
# email, or comments on the one that is open. **A scan that passes closes it**,
# so an open issue always means the last scan failed.
#
# **Only an issue the bot opened counts.** Anyone can open an issue here, and
# one with the same title would otherwise take the reports in place of ours.
#
# Reads `GH_REPO`, `GH_TOKEN`, which is the run's own with `issues: write`, and
# `ASSIGNEE`, who is told.
set -euo pipefail

passed=$1
run=$2
title='The weekly security scan fails'
issue=$(gh api "repos/$GH_REPO/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100" \
  --jq "[.[] | select(.user.login == \"github-actions[bot]\" and .title == \"$title\" and .pull_request == null)][0].number // empty")

if [ "$passed" = true ]; then
  if [ -n "$issue" ]; then
    gh issue close "$issue" --comment "The scan passes again: $run"
  fi
elif [ -n "$issue" ]; then
  gh issue comment "$issue" --body "The scan failed again: $run"
else
  gh issue create --title "$title" --assignee "$ASSIGNEE" --body "The scan found a dependency with a published vulnerability, or could not finish: $run

Update the package where a fixed version exists. Where none does, and the vulnerability does not reach what we publish, accept it in \`osv-scanner.toml\` with the reason and a date to look again. This issue closes when a scan passes."
fi
