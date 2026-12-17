#!/usr/bin/env bash
# Vercel's ignored build step: exit 0 skips the build, and exit 1 builds.
#
# **fusion.dev builds production alone: no previews** (the owner, December
# 17, 2026). Pictures of the site come from CI's visual check, and a preview
# cost about 25 CPU-minutes a push for pages nobody opened. Every preview is
# skipped before anything else runs; production, `main`, follows the rules
# below exactly as before. The workbench's previews, in project-fusion/products,
# are another project and stay as they are.
#
# **A production deploy is skipped when nothing the site build reads changed
# since the last build.** Each path rule names a set of paths, and a deploy is
# skipped only when every changed file is in one of them.
#
# **Visual baselines**: a picture or an accessibility snapshot under an
# `.examples` folder, or anything under `fusion/site/baselines`. Those commits
# are retakes. Each full build takes about seven and a half minutes, and the
# retakes were about a fifth of all previews. The site serves the styled
# tier's pictures, so a skipped deploy shows the previous ones until the next
# build.
#
# **CI**: everything under `.github/`. Workflows, actions and their scripts run
# on GitHub and never on the builder. Measured over November, 27 of 312
# previews changed nothing the site reads, most of them CI and Dependabot's
# action bumps.
#
# **Code the site build never reads**, listed in the case below. The build is
# `turbo run build --filter=@fusion.dev/site...` after the install compiles the
# `helix` binary, and what it reads is three things:
#
# - The packages turbo walks from the site, measured with `--dry=json` on
#   December 13, 2026: everything under `helix/` but `plugin` and
#   `create-app`, `cortex/docs`, `fusion/docs/insights`, `fusion/scripts` and
#   `fusion/site`.
# - The crates `fusion-helix-cli` depends on, which are `helix/cli`,
#   `helix/theme`, `helix/visual`, `fusion/rules` and `fusion/plugins`, and
#   the files they include. Cargo also reads every workspace member's
#   `Cargo.toml`, so a manifest anywhere builds.
# - The files the build's scripts open by path from the root. Searched on the
#   same day, none of them opens a path in the list below.
#
# The Cortex crates, the Fusion CLI and the tile server are in the list: the
# site documents them from `cortex/docs` and its own content, both of which
# build, and `cortex/docs`'s `samples`, the one script that reads the crates,
# is a check that never runs in the build.
#
# **A `package.json` or `bun.lock` builds, unless only versions changed.**
# `bun install` resolves every workspace together, so any other change to
# either can change what the build installs. A release's stamp commit changes
# nothing but `"version"` fields, and no step of the build reads the version
# of a package outside `helix/`. Under `helix/` it does: `helix manifest
# build` writes each package's version into its manifest, so a helix
# package's `package.json` always builds.
#
# On December 13, 2026, `main` got 57 production deploys, each about 25
# CPU-minutes, and every one built. 21 were stamp commits pushed on their own,
# 12 of them Cortex's. Replayed against these rules, with the last built commit
# within the 10 commits Vercel clones, 18 of the 57 skip: 12 Cortex stamps and
# 6 pushes that changed only Cortex's crates.
#
# **Production compares with the last commit it built.** Vercel's
# `VERCEL_GIT_PREVIOUS_SHA` is the last successful deploy of the branch, and a
# skipped one does not count, so the comparison always runs back to a commit
# the live site was built from. A skipped deploy leaves `/health` and the
# `fusion-commit` meta tag naming that commit.
#
# **Anything uncertain builds**: production with no earlier build, a last
# built commit that is not in Vercel's shallow clone, a diff git cannot
# answer, and an empty one. An environment other than `preview` and
# `production` always builds.
#
# The bots' branches never get this far: `git.deploymentEnabled` in
# `vercel.json` turns off the retakes, the visual previews and Dependabot's.
set -uo pipefail

case "${VERCEL_ENV:-}" in
  preview | production) ;;
  *) exit 1 ;;
esac

# **No previews.** A preview of any branch, with or without a pull request,
# draft or ready, is skipped here, so it never installs or builds.
if [ "$VERCEL_ENV" = "preview" ]; then
  echo "Skipping: fusion.dev builds production alone, and ${VERCEL_GIT_COMMIT_REF:-this branch} is a preview."
  exit 0
fi

previous="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$previous" ] || ! git cat-file -e "${previous}^{commit}" 2>/dev/null; then
  exit 1
fi

if ! changed="$(git diff --name-only "$previous" HEAD)"; then
  exit 1
fi
if [ -z "$changed" ]; then
  exit 1
fi

# Whether every line the diff changes in a file is a `"version"` field. No
# pipe: `pipefail` is on, and a `grep -q` that stops early fails the one
# writing to it.
version_only() {
  local diff line
  diff=$(git diff -U0 "$previous" HEAD -- "$1") || return 1
  while IFS= read -r line; do
    case "$line" in
      "+++ "* | "--- "*) ;;
      [+-]*)
        [[ "$line" =~ ^[+-][[:space:]]*\"version\":\ \"[^\"]*\",?$ ]] || return 1
        ;;
    esac
  done <<<"$diff"
}

while IFS= read -r file; do
  case "$file" in
    # `*` matches across `/` here, so this is every depth.
    helix/*/package.json)
      echo "Building: $file changed since the last build."
      exit 1
      ;;
    bun.lock | package.json | */package.json)
      if ! version_only "$file"; then
        echo "Building: $file changed since the last build."
        exit 1
      fi
      ;;
    Cargo.toml | */Cargo.toml)
      echo "Building: $file changed since the last build."
      exit 1
      ;;
    fusion/site/baselines/*) ;;
    */.examples/*.png | */.examples/*.aria.yml) ;;
    .github/*) ;;
    .agents/* | .claude/* | .claude-plugin/* | .cursor-plugin/* | .githooks/*) ;;
    AGENTS.md | CLAUDE.md) ;;
    cortex/docs/*)
      echo "Building: $file changed since the last build."
      exit 1
      ;;
    cortex/*) ;;
    fusion/cli/* | fusion/tiles/*) ;;
    helix/create-app/* | helix/plugin/*) ;;
    *)
      echo "Building: $file changed since the last build."
      exit 1
      ;;
  esac
done <<<"$changed"

echo "Skipping: nothing the site build reads changed since ${previous}."
exit 0
