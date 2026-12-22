#!/usr/bin/env bash
# What Vercel runs to install the workspace, and the `helix` binary with it.
#
# **The site's build writes every manifest, and a manifest is Rust's now.** It
# builds each helix package, each of those runs `analyze`, and `analyze` runs
# `helix manifest build`. That was `@custom-elements-manifest/analyzer` until
# it was replaced, which was JavaScript and ran anywhere bun did; the builder
# has no Rust toolchain and nothing else hands it a binary. GitHub's jobs get
# one from `.github/actions/helix`, restored from a cache Vercel cannot read,
# and turbo's remote cache is no use either: a preview starts building the
# moment a commit lands, before any job has put a manifest in it.
#
# **So it is compiled here, unless an earlier deploy compiled the same one.**
# Measured on the builder, 5 Dec 2026, the compile took 5m48s of a twelve
# minute deploy on the Standard machine, not the minute this once guessed, and
# Vercel bills build minutes. So the binary is kept in the build cache, keyed by
# every input cargo reads, and a deploy whose Rust is unchanged copies it rather
# than compiling. Of 312 consecutive deploys in November, 28 changed Rust.
#
# The binary lands in `target/debug/`, which is where
# `helix/cli/npm/bin.mjs` looks once it finds no `HELIX_BIN` and no cargo on
# the path: the build step runs in a fresh shell, and the toolchain this puts
# in `~/.cargo` is not on its path.
#
# `1.98` is the toolchain CI builds with, and the floor `rust-version` names.
set -euo pipefail

toolchain=1.98

# **What survives from one deploy to the next.** Vercel restores the build cache
# before this runs and saves it after the build, and the only part of it this
# repository can write to is `node_modules`, which is removed below. So the
# kept files live in `node_modules/.cache/fusion-vercel`, are moved aside for
# the removal and put back after the install, and are saved with the rest.
stash=node_modules/.cache/fusion-vercel
aside=$(mktemp -d)
if [ -d "$stash" ]; then
  mv "$stash" "$aside/stash"
fi

# **Every `node_modules` is removed before the install.** Vercel restores them
# from the previous deploy's build cache, and `bun install` adds what the
# lockfile lists without removing what it no longer lists. On October 8, 2026
# that kept five nested copies of `@lezer/highlight` 1.2.3 that `bun.lock` had
# dropped, and production shipped code samples with no colors.
# `fusion/site/scripts/check-highlight.mjs` fails the build on that tree.
rm -rf node_modules
find cortex fusion helix -type d -name node_modules -prune -exec rm -rf {} +

bun install

mkdir -p node_modules/.cache
if [ -d "$aside/stash" ]; then
  mv "$aside/stash" "$stash"
fi
mkdir -p "$stash/metrics"

# **The metrics memo is kept too.** `build-metrics` compresses every bundle at
# brotli 11 unless `.local/metrics/sizes.json` already holds its size, and on a
# fresh builder it holds nothing: measured at 294 seconds of the same deploy,
# `found 0 in the memo`. The directory is a link into the stash, so the memo the
# build writes is the one the next deploy reads. A memo from another engine is
# discarded by the script itself, so a stale one costs time and nothing else.
mkdir -p .local
rm -rf .local/metrics
ln -s "$PWD/$stash/metrics" .local/metrics

# **The key is every input of the binary, as git sees it.** The workspace
# manifest and lockfile, each crate's directory whole, every file a crate
# includes from outside itself (`helix-theme` reads two from `helix/styles`), the
# plugin interfaces `bindgen!` reads as it compiles (`fusion/plugins/wit`),
# this script, which holds the command line, and the toolchain. A whole
# directory is more than cargo reads, which only costs a compile. Anything git
# cannot answer compiles.
rust_inputs() {
  local manifests includes manifest hit file path
  echo "toolchain $toolchain"
  git rev-parse HEAD:Cargo.toml HEAD:Cargo.lock HEAD:fusion/site/scripts/vercel-install.sh HEAD:fusion/plugins/wit || return 1
  # `*` crosses directories in a pathspec, so this is every crate but the root.
  manifests=$(git ls-files -- '*/Cargo.toml') || return 1
  while IFS= read -r manifest; do
    git rev-parse "HEAD:$(dirname "$manifest")" || return 1
  done <<<"$manifests"
  # `git grep` exits 1 for no match, which is an answer, and above 1 for none.
  includes=$(git grep -oE 'include_(str|bytes)!\("[^"]+"\)' -- '*.rs') || [ $? -eq 1 ] || return 1
  while IFS= read -r hit; do
    [ -n "$hit" ] || continue
    file=${hit%%:*}
    path=${hit#*\(\"}
    path=${path%\"\)}
    git -C "$(dirname "$file")" rev-parse "HEAD:./$path" || return 1
  done <<<"$includes"
}
key=""
if inputs=$(rust_inputs); then
  key=$(sha256sum <<<"$inputs" | cut -c1-16)
fi
kept="$stash/helix-$key"

if [ -n "$key" ] && [ -x "$kept" ]; then
  mkdir -p target/debug
  cp "$kept" target/debug/helix
  echo "helix: reusing the binary built from the same Rust ($key)."
  exit 0
fi

# **The toolchain is asked for by version, not accepted because one is there.**
# The builder carries a rustc of its own, 1.92 when this was written, and the
# first version of this script used whatever `cargo` it found: that cleared a
# floor of 1.90 by luck and failed the day the floor moved to 1.96, with
# `rustc 1.92.0 is not supported`. So rustup installs the pinned one beside
# whatever is there, and the build names it.
if ! command -v rustup >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 --retry 5 --silent --show-error --fail https://sh.rustup.rs \
    | RUSTUP_INIT_SKIP_PATH_CHECK=yes sh -s -- -y --profile minimal --default-toolchain none --no-modify-path
fi
# shellcheck source=/dev/null
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
rustup toolchain install "$toolchain" --profile minimal

cargo +"$toolchain" build -p fusion-helix-cli --locked

# One binary kept, the latest: a cache is saved per branch, so an older one is
# only ever the one this replaced.
if [ -n "$key" ]; then
  rm -f "$stash"/helix-*
  cp target/debug/helix "$kept"
  echo "helix: built and kept for the next deploy ($key)."
fi
