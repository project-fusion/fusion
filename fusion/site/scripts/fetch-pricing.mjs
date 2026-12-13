/**
 * Copies Fusion's price table into the site, from the one place it is written.
 *
 * `platform/billing/pricing.json` in the private products repository is
 * written by `fusion-control billing pricing` from the table the control plane
 * bills with, and a test there fails when the two differ. The pricing page
 * reads the copy this writes, so a price changes on the page when this is run
 * and the result is committed, never by editing the copy:
 *
 * ```
 * bun scripts/fetch-pricing.mjs
 * ```
 *
 * It reads the file through `gh`, which needs access to
 * `project-fusion/products`. The file holds no Stripe ids or secrets.
 */
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'content',
  'pricing',
  'pricing.json',
)

const text = execFileSync(
  'gh',
  [
    'api',
    '-H',
    'Accept: application/vnd.github.raw',
    'repos/project-fusion/products/contents/platform/billing/pricing.json',
  ],
  { encoding: 'utf8' },
)

const table = JSON.parse(text)
if (!Array.isArray(table.plans) || table.plans.length === 0) {
  console.error('pricing: the table has no plans, so nothing was written')
  process.exit(1)
}

await writeFile(OUT, text.endsWith('\n') ? text : `${text}\n`)
console.log(`pricing: ${table.plans.length} plans written to content/pricing/pricing.json`)
