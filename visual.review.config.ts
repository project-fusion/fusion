/**
 * Pictures of one family's examples to look at while building it: 1440 and
 * 390 wide, light and dark, on any platform, with the page checks on.
 *
 *   FAMILY=kbd bun run visual:review
 *
 * **Nothing here is a baseline.** `visual.config.ts` takes and compares the
 * committed pictures on Linux in CI, and a laptop cannot retake them. These
 * shots carry a `review-` suffix, which `.gitignore` leaves out, and the
 * fingerprint, the links, and the report go to `.local/visual-review`.
 *
 * **One family is the whole set.** `helix visual` refuses a partial retake
 * without a fingerprint, so `FAMILY` narrows the sources, and a run over them
 * is whole and writes its own fingerprint. Each tier's sources read a folder
 * under `.local/visual-review/sources` that links that family alone, so the
 * entries are the ones CI pictures for it: the preview in both tiers, and the
 * material, focused and other named examples where the family has them.
 *
 * `update` takes the pictures and `test` holds the page checks to them:
 * clipped text, overlapping boxes, and contrast in light and dark. `aria` is
 * off, because an entry's snapshot is one committed file per example whatever
 * its shots are called, and an update here would rewrite it.
 */
import { mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Source } from '@fusion.dev/helix-cli/visual'
import { SOURCE } from '@fusion.dev/scripts/workspace'
import corpus from './visual.config.ts'

// biome-ignore lint/suspicious/noUndeclaredEnvVars: `helix visual` runs outside turbo, so no task's cache reads it.
const family = process.env.FAMILY
if (family === undefined || !/^[a-z][a-z0-9-]*$/.test(family)) {
  throw new Error('Name the family to picture: FAMILY=<slug> bun run visual:review')
}

/** A folder holding a link to the family's folder in one tier, and nothing else. */
const only = (tier: string): string => {
  const folder = join('.local/visual-review/sources', tier.replaceAll('/', '-'))
  rmSync(folder, { force: true, recursive: true })
  mkdirSync(folder, { recursive: true })
  symlinkSync(resolve(tier, family), join(folder, family))
  return folder
}
const roots = new Map([
  [SOURCE.headless, only(SOURCE.headless)],
  [SOURCE.styled, only(SOURCE.styled)],
])

export default defineConfig({
  ...corpus,
  aria: false,
  exceptions: [],
  fingerprint: '.local/visual-review/fingerprint.json',
  platform: 'any',
  report: '.local/visual-review/report',
  shard: undefined,
  shots: [
    { name: 'review-wide', scheme: 'light', width: 1440 },
    { name: 'review-wide-dark', scheme: 'dark', width: 1440 },
    { name: 'review-phone', scheme: 'light', width: 390 },
    { name: 'review-phone-dark', scheme: 'dark', width: 390 },
  ],
  sources: corpus.sources.flatMap((source: Source) =>
    source.kind === 'html' && roots.has(source.root)
      ? [{ ...source, root: roots.get(source.root) as string }]
      : [],
  ),
  timings: undefined,
})
