#!/usr/bin/env bash
# Deletes every build `main` keeps in the Actions cache but the newest.
#
# A run restores the newest and never an older one, and the repository's 10 GB
# is shared with the Cargo caches, which are slow to make again.
#
# Reads REPOSITORY, and PREFIX, which the key of every such build starts with.
set -euo pipefail
: "${PREFIX:?names the caches to look at}"
old=$(gh api "repos/$REPOSITORY/actions/caches?ref=refs/heads/main&key=$PREFIX&sort=created_at&direction=desc&per_page=100" \
  --jq '.actions_caches[1:][] | "\(.id) \(.key)"')
if [ -z "$old" ]; then
  echo "drop-old-builds: nothing older than the newest"
  exit 0
fi
while read -r id key; do
  # The API matches a key by its start. This is what holds if it ever does not.
  case "$key" in "$PREFIX"*) ;; *) echo "::error::$key is not a build"; exit 1 ;; esac
  # Another run can have deleted it since.
  if gh api --method DELETE "repos/$REPOSITORY/actions/caches/$id"; then
    echo "drop-old-builds: deleted $key"
  else
    echo "::notice::$key could not be deleted, so the next push to main tries again."
  fi
done <<< "$old"
