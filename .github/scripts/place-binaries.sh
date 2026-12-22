#!/usr/bin/env bash
# Puts each binary `binaries.yml` built where its platform package's `files`
# says, executable, with the licenses of the crates in it beside it, and refuses
# a platform package left without either.
#
# `download-artifact` gives each artifact a directory of its own, named for it,
# and the artifact is named for the domain and the platform: `helix-cli-linux-x64`
# holds the binary for `helix/cli/platforms/linux-x64`. The binary is named for
# the domain. The mode does not survive the upload, which is why the `chmod`;
# `publish.mjs` refuses a binary that is not executable, and this is what stops
# it getting that far.
#
#   .github/scripts/place-binaries.sh helix "$RUNNER_TEMP/binaries"
set -euo pipefail

domain=$1
from=$2
missing=()
notices=THIRD-PARTY-NOTICES.txt
unlicensed=()

for package in "$domain"/cli/platforms/*/; do
  platform=$(basename "$package")
  binary=$domain
  [ "${platform%%-*}" = win32 ] && binary=$domain.exe
  artifact="$from/$domain-cli-$platform"
  if [ ! -f "$artifact/$binary" ]; then
    missing+=("$platform")
    continue
  fi
  if [ ! -s "$artifact/$notices" ]; then
    unlicensed+=("$platform")
    continue
  fi
  cp "$artifact/$notices" "$package$notices"
  cp "$artifact/$binary" "$package$binary"
  chmod +x "$package$binary"
  echo "placed $package$binary"
done

if [ ${#missing[@]} -gt 0 ]; then
  echo "::error::No $domain binary arrived for ${missing[*]}. A platform package without one installs a command that runs nothing."
fi
if [ ${#unlicensed[@]} -gt 0 ]; then
  echo "::error::No $notices arrived for ${unlicensed[*]} of $domain. A binary ships with the license of every crate in it."
fi
[ ${#missing[@]} -eq 0 ] && [ ${#unlicensed[@]} -eq 0 ]
