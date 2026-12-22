#!/usr/bin/env bash
# Tags the release and writes its notes.
#
# **Each subject is one line, as it was written.** The repository merges by
# rebase only, so every commit on `main` is a contributor's own and carries its
# own subject. The setting is the real invariant and it is not in this tree: the
# `Merge pull request` case below is for history from before it, and for the day
# merge commits are turned back on, where the subject carries the number and the
# body the title, and the two have to be put back together.
#
# **The first release states its size rather than listing it.** With no previous
# tag the range is the whole history: a release body nobody reads and close
# enough to GitHub's size limit to fail. Naming the count says what is not
# listed, where a `head -n` would read as a complete list that happened to be
# short.
#
# **Empty notes warn and do not fail.** This runs last because the tag is the
# record of a release that happened, so failing here would leave packages
# promoted with nothing recording it: the worst state of the three. A release can
# legitimately carry no commit under `$DOMAIN/` when a subject named the domain
# and the change was in `tooling/` or the root manifest, which belong to no
# domain path.
#
# Reads: DOMAIN, VERSION, SHA, SERVER_URL, REPOSITORY, GH_TOKEN.
set -euo pipefail

tag="$DOMAIN-v$VERSION"

# `helix-attempt-v*` does not match `helix-v*`, so a burnt number is not mistaken
# for the last release. Same distinction version computation reads, from the
# other side.
# **`sed -n 1p` and not `head -1`, which closes the pipe on `git` early.** Under
# `pipefail` a writer killed by SIGPIPE fails the step with 141, and it is a
# race: `git` writes the list in 4,096-byte buffers, and the day the Helix tags
# passed that (286 tags, 4,098 bytes, at `helix-v0.183.0` on October 8, 2026)
# every release stopped in its first step. `sed` reads it all.
# Without this release's own tag, which is there when a run that recorded it
# and then stopped is run again.
prev=$(git tag --list "$DOMAIN-v*" --sort=-v:refname | grep -vxF "$tag" | sed -n 1p || true)

notes() {
  git log --first-parent --format='%H' "$@" | while read -r commit; do
    subject=$(git log -1 --format='%s' "$commit")
    case "$subject" in
      'Merge pull request #'*)
        number=${subject#Merge pull request #}
        number=${number%% *}
        title=$(git log -1 --format='%b' "$commit" | sed -n '/./{p;q;}')
        printf -- '- %s (#%s)\n' "${title:-$subject}" "$number"
        ;;
      *) printf -- '- %s\n' "$subject" ;;
    esac
  done
}

if [ -n "$prev" ]; then
  notes "$prev..$SHA" -- "$DOMAIN/" > notes.md
else
  # Written only when there is something to count. Stating a count of zero left a
  # non-empty file, so the guard below could not see it and the body read
  # `0 commits` as though that were a result.
  count=$(git log --first-parent --oneline "$SHA" -- "$DOMAIN/" | wc -l | tr -d ' ')
  if [ "$count" -gt 0 ]; then
    printf 'First release. %s commits under `%s/` to here.\n' "$count" "$DOMAIN" > notes.md
  else
    : > notes.md
  fi
fi

if [ ! -s notes.md ]; then
  echo "::warning::No commit under $DOMAIN/ since ${prev:-the first commit}."
  echo "No change under \`$DOMAIN/\` in this release." > notes.md
fi

if [ -n "$prev" ]; then
  printf '\n[Compare with %s](%s/compare/%s...%s)\n' \
    "$prev" "$SERVER_URL/$REPOSITORY" "$prev" "$tag" >> notes.md
fi

if at=$(git rev-parse -q --verify "refs/tags/$tag^{commit}"); then
  if [ "$at" != "$SHA" ]; then
    echo "::error::$tag already names $at, and this release is $SHA."
    exit 1
  fi
else
  git tag "$tag" "$SHA"
  git push origin "$tag"
fi
if ! gh release view "$tag" >/dev/null 2>&1; then
  gh release create "$tag" --title "$tag" --notes-file notes.md
fi
