/*
 * The pages that name a Helix release, which `version.mjs` writes with each one.
 *
 * Each pattern matches the number alone, by what stands in front of it, so a
 * sentence about an older version keeps the number it was written with.
 * `stamp-manifests.sh` names the same pages to commit them.
 */

/** Helix's GitHub Action, at a release's tag. */
const ACTION_TAG = /(?<=helix-v)\d+\.\d+\.\d+/g

/** Helix's files on jsDelivr, at a version. */
const CDN_ADDRESS =
  /(?<=https:\/\/cdn\.jsdelivr\.net\/npm\/@fusion\.dev\/helix(?:-styles)?@)\d+\.\d+\.\d+/g

export const RELEASE_DOCS = {
  'helix/cli/npm/visual/README.md': ACTION_TAG,
  'helix/docs/content/visual-testing.mdx': ACTION_TAG,
  'helix/docs/content/without-a-bundler.mdx': CDN_ADDRESS,
}

/** `source` with every release that `pattern` finds at `version`, or `undefined` where it finds none. */
export const stampRelease = (source, pattern, version) =>
  source.search(pattern) === -1 ? undefined : source.replaceAll(pattern, version)
