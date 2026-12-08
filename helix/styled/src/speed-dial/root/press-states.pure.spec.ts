import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* Three controls that drew nothing new under a press, or under the pointer at
   all, in round 19, measured by pixel: Speed Dial's trigger (the same pixels at
   rest, hovered and held on a dark page), Outline's links (the hover held), and
   Table Export's segments (235 at all three in light). Held here as written;
   the measurements with the change are in the commit. */

const read = (path: string): string =>
  readFileSync(join(import.meta.dir, '../..', path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')

describe('a press that draws', () => {
  test("Speed Dial's trigger steps its fill under the pointer and held, as a solid Button does", () => {
    const sheet = read('speed-dial/root/speed-dial-root.css')
    expect(sheet).toContain(
      '[part="trigger"]:hover { background-color: var(--speed-dial-background-color, var(--helix-color-primary-surface-hover));',
    )
    expect(sheet).toContain(
      '[part="trigger"]:active { background-color: var(--speed-dial-background-color, var(--helix-color-primary-surface-active));',
    )
  })

  test("Outline's link takes the press wash when held", () => {
    expect(read('outline/root/outline-root.css')).toContain(
      '::slotted(a:active) { background-color: var(--helix-color-press); }',
    )
  })

  test("Table Export's unchosen segment takes Toggle Group's hover and press washes", () => {
    const sheet = read('table-export/root/table-export-root.css')
    const segment =
      ':is([part="columns"], [part="values"], [part="format"]) [part~="choice"]:not([part~="choice-checked"])::part(item)'
    expect(sheet).toContain(
      `${segment}:hover { background-color: var(--helix-color-hover-subtle); }`,
    )
    expect(sheet).toContain(`${segment}:active { background-color: var(--helix-color-press); }`)
  })
})
