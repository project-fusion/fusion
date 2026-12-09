import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* Held here as written, since the specs that lay out run in a browser that
   cannot be given a coarse pointer. */

const read = (path: string): string =>
  readFileSync(join(import.meta.dir, '../..', path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')

/* Column Manager's Reset press fits its header on a touch screen: at the control
   height the first row's pin press, drawn over it, took 4 of its 44 (round 23,
   measured 40 in Chrome; 44 with this rule, the pin still 44). */
describe('a Column Manager header on a touch screen', () => {
  test('is a List row pitch tall, so Reset presses the whole target', () => {
    const manager = read('column-manager/root/column-manager-root.css')
    const touch = manager.slice(manager.indexOf('@media (pointer: coarse)'))
    expect(touch).toContain(
      '[part="header"] { min-block-size: calc(var(--helix-size-target) + var(--helix-space-2xs))',
    )
  })
})
