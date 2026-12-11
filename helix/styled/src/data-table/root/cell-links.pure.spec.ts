import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* A link in a table cell reads as a Helix link, in Data Table and in Table.
   Data Table draws a column's `cell` in its own shadow root, where the page's
   rules stop, so a bare anchor there drew the browser's #0000ee (round 24, found
   on Cortex's test page); Table's slotted links kept their resting look under
   the pointer. Measured in Chrome with the change: ink at rest, a deeper ink
   and a 2px line on hover, in both modes, and the 2px focus ring. Held here as
   written, since the specs that lay out run without the page's link rules. */

const read = (path: string): string =>
  readFileSync(join(import.meta.dir, '../..', path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')

describe('a link in a table cell', () => {
  test('takes the link ink and line in a Data Table cell, at rest and on hover', () => {
    const sheet = read('data-table/root/data-table-root.generated.css')
    expect(sheet).toContain(
      '[part~="cell"] a:any-link:not([data-link]) { color: var(--helix-color-primary); text-decoration: underline;',
    )
    expect(sheet).toContain(
      '[part~="cell"] a:any-link:not([data-link]):hover { color: var(--helix-color-primary-hover); text-decoration-color: currentColor; text-decoration-thickness: 2px; }',
    )
  })

  test('answers the pointer in a Table cell', () => {
    expect(read('table/cell/table-cell.generated.css')).toContain(
      'slot:not([name])::slotted(a:not([data-link]):where(:hover)) { color: var(--helix-color-primary-hover); text-decoration-color: currentColor; text-decoration-thickness: 2px; }',
    )
  })
})
