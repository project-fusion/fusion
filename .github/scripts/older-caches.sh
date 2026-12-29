#!/usr/bin/env bash
# Deletes each build cache on `main` that a newer one of the same job replaced.
#
# A cache's name ends in a hash of the toolchain and one of the lockfile and
# the manifests, so a change to any of them saves another beside it. On
# December 26, 2026 the five `cortex` builds each had two, 2.9 GB where 1.5
# would do, and the repository was over the 10 GB it may keep. GitHub then
# evicts what was read longest ago, whether or not a job still wants it.
#
# Only `main`'s, and of `rust-cache`'s: a job reads the newest one whose name
# starts as its own does, so an older one has no reader but a branch still on
# the old lockfile, which then restores the newest and compiles the difference.
set -euo pipefail

# Two more kinds pile up the same way. A new `bun.lock` saves another copy of
# the site's build cache, and a job restores only the one of its own lockfile.
# A `cargo-progress-` entry is what a run that stopped short had compiled, so
# the newest is kept only until the job saves a whole cache after it.

# `v0-rust-1.98-clippy-Linux-x64-<environment>-<lockfile>` is the job
# `clippy-linux-x64`, whichever toolchain or lockfile it was saved for, and so
# is `cargo-progress-clippy-v0-rust-1.98-Linux-X64-<lockfile>-<run>-<attempt>`.
older=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/actions/caches?ref=refs/heads/main&per_page=100" | jq -r '
  [.[].actions_caches[]
    | select(.ref == "refs/heads/main")
    | (.key | capture("^v[0-9]+-rust-([0-9]+\\.[0-9]+-)?(?<job>.+)-[0-9a-f]{8}-[0-9a-f]{8}$")
        // capture("^cargo-(?<part>progress)-(?<name>.+)-v[0-9]+-rust-[0-9.]+-(?<runner>[^-]+-[^-]+)-[0-9a-f]{64}-[0-9]+-[0-9]+$")
        // capture("^(?<job>next-turbopack-[^-]+)-[0-9a-f]{64}$")) as $name
    | {id, key, created_at, whole: ($name.part == null),
       job: ($name.job // "\($name.name)-\($name.runner)" | ascii_downcase)}]
  | group_by(.job)[] | sort_by(.created_at)
  | (map(select(.whole)) | last | .created_at // "") as $whole
  | (map(select(.whole))[:-1][], (map(select(.whole | not)) | .[:-1][], (last | select(. and .created_at < $whole))))
  | "\(.id) \(.key)"')

while read -r id key; do
  [ -z "$id" ] && continue
  echo "Deleting $key, since a newer cache of the same job is saved."
  # Another run can have deleted it since.
  gh api -X DELETE "repos/$GITHUB_REPOSITORY/actions/caches/$id" ||
    echo "::notice::$key could not be deleted, so the next push to main tries again."
done <<< "$older"
