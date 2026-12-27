#!/usr/bin/env bash
# Leaves in turbo's cache only what this job's runs read or wrote.
#
# A job that starts from `main`'s build holds that build and its own, and the
# next one would hold both and a third. Turbo writes a summary of each run
# under `TURBO_RUN_SUMMARY`, with the hash of every task, and each file of the
# cache starts with the hash it belongs to.
set -euo pipefail
cache=.turbo/cache
hashes=$(cat .turbo/runs/*.json | jq -r '.tasks[].hash' | sort -u)
if [ -z "$hashes" ]; then
  echo "trim-build: turbo's summaries name no task" >&2
  exit 1
fi
for file in "$cache"/*; do
  name=${file##*/}
  if ! grep -qx "${name:0:16}" <<< "$hashes"; then
    rm -r "$file"
  fi
done
echo "trim-build: kept $(find "$cache" -type f | wc -l | tr -d ' ') files, $(du -sm "$cache" | cut -f1) MB"
