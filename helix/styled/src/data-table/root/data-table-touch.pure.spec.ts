import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/* On a touch screen a Data Table row a person can act on reaches the 44 target,
   as a List row does (row 706); a read-only row keeps the control height, and
   every row does under a mouse. Held here as written, since the specs that lay
   out run in a browser that cannot be given a coarse pointer. */

/* A family written once in `helix/neutral` draws a generated sheet beside its element. */
const read = (path: string): string =>
  readFileSync(
    ((at) => (existsSync(at) ? at : at.replace(/\.css$/, '.generated.css')))(
      join(import.meta.dir, '../..', path),
    ),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')

const sheet = read('data-table/root/data-table-root.css')
const coarse = sheet.slice(sheet.indexOf('@media (pointer: coarse)'))
const rule = coarse.slice(0, coarse.indexOf('}'))

describe('a Data Table row on a touch screen', () => {
  test('reaches the target when it has a grip, a checkbox, a row link, or a link or button', () => {
    for (const selector of [
      '[part~="row"]:has(> [part="row-grip"]) > *',
      ':host([selectable]) [part~="row"] > *',
      ':host([row-link]) [part~="row"] > *',
      '[part~="row"]:has(a[href], button) > *',
    ]) {
      expect(rule).toContain(selector)
    }
    expect(rule).toContain('min-block-size: var(--helix-size-target)')
  })

  test('leaves a read-only row out', () => {
    expect(rule).not.toMatch(/(^|, )\[part~="row"\] > \*/)
  })
})
