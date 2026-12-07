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
      '--helix-material-press-highlight: inset 0 0 0 0 transparent',
      '--helix-material-thumb-backdrop: none',
      '--helix-material-thumb-through: 0%',
      '--helix-material-rim-light: transparent',
    ]) {
      expect(body.replace(/\s+/g, ' ')).toContain(token)
    }
  })
})

describe('liquid glass', () => {
  const liquid = (): string => {
    const match = base.match(/\[data-glass="liquid"\]\s*\{([^}]*)\}/)
    if (!match) {
      throw new Error('no liquid recipe in base.css')
    }
    return (match[1] ?? '').replace(/\s+/g, ' ')
  }

  test('lights a pressed edge and makes the sliding selection a lens', () => {
    const recipe = liquid()
    expect(recipe).toContain('--helix-material-press-highlight: inset')
    expect(recipe).toContain('--helix-material-thumb-through: 28%')
    expect(recipe).toContain('--helix-material-thumb-backdrop: blur(')
  })

  test('swells nothing where motion is reduced', () => {
    const reduced = [
      ...base.matchAll(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?\})\s*\}/g),
    ]
      .map((match) => match[1] ?? '')
      .join(' ')
    expect(reduced).toContain('--helix-material-press-scale: 1')
  })
})
