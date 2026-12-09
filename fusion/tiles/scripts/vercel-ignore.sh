#!/usr/bin/env bash
# Vercel's ignored build step for tiles.fusion.dev: exit 0 skips the build, and
# exit 1 builds. Vercel runs it from this folder, the project's root directory.
#
# **The tile server builds only when what it serves changed**: this folder,
# or the workspace's manifest and lockfile, which its install reads. Before
# this, every push to any branch of the repository started a tiles build: 305
# on 8 December 2026, most of them cancelled part way (console plan 45, V2).
#
# **Anything uncertain builds**: no earlier build, an earlier build Vercel's
# shallow clone does not hold, or a diff that fails.
set -uo pipefail

previous="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$previous" ] || ! git cat-file -e "${previous}^{commit}" 2>/dev/null; then
  exit 1
fi

root="$(git rev-parse --show-toplevel)" || exit 1
if ! changed="$(git -C "$root" diff --name-only "$previous" HEAD)"; then
  exit 1
fi

while IFS= read -r file; do
  case "$file" in
    fusion/tiles/* | package.json | bun.lock)
      echo "Building: $file changed since the last build."
      exit 1
      ;;
  esac
done <<<"$changed"

echo "Skipping: nothing the tile server reads changed since ${previous}."
exit 0
