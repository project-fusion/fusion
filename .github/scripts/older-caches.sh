#!/usr/bin/env bash
# Deletes each Cargo cache on `main` that a newer one of the same job replaced.
#
# A cache's name ends in a hash of the toolchain and one of the lockfile and
# the manifests, so a change to any of them saves another beside it. On
# December 26, 2026 the five `cortex` builds each had two, 2.9 GB where 1.5
# would do, and the repository was over the 10 GB it may keep. GitHub then
# evicts what was read longest ago, whether or not a job still wants it.
#
# Only `main`'s and only `rust-cache`'s: a job reads the newest one whose name
# starts as its own does, so an older one has no reader but a branch still on
# the old lockfile, which then restores the newest and compiles the difference.
set -euo pipefail

# `v0-rust-1.98-clippy-Linux-x64-<environment>-<lockfile>` is the job
# `clippy-Linux-x64`, whichever toolchain or lockfile it was saved for.
older=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/actions/caches?ref=refs/heads/main&per_page=100" | jq -r '
  [.[].actions_caches[]
    | select(.ref == "refs/heads/main")
    | (.key | capture("^v[0-9]+-rust-([0-9]+\\.[0-9]+-)?(?<job>.+)-[0-9a-f]{8}-[0-9a-f]{8}$")) as $name
    | {id, key, created_at, job: $name.job}]
  | group_by(.job)[] | sort_by(.created_at)[:-1][] | "\(.id) \(.key)"')

while read -r id key; do
  [ -z "$id" ] && continue
  echo "Deleting $key, since a newer cache of the same job is saved."
  gh api -X DELETE "repos/$GITHUB_REPOSITORY/actions/caches/$id"
done <<< "$older"
