#!/usr/bin/env bash
# Vercel's ignored build step: exit 0 skips the build, and exit 1 builds.
#
# **A deploy is skipped when nothing the site build reads changed since the
# last build.** Previews and production follow the same path rules, and a
# preview has two more of its own, further down. Each path rule names a set of
# paths, and a deploy is skipped only when every changed file is in one of
# them.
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
# **Anything uncertain builds**: a branch or production with no earlier build,
# a last built commit that is not in Vercel's shallow clone, a diff git cannot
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

# **A preview builds only for a branch with an open pull request.** Sessions
# push their branches many times before opening one, and every push built the
# site: 301 builds on 8 December 2026, about 25 CPU-minutes each (console plan
# 45, V1). Vercel leaves the pull request's number empty for a branch that has
# none.
if [ "$VERCEL_ENV" = "preview" ] && [ -z "${VERCEL_GIT_PULL_REQUEST_ID:-}" ]; then
  echo "Skipping: ${VERCEL_GIT_COMMIT_REF:-this branch} has no open pull request."
  exit 0
fi

# **A draft pull request gets no preview, unless it carries the `preview`
# label.** Pictures of the site come from CI, and the owner rarely opens a
# preview: of 181 preview deploys on December 13, 2026, 73 were drafts. Vercel
# says nothing of a draft or a label, so this asks GitHub, which answers a
# public repository without a token. A pull request that is marked ready or
# labeled after its last push builds on the next push. When GitHub does not
# answer, which an unauthenticated limit of 60 requests an hour per address
# makes possible on a shared builder, the preview builds.
if [ "$VERCEL_ENV" = "preview" ]; then
  # shellcheck disable=SC2016 # JavaScript's own template literal.
  state=$(node --input-type=module -e '
    const [owner, repo, number] = process.argv.slice(1)
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls/${number}`, {
      headers: { accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) process.exit(1)
    const pull = await response.json()
    if (pull.labels.some((label) => label.name === "preview")) console.log("labeled")
    else console.log(pull.draft ? "draft" : "ready")
  ' "${VERCEL_GIT_REPO_OWNER:-}" "${VERCEL_GIT_REPO_SLUG:-}" "$VERCEL_GIT_PULL_REQUEST_ID" 2>/dev/null) || state=""
  if [ "$state" = "draft" ]; then
    echo "Skipping: pull request ${VERCEL_GIT_PULL_REQUEST_ID} is a draft without the preview label."
    exit 0
  fi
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
