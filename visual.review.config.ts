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
 * **One family is the whole set, and every example is an entry.**
 * `helix visual` refuses a partial retake without a fingerprint, so `FAMILY`
 * narrows the sources, and a run over them is whole and writes its own
 * fingerprint. Each example gets a folder under `.local/visual-review/sources`
 * whose `.examples/preview.html` links the example, and whose `preview.css`
 * links its sheet, so a named example such as `sequence` is pictured too, as
 * `<tier>/<family>--<slug>`. The pictures land beside the links, never in the
 * tree.
 *
 * `update` takes the pictures and `test` holds the page checks to them:
 * clipped text, overlapping boxes, and contrast in light and dark. `aria` is
 * off, because an entry's snapshot is one committed file per example whatever
 * its shots are called, and an update here would rewrite it.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type HtmlSource } from '@fusion.dev/helix-cli/visual'
import { SOURCE } from '@fusion.dev/scripts/workspace'
import corpus from './visual.config.ts'

// biome-ignore lint/suspicious/noUndeclaredEnvVars: `helix visual` runs outside turbo, so no task's cache reads it.
const family = process.env.FAMILY
if (family === undefined || !/^[a-z][a-z0-9-]*$/.test(family)) {
  throw new Error('Name the family to picture: FAMILY=<slug> bun run visual:review')
}

/**
 * A folder of one entry for each of the family's examples in one tier: the
 * example linked as `preview.html`, and its sheet, where it has one, as
 * `preview.css`, which is the name `styles.css` resolves to.
 */
const examples = (tier: string): string => {
  /* Read twice in one run, by `update` and then by `test`, so the links are
     made again and the pictures `update` took beside them are kept. */
  const folder = join('.local/visual-review/sources', family, tier.replaceAll('/', '-'))
  mkdirSync(folder, { recursive: true })
  const from = resolve(tier, family, '.examples')
  const slugs = existsSync(from)
    ? readdirSync(from)
        .filter((file) => file.endsWith('.html'))
        .map((file) => file.slice(0, -'.html'.length))
    : []
  for (const slug of slugs) {
    const into = join(folder, `${family}--${slug}`, '.examples')
    mkdirSync(into, { recursive: true })
    rmSync(join(into, 'preview.html'), { force: true })
    rmSync(join(into, 'preview.css'), { force: true })
    symlinkSync(join(from, `${slug}.html`), join(into, 'preview.html'))
    if (existsSync(join(from, `${slug}.css`))) {
      symlinkSync(join(from, `${slug}.css`), join(into, 'preview.css'))
    }
  }
  return folder
}

/** The corpus source of one tier, reading the family's examples. */
const tier = (name: string, root: string): HtmlSource => {
  const found = corpus.sources.find(
    (source): source is HtmlSource => source.kind === 'html' && source.name === name,
  )
  if (found === undefined) {
    throw new Error(`visual.config.ts has no html source called ${name}`)
  }
  return { ...found, root: examples(root) }
}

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
  sources: [tier('headless', SOURCE.headless), tier('styled', SOURCE.styled)],
  timings: undefined,
})
