import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/* The three pan-and-zoom families take keyboard focus on their region for the
   arrow keys, and draw one ring for it: the library's, inside the region. In
   round 19 Canvas had no rule and drew the browser's own `auto 1px` ring in
   the platform blue, beside Graph's and Map's 2px ink. */

const ring =
  '[part="region"]:where(:focus-visible) { outline: var(--helix-size-focus-ring) solid var(--helix-color-focus-ring); outline-offset: calc(var(--helix-size-focus-offset) * -1); }'

/* A family written once in `helix/neutral` draws a generated sheet beside its element. */
const read = (family: string): string =>
  readFileSync(
    ((path) => (existsSync(path) ? path : path.replace(/\.css$/, '.generated.css')))(
      join(import.meta.dir, '../..', family, 'root', `${family}-root.css`),
    ),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')

describe('the focus ring of a pan-and-zoom region', () => {
  for (const family of ['canvas', 'graph', 'map']) {
    test(`is the library's ring, inside the region, in ${family}`, () => {
      expect(read(family)).toContain(ring)
    })
  }
})
