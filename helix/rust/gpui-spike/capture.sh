#!/bin/sh
# Captures the gallery in light and dark mode into captures/, from a release
# build: `cargo build --release` first. Each run opens the window above the
# others, waits for its first frames, captures it, and closes it.
set -eu
cd "$(dirname "$0")"
mkdir -p captures
for mode in light dark; do
  ./target/release/helix-gpui-spike top "$mode" &
  pid=$!
  sleep 4
  id=$(swift window-id.swift)
  screencapture -x -o -l "$id" "captures/gpui-$mode.png"
  kill "$pid"
  wait "$pid" 2>/dev/null || true
done
