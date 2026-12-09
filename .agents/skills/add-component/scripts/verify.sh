#!/usr/bin/env bash
# Verifies one Helix family, gate by gate, and exits 1 at the first that fails.
#
#   bash .agents/skills/add-component/scripts/verify.sh <family>
#
# Each gate is one CI runs too, scoped to the family where it can be, so the
# whole takes about two minutes with a warm cache. It never writes a tracked
# file: the pictures are `*.review-*.png`, which git ignores.
#
# `bun run helix` and `bun run fusion` build the Rust workspace first in a
# checkout. Set `HELIX_BIN` and `FUSION_BIN` to built binaries to skip that.
set -euo pipefail

family="${1:-}"
if [[ ! "$family" =~ ^[a-z][a-z0-9-]*$ ]]; then
  echo "verify: name the family, such as: verify.sh kbd" >&2
  exit 2
fi
cd "$(git rev-parse --show-toplevel)"

folders=()
for tier in headless styled; do
  if [[ -d "helix/$tier/src/$family" ]]; then
    folders+=("helix/$tier/src/$family")
  fi
done
if [[ ${#folders[@]} -eq 0 ]]; then
  echo "verify: no folder named $family in helix/headless/src or helix/styled/src" >&2
  exit 2
fi

gate() {
  printf '\n== verify: %s\n' "$1"
}

gate "every tier has its preview"
for folder in "${folders[@]}"; do
  for file in preview.html preview.tsx; do
    if [[ ! -f "$folder/.examples/$file" ]]; then
      echo "verify: $folder/.examples/$file is missing" >&2
      exit 1
    fi
  done
done

gate "the headless family has dom and ssr specs"
if [[ -d "helix/headless/src/$family" ]]; then
  for kind in dom ssr; do
    if [[ -z "$(find "helix/headless/src/$family" -name "*.$kind.spec.ts")" ]]; then
      echo "verify: helix/headless/src/$family has no *.$kind.spec.ts" >&2
      exit 1
    fi
  done
fi

gate "formatting and lint"
bunx biome ci "${folders[@]}" helix/headless/src/index.ts helix/styled/src/index.ts

gate "typecheck, both tiers"
bunx turbo run typecheck --filter=@fusion.dev/helix-headless --filter=@fusion.dev/helix

gate "specs"
for tier in headless styled; do
  if [[ ! -d "helix/$tier/src/$family" ]]; then
    continue
  fi
  (
    cd "helix/$tier"
    bun run element-events > /dev/null
    for kind in pure dom ssr; do
      specs=()
      while IFS= read -r spec; do
        specs+=("$spec")
      done < <(find "src/$family" -name "*.$kind.spec.ts" | sort)
      if [[ ${#specs[@]} -gt 0 ]]; then
        bun test --conditions helix-development "${specs[@]}"
      fi
    done
  )
done

gate "every helix component rule"
bun run check:cli:component

gate "prose: voice, dialect, dashes, tag order, references"
bun run fusion x prose check --only voice,dialect,dashes,tag-order,references

gate "pictures at 1440 and 390, light and dark, with the page checks"
FAMILY="$family" bun run visual:review

printf '\n== verify: passed. Open each of these pictures before you report:\n'
find ".local/visual-review/sources/$family" -name '*.review-*.png' | sort
