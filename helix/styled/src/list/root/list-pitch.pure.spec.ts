import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/* A rule between rows is part of the row's pitch, in a divided List and in an
   Accordion: the row gives the rule's pixel back, so the rows stay 32, 40 and
   48 apart beside a Tree. Drawn on top of the row, they ran 33, 41 and 49 in
   round 19, and an Accordion stood at 44 on a phone beside List and Tree at
   48. Measured in Chrome with the change: every pitch 32, 40 and 48 under a
   mouse and 48 on touch, the label within half a pixel of the row's center.
   Held here as written, since the specs that lay out run in a browser. */

/* A family written once in `helix/neutral` draws a generated sheet beside its element. */
const read = (path: string): string =>
  readFileSync(
    ((path) => (existsSync(path) ? path : path.replace(/\.css$/, '.generated.css')))(
      join(import.meta.dir, '../..', path),
    ),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')

describe('a divided List', () => {
  test('names its rule where it draws it', () => {
    expect(read('list/root/list-root.css')).toMatch(
      /:host\(:where\(\[divided\]\)\) ::slotted\(\*:where\(:not\(:first-child\)\)\) \{ --_list-rule: var\(--helix-border-thin\); border-block-start: var\(--helix-border-thin\)/,
    )
  })

  test('gives it back from the row, under a mouse and on touch, and from the top inset', () => {
    const item = read('list/item/list-item.css')
    expect(item).toContain(
      'min-block-size: calc(var(--helix-size-control) - var(--_list-rule, 0px))',
    )
    expect(item).toContain(
      'min-block-size: calc(var(--helix-size-target) + var(--helix-space-2xs) - var(--_list-rule, 0px))',
    )
    expect(item).toContain('calc(var(--helix-space-control) * 0.5 - var(--_list-rule, 0px))')
  })
})

describe('an Accordion', () => {
  test('names its seam where it draws it, and the trigger gives it back', () => {
    expect(read('accordion/root/accordion-root.css')).toContain(
      '--_accordion-rule: var(--helix-border-thin); border-block-start: var(--helix-border-thin)',
    )
    const item = read('accordion/item/accordion-item.css')
    expect(item).toContain(
      'min-block-size: calc(var(--helix-size-control) - var(--_accordion-rule, 0px))',
    )
  })

  test('reaches the List and Tree pitch on touch, the target and the hair a List row adds', () => {
    const item = read('accordion/item/accordion-item.css')
    const coarse = item.slice(item.indexOf('@media (pointer: coarse)'))
    expect(coarse).toContain(
      'max(var(--helix-size-control), calc(var(--helix-size-target) + var(--helix-space-2xs))) - var(--_accordion-rule, 0px)',
    )
  })
})
