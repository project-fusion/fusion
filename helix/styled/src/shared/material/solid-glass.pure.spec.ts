import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* Glass going solid for a reader who asks the system for it, read off the base
   layer every page loads. A browser spec cannot emulate the media features, so
   the rule is held here as written. */

const base = readFileSync(join(import.meta.dir, '../../../../styles/src/base.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
)

/** The body of the one `@media` block that sets the backdrop to `none`. */
const solid = (): { body: string; query: string } => {
  for (const match of base.matchAll(/@media([^{]+)\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g)) {
    const [, query = '', body = ''] = match
    if (/--helix-material-backdrop:\s*none/.test(body)) {
      return { body, query: query.trim() }
    }
  }
  throw new Error('no block in base.css sets the backdrop to none')
}

describe('glass that goes solid', () => {
  test('does so for less transparency, more contrast, and forced colors', () => {
    const { query } = solid()
    expect(query).toContain('(prefers-reduced-transparency: reduce)')
    expect(query).toContain('(prefers-contrast: more)')
    expect(query).toContain('(forced-colors: active)')
  })

  test('drops the blur, the rim, and the lit edge, and fills with the overlay surface', () => {
    const { body } = solid()
    for (const token of [
      '--helix-material-backdrop: none',
      '--helix-material-rim: none',
      '--helix-material-rim-width: 0px',
      '--helix-material-highlight: inset 0 0 0 0 transparent',
      '--helix-material-panel: var(--helix-color-surface-overlay)',
      '--helix-material-translucent: var(--helix-color-surface-overlay)',
      '--helix-material-translucent-strong: var(--helix-color-surface-overlay)',
    ]) {
      expect(body.replace(/\s+/g, ' ')).toContain(token)
    }
  })
})
