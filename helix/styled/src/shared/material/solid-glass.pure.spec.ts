import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* Glass going solid for a reader who asks the system for it, read off the
   preferences the token layer writes after the tokens. A browser spec cannot
   emulate the media features, so the rule is held here as written. */

const uncommented = (name: string): string =>
  readFileSync(join(import.meta.dir, '../../../../styles/src', name), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
const base = uncommented('base.css')
const preferences = uncommented('_preferences.css')

/** The body of the one `@media` block that sets the backdrop to `none`. */
const solid = (): { body: string; query: string } => {
  for (const match of preferences.matchAll(/@media([^{]+)\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g)) {
    const [, query = '', body = ''] = match
    if (/--helix-material-backdrop:\s*none/.test(body)) {
      return { body, query: query.trim() }
    }
  }
  throw new Error('no block in _preferences.css sets the backdrop to none')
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
      '--helix-material-press-highlight: inset 0 0 0 0 transparent',
      '--helix-material-panel: var(--helix-color-surface-overlay)',
      '--helix-material-translucent: var(--helix-color-surface-overlay)',
      '--helix-material-translucent-strong: var(--helix-color-surface-overlay)',
    ]) {
      expect(body.replace(/\s+/g, ' ')).toContain(token)
    }
  })
})

const modes = readFileSync(
  join(import.meta.dir, '../../../../styles/src/_modes.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

/** The declarations of the surface rule a selector list ends in, folded to one line. */
const surface = (last: string): string => {
  const at = modes.indexOf(`${last} {`)
  if (at === -1) {
    throw new Error(`no surface rule for ${last} in _modes.css`)
  }
  const body = modes.slice(at, modes.indexOf('}', at))
  return body.replace(/\s+/g, ' ')
}

describe('one glass', () => {
  test('glass and clear turn the glass thumb on for what they hold', () => {
    for (const last of ['[data-material="glass"]', '[data-material="clear"]']) {
      const body = surface(last)
      expect(body).toContain('--helix-material-thumb-through: 28%')
      expect(body).toContain('--helix-material-thumb-backdrop: blur(')
      expect(body).toContain('--helix-material-thumb-scale: var(--helix-material-press-scale)')
    }
  })

  test('frosted stays matte, even inside glass', () => {
    const body = surface('[data-material="frosted"]')
    expect(body).toContain('--helix-material-thumb-through: 0%')
    expect(body).toContain('--helix-material-thumb-backdrop: none')
    expect(body).toContain('--helix-material-thumb-scale: 1')
  })

  test('the thumb a surface turns on goes solid with the surface', () => {
    const blocks = [...preferences.matchAll(/@media([^{]+)\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g)]
    const thumb = blocks.find(
      ([, , body = '']) =>
        body.includes('[data-material="glass"]') &&
        body.includes('--helix-material-thumb-through: 0%'),
    )
    expect(thumb?.[1]).toContain('(prefers-reduced-transparency: reduce)')
    expect(thumb?.[2]).toContain('--helix-material-thumb-backdrop: none')
  })

  test('swells nothing where motion is reduced', () => {
    const reduced = [
      ...preferences.matchAll(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?\})\s*\}/g),
    ]
      .map((match) => match[1] ?? '')
      .join(' ')
    expect(reduced).toContain('--helix-material-press-scale: 1')
  })

  test('leaves no liquid recipe', () => {
    expect(base).not.toContain('[data-glass="liquid"]')
  })
})
