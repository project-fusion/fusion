#!/usr/bin/env bash
# Vercel's ignored build step: exit 0 skips the build, and exit 1 builds.
#
# **A preview is skipped when everything that changed since the branch last
# built is a visual baseline**: a picture or an accessibility snapshot under an
# `.examples` folder, or anything under `fusion/site/baselines`. Those commits
# are retakes. Each full build takes about seven and a half minutes, and the
# retakes were about a fifth of all previews. The site serves the styled
# tier's pictures, so a skipped preview shows the previous ones until the
# branch's next build.
#
# **So is one where everything that changed is under `.github/`**: workflows,
# actions and their scripts, which run on GitHub and never on the builder.
# Measured over November, 27 of 312 previews changed nothing the site reads,
# most of them CI and Dependabot's action bumps.
#
# **Anything uncertain builds**, once a pull request is open. Production always
# builds, so the site always matches `main`. A branch with no earlier build
# builds. So does one whose last built commit is not in Vercel's shallow clone.
#
# The bots' branches never get this far: `git.deploymentEnabled` in
# `vercel.json` turns off the retakes, the visual previews and Dependabot's.
set -uo pipefail

if [ "${VERCEL_ENV:-}" != "preview" ]; then
  exit 1
fi

# **A preview builds only for a branch with an open pull request.** Sessions
# push their branches many times before opening one, and every push built the
# site: 301 builds on 8 December 2026, about 25 CPU-minutes each (console plan
# 45, V1). Vercel leaves the pull request's number empty for a branch that has
# none. A branch that wants a preview opens a draft pull request and pushes.
if [ -z "${VERCEL_GIT_PULL_REQUEST_ID:-}" ]; then
  echo "Skipping: ${VERCEL_GIT_COMMIT_REF:-this branch} has no open pull request."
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

while IFS= read -r file; do
  case "$file" in
    fusion/site/baselines/*) ;;
    */.examples/*.png | */.examples/*.aria.yml) ;;
    .github/*) ;;
    *)
      echo "Building: $file changed since the last build."
      exit 1
      ;;
  esac
done <<<"$changed"

echo "Skipping: only visual baselines and CI changed since ${previous}."
exit 0
