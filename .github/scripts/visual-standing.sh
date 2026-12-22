#!/usr/bin/env bash
# Leaves out of DIR, a folder of a run's downloaded artifacts, the reports a
# later attempt replaced: `visual-diffs-<shard>-attempt-1` goes once there is a
# `visual-run-<shard>-attempt-2`, the record every check leaves, passing or not.
# A shard that was not run again keeps its report. It is the choice
# `helix visual accept --run` makes.
#
#   .github/scripts/visual-standing.sh reports
set -euo pipefail
shopt -s nullglob

for report in "$1"/visual-diffs-*-attempt-*; do
  name=${report##*/visual-diffs-}
  shard=${name%-attempt-*}
  for record in "$1/visual-run-$shard-attempt-"*; do
    if [ "${record##*-}" -gt "${name##*-}" ]; then
      echo "left out ${report##*/}, which attempt ${record##*-} replaced"
      rm -r -- "$report"
      break
    fi
  done
done
