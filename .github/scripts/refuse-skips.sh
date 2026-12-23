#!/usr/bin/env bash
# Fails when a job was skipped and nothing decided that it could be.
#
# A skipped job is neither a failure nor a cancellation, so without this the
# gate passes a run in which a check never ran. Three things may skip one:
#
#   proven   an earlier run verified this tree, so every job may be skipped
#   browser  `plan` found that no changed path reaches a browser
#   typings  `plan` found that no changed path reaches the framework typings
#
# Reads NEEDS, the gate's `needs` as JSON.
set -euo pipefail

skipped=$(jq -r '
  if .proven.outputs.proven == "true" then empty
  else to_entries[]
    | select(.value.result == "skipped")
    | .key
  end' <<< "$NEEDS")
decided=$(jq -r '.plan.outputs // {} | to_entries[] | select(.value == "false") | .key' <<< "$NEEDS")

status=0
for job in $skipped; do
  case "$job" in
    browser | typings) if grep -qx "$job" <<< "$decided"; then continue; fi ;;
  esac
  echo "::error::The $job job was skipped, and nothing decided that it could be."
  status=1
done
exit $status
