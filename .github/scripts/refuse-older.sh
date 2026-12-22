#!/usr/bin/env bash
# Refuses to promote a version older than the domain's last release.
#
# Promotion moves `latest`, records a release, and stamps `main`, so an old run
# started again would take all three back. The same version passes: a run that
# stopped partway through promotion finishes when it is run again.
#
# Reads: DOMAIN, VERSION, and the repository's tags.
set -euo pipefail

last=$(git tag --list "$DOMAIN-v*" --sort=-v:refname | sed -n 1p)
last=${last#"$DOMAIN-v"}
[ -n "$last" ] || exit 0

newest=$(printf '%s\n%s\n' "$last" "$VERSION" | sort -V | tail -1)
if [ "$newest" != "$VERSION" ]; then
  echo "::error::$DOMAIN $last is already released, and $VERSION is older. Promoting it would move \`latest\` back."
  exit 1
fi
