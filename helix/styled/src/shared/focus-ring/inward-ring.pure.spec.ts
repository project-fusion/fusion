import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * A row in a list draws its focus ring inward.
 *
 * A list, tree, menu or bar that scrolls clips whatever a row draws past its
 * own box, so an outward ring loses its sides: on December 11, 2026 a focused
 * `[data-navigation-item]` in a scrolling list of sections showed only its top
 * and bottom edges. Read from the sheets, because the offset a rule names is
 * the decision, and a row sliding back to the outward ring is the regression.
 */
const SRC = join(import.meta.dir, '..', '..')
/**
 * A family written as a neutral source has no hand-written sheet, only the one
 * `helix system stylesheets` generates beside it, which wraps a state in
 * `:where()`; that wrapper is unwrapped so one selector reads both.
 */
const read = (path: string): string => {
  const written = join(SRC, path)
  const sheet = existsSync(written) ? written : written.replace(/\.css$/, '.generated.css')
  return readFileSync(sheet, 'utf8').replace(/:where\((:focus-visible)\)/g, '$1')
}
const bare = (sheet: string): string => sheet.replace(/\/\*[\s\S]*?\*\//g, '')

/** The body of the first rule whose selector list holds `selector`. */
const bodyOf = (sheet: string, selector: string): string | undefined => {
  for (const match of bare(sheet).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (match[1] ?? '').replace(/\s+/g, ' ').trim()
    if (selectors.includes(selector)) {
      return match[2]
    }
  }
  return undefined
}

const INWARD = /outline-offset:\s*calc\(var\(--helix-size-focus-offset\)\s*\*\s*-1\)/

describe('the inward focus ring', () => {
  test('covers every light DOM row recipe that sits in a scrolling column', () => {
    const base = read('../../styles/src/base.css')
    const rule = bare(base)
      .replace(/\s+/g, ' ')
      .match(/:where\(([^)]*)\):focus-visible \{([^}]*)\}/g)
      ?.find((candidate) => INWARD.test(candidate))
    expect(rule).toBeDefined()
    for (const row of [
      '[data-navigation-item]',
      '[data-list-item]',
      'helix-navigation a',
      'helix-outline a',
    ]) {
      expect(rule).toContain(row)
    }
  })

  const ROWS: [sheet: string, selector: string][] = [
    ['menu/item/menu-item.css', '[part="item"]:focus-visible'],
    ['tree/item/tree-item.css', ':focus-visible'],
    ['tabs/tab/tab.css', ':focus-visible'],
    ['list/item/list-item.css', '[part~="row"]:focus-visible'],
    ['navigation/item/navigation-item.css', '[part="link"]:focus-visible'],
    ['navigation/root/navigation-root.css', '[part="more"]:focus-visible'],
    ['megamenu/item/megamenu-item.css', 'a[part="link"]:focus-visible'],
    ['drilldown/item/drilldown-item.css', ':focus-visible'],
    ['video-playlist/item/video-playlist-item.css', ':focus-visible'],
    ['combobox/root/combobox-root.css', '[part~="create"]:focus-visible'],
  ]

  test.each(ROWS)('%s draws its row ring inward', (sheet, selector) => {
    const css = read(sheet)
    const rings = [...bare(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
      ([, selectors, body]) =>
        (selectors ?? '').includes(selector) && /outline-offset/.test(body ?? ''),
    )
    expect(rings.length).toBeGreaterThan(0)
    expect(rings.some(([, , body]) => INWARD.test(body ?? ''))).toBe(true)
    expect(bodyOf(css, selector)).toBeDefined()
  })
})
