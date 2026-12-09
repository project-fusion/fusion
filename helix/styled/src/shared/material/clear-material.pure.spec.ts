import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* `clear`, read off the sheets every page loads: a dim that holds a white icon
   at 3:1 over a white picture, light ink, and an opaque dark ground where glass
   goes solid. A browser spec cannot emulate the media features, so the rules
   are held here as written. */

const styles = join(import.meta.dir, '../../../../styles/src')
const read = (name: string): string =>
  readFileSync(join(styles, name), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')

/** The body of the one `@media` block that sets the backdrop to `none`. */
const solid = (): string => {
  const preferences = readFileSync(join(styles, '_preferences.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
  for (const match of preferences.matchAll(/@media([^{]+)\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g)) {
    if (/--helix-material-backdrop:\s*none/.test(match[2] ?? '')) {
      return (match[2] ?? '').replace(/\s+/g, ' ')
    }
  }
  throw new Error('no block in _preferences.css sets the backdrop to none')
}

describe('the clear material', () => {
  test('dims 45% by default, the figure that holds 3:1 over white', () => {
    expect(readFileSync(join(styles, 'tokens.ts'), 'utf8')).toMatch(/'material-clear-dim',\s*'45%'/)
  })

  test('works its ground out from the dim on the surface, and sets light ink', () => {
    const modes = read('_modes.css')
    const rule = modes.slice(modes.indexOf('[material="clear"], [data-material="clear"] {'))
    expect(rule).toContain('var(--helix-material-clear-dim)')
    expect(rule).toContain('--helix-color-foreground: var(--_helix-clear-ink)')
    expect(rule).toContain('color-scheme: dark')
  })

  test('draws its light ink on a plain region, which inherits the page ink already worked out', () => {
    const base = read('base.css')
    const rule = base.slice(base.indexOf('[data-material="clear"] {'))
    expect(rule.slice(0, rule.indexOf('}'))).toContain('color: var(--helix-color-foreground)')
  })

  test('moves every tone most of the way to the light ink, as glass moves them toward its foreground', () => {
    const modes = read('_modes.css')
    const rule = modes.slice(modes.indexOf('[material="clear"], [data-material="clear"] {'))
    const block = rule.slice(0, rule.indexOf('}'))
    for (const tone of ['primary', 'danger', 'info', 'success', 'warning']) {
      expect(block).toContain(`--helix-color-${tone}: var(--_helix-clear-${tone})`)
      // However the formatter wraps it: the spaces inside the parentheses go.
      expect(modes.replace(/\( /g, '(').replace(/ \)/g, ')')).toContain(
        `--_helix-clear-${tone}: color-mix(in oklab, var(--_helix-clear-ink) 80%, var(--helix-color-${tone}))`,
      )
    }
  })

  test('goes opaque and drops its blur where glass goes solid', () => {
    const body = solid()
    expect(body).toContain('--helix-material-clear-dim: 100%')
    expect(body).toContain('--helix-material-clear-backdrop: none')
  })
  /* Round 21: on the host, clear's ink and scheme reached the trigger beside
     the panel, a white button on a light page at 1:1. */
  test('reaches a Menu, Popover or Tooltip through its surface, so the trigger keeps the page ink', () => {
    const modes = read('_modes.css')
    const rule = modes.slice(0, modes.indexOf('[data-material="clear"] {'))
    const list = rule.slice(rule.lastIndexOf(':where('))
    for (const host of ['helix-menu', 'helix-popover', 'helix-tooltip']) {
      expect(list).not.toContain(host)
    }
    const shared = readFileSync(join(import.meta.dir, 'clear.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    expect(shared).toContain(':host([material="clear"]) [part~="surface"]')
    expect(shared).toContain('--helix-color-foreground: var(--_helix-clear-ink)')
    expect(shared).toContain('color-scheme: dark')
    for (const family of ['menu', 'popover', 'tooltip']) {
      const source = readFileSync(
        join(import.meta.dir, `../../${family}/root/${family}-root.ts`),
        'utf8',
      )
      expect(source).toContain("from '../../shared/material/clear.css.js'")
    }
  })
})
