#!/usr/bin/env bash
# Vercel's ignored build step for tiles.fusion.dev: exit 0 skips the build, and
# exit 1 builds. Vercel runs it from this folder, the project's root directory.
#
# **The tile server builds only when what it deploys changed**: this folder,
# the root's `tsconfig` files, which its own extends, or the lockfile's line of
# a package it runs. Those are `aws4fetch` and `pmtiles`, and `fflate`, which
# `pmtiles` brings. A new import needs its package named in `PACKAGES`.
#
# **The rest of `bun.lock` and the root `package.json` do not count.** A
# release or another package's update changes them, and nearly every release
# built this server for that alone: $4.67 of its $4.97 from December 5 to 28,
# 2026.
#
# **The last built commit is fetched when Vercel's clone lacks it.** The clone
# holds ten commits, and a server that seldom builds is soon further back. A
# branch with no build yet is compared with `main`. The repository is public,
# so neither needs a key.
#
# **Anything uncertain builds**: production with no earlier build, a commit
# that cannot be fetched, or a diff that fails.
set -uo pipefail

readonly PACKAGES='aws4fetch|fflate|pmtiles'
readonly REPOSITORY='https://github.com/project-fusion/fusion.git'

base="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$base" ] && [ "${VERCEL_ENV:-}" = preview ]; then
  base=main
fi
if [ -z "$base" ]; then
  echo "Building: no earlier build to compare with."
  exit 1
fi

root="$(git rev-parse --show-toplevel)" || exit 1
if [ "$base" = main ] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  if ! git fetch --quiet --depth=1 "$REPOSITORY" "$base"; then
    echo "Building: ${base} could not be fetched."
    exit 1
  fi
  base="$(git rev-parse FETCH_HEAD)" || exit 1
fi

if ! changed="$(git -C "$root" diff --name-only "$base" HEAD -- fusion/tiles ':(glob)tsconfig*.json')"; then
  exit 1
fi
if [ -n "$changed" ]; then
  echo "Building: changed since ${base}:"
  echo "$changed"
  exit 1
fi

# The lockfile's lines that say which version of each package is installed.
locked() {
  git -C "$root" show "$1:bun.lock" | grep -E "^ +\"(.*/)?(${PACKAGES})\": \\["
}
if ! before="$(locked "$base")" || ! after="$(locked HEAD)"; then
  echo "Building: the lockfile could not be read."
  exit 1
fi
if [ "$before" != "$after" ]; then
  echo "Building: a package the server runs changed since ${base}."
  exit 1
fi

echo "Skipping: nothing the tile server deploys changed since ${base}."
exit 0
