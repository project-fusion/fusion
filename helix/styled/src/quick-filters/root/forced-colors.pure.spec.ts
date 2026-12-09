import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* Under forced colors every background becomes Canvas, so a chosen preset or
   segment drew exactly as the others did in Quick Filters, View Panel (which
   shows Quick Filters) and Table Export (round 23). Each now fills the chosen
   one with Highlight, as Toggle Group's thumb is. Held here as written, since
   the specs that lay out run in a browser not given forced colors. */

const read = (path: string): string =>
  readFileSync(join(import.meta.dir, '../..', path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')

const forced = (sheet: string): string =>
  sheet.slice(sheet.indexOf('@media (forced-colors: active)'))

describe('the chosen segment under forced colors', () => {
  test('is Highlight in Quick Filters', () => {
    expect(forced(read('quick-filters/root/quick-filters-root.css'))).toContain(
      '[part~="preset-pressed"] { background-color: Highlight; color: HighlightText; forced-color-adjust: none;',
    )
  })

  test('is Highlight in Table Export', () => {
    expect(forced(read('table-export/root/table-export-root.css'))).toContain(
      '[part~="choice-checked"]::part(item) { background-color: Highlight; color: HighlightText; forced-color-adjust: none;',
    )
  })
})
