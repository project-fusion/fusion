/*
 * Hartley's download page, as data. **A draft**: nothing links to the page,
 * and it has no entry in the route registry, so the sitemap and `llms.txt`
 * leave it out. A build answers 404 at its address while `RELEASE` is unset.
 */

/** A release of Hartley the page offers. */
export interface Release {
  /** Where the license is published, which must answer before the page does. */
  license: string
  /** The version, as its tag names it after `hartley-v`. */
  version: string
}

/**
 * The release the page offers. Set it once a signed disk image is published
 * at `project-fusion/releases` and a lawyer has read the license.
 */
export const RELEASE: Release | undefined = undefined

/** What `next dev` shows while there is no release. Neither address answers. */
export const DRAFT: Release = { license: '/legal/hartley', version: '1.0.0' }

/** The disk image of `version`, as `hartley-release.yml` in `products` names it. */
export const diskImageOf = (version: string) =>
  `https://github.com/project-fusion/releases/releases/download/hartley-v${version}/hartley-${version}-darwin-aarch64.dmg`

export const DOWNLOAD = {
  /** The button. */
  action: 'Download for Mac',
  lede: 'Free for work and personal use, on macOS.',
  /** `minimumSystemVersion` in the desktop app's `tauri.conf.json`, and the one target it is built for. */
  needs: 'macOS 13.4 or later, on a Mac with Apple silicon.',
  title: 'Download Hartley',
}
