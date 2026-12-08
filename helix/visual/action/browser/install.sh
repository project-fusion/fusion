#!/usr/bin/env bash
# Installs a browser's system packages, from the cache when it hit and from the
# mirror when it did not, then the browser: Chromium's headless shell, or
# WebKit when `BROWSER` names it. `action.yml` beside this
# and `helix/visual/action/action.yml` run it: a composite action resolves a local
# `uses:` against the caller's repository, so the two share a script and not a
# step. The reasoning is in `action.yml`.
#
#   PLAYWRIGHT  the command that runs Playwright's command line
#   IMAGE       the runner image, or empty off a GitHub-hosted runner
#   HIT         `true` when the system packages came from the cache
#   BROWSER     `chromium`, the default, or `webkit`
#   LIMIT       seconds for each of the two tries at the mirror, 240 by default
#
# Writes `save=true` on GITHUB_OUTPUT when it filled ~/.cache/playwright-deps
# afresh, on a miss or in place of a stale set, for the action to save.
set -euo pipefail
LIMIT=${LIMIT:-240}
RUNNER_TEMP=${RUNNER_TEMP:-$(mktemp -d)}
shopt -s nullglob

# What `playwright install` is told to fetch. Word splitting is wanted below.
case "${BROWSER:-chromium}" in
  chromium) WHAT='--only-shell chromium' ;;
  webkit) WHAT='webkit' ;;
  *)
    echo "::error::BROWSER is chromium or webkit, and was ${BROWSER}."
    exit 1
    ;;
esac

# **With no repository at all**, so every package comes from the files. apt
# fetches a package from a signed repository in preference to the same build in
# an unsigned local file, so with the image's lists in view it took 13 of 194
# cached WebKit packages from the cache and fetched the other 181, 136 MB, from
# the mirror. That was quick while the mirror was, and on December 7, 2026 the
# mirror served about 40 KB/s and four WebKit jobs reached their 15-minute
# limit inside this step. An empty source list leaves nothing to fetch, so the
# install cannot wait on the network.
#
# apt and not `dpkg -i`: apt orders the files by their dependencies, and `dpkg
# -i` takes them in name order, so a newer data package that breaks the library
# already on the image arrives before the library that replaces it, and dpkg
# refuses.
#
# Fails, rather than fetching, when the files do not install on their own: a
# cached set that lacks a package is stale, and the caller replaces it.
from_cache() {
  local files=(~/.cache/playwright-deps/*.deb)
  echo "${#files[@]} packages from the cache"
  [ "${#files[@]}" -gt 0 ] || return 1
  sudo apt-get install -y --no-install-recommends --allow-downgrades \
    -o Dir::Etc::SourceList=/dev/null \
    -o Dir::Etc::SourceParts=- \
    -o Dir::Cache::pkgcache= \
    -o Dir::Cache::srcpkgcache= \
    "${files[@]}"
}

# Tells the composite action to save the cache directory under a new key.
fresh() {
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    echo 'save=true' >> "$GITHUB_OUTPUT"
  fi
}

# `timeout` stops the runner, and `sudo` does not pass a signal from its own
# process group on to apt, so apt is stopped here. Until it exits it holds the
# dpkg lock, and the second attempt fails on the lock.
attempt() {
  # Word splitting is wanted: the command may be two words, `bunx playwright`.
  # shellcheck disable=SC2086
  timeout "$LIMIT" $PLAYWRIGHT install --with-deps $WHAT && return 0
  sudo pkill -x apt-get || true
  for _ in $(seq 20); do pgrep -x apt-get > /dev/null || break; sleep 1; done
  sudo pkill -9 -x apt-get || true
  sudo dpkg --configure -a || true
  return 1
}

from_mirror() {
  sudo tee /etc/apt/apt.conf.d/90-playwright-deps > /dev/null <<'CONF'
Acquire::Retries "3";
Acquire::http::Timeout "20";
Acquire::https::Timeout "20";
APT::Keep-Downloaded-Packages "true";
CONF
  sudo apt-get clean
  if ! attempt; then
    echo "::warning::The first mirror stalled or failed. Trying again without it."
    cat /etc/apt/apt-mirrors.txt || true
    if [ -f /etc/apt/apt-mirrors.txt ] && [ "$(wc -l < /etc/apt/apt-mirrors.txt)" -gt 1 ]; then
      sudo sed -i 1d /etc/apt/apt-mirrors.txt
    fi
    if ! attempt; then
      echo "::error::The Ubuntu mirror did not deliver the browser's system packages in two tries of ${LIMIT} seconds each. A slow mirror is usually over within the hour: run the job again."
      exit 1
    fi
  fi
  dpkg-query -W -f='${binary:Package} ${Version}\n' | sort > "$RUNNER_TEMP/packages-after"
  comm -13 "$RUNNER_TEMP/packages-before" "$RUNNER_TEMP/packages-after" > "$RUNNER_TEMP/packages-changed"
  local changed files=(/var/cache/apt/archives/*.deb)
  changed=$(wc -l < "$RUNNER_TEMP/packages-changed")
  echo "apt installed or upgraded $changed packages and kept ${#files[@]} files"
  if [ -z "${IMAGE:-}" ]; then
    return 0
  fi
  if [ "$changed" -ne "${#files[@]}" ]; then
    echo "::warning::apt kept ${#files[@]} files for $changed packages, so none are cached."
    return 0
  fi
  rm -rf ~/.cache/playwright-deps
  mkdir -p ~/.cache/playwright-deps
  cp "$RUNNER_TEMP/packages-changed" ~/.cache/playwright-deps/packages.txt
  if [ "${#files[@]}" -gt 0 ]; then
    cp "${files[@]}" ~/.cache/playwright-deps/
  fi
  fresh
}

# What the image holds, taken before anything is installed, so a cached set
# that half installed before it failed is not saved as though it were whole.
dpkg-query -W -f='${binary:Package} ${Version}\n' | sort > "$RUNNER_TEMP/packages-before"

if [ "${HIT:-}" = 'true' ]; then
  if ! from_cache; then
    echo "::warning::The cached system packages did not install on their own, so they are fetched from the mirror and the cache is replaced."
    sudo dpkg --configure -a || true
    from_mirror
  fi
else
  from_mirror
fi

# shellcheck disable=SC2086
$PLAYWRIGHT install $WHAT
