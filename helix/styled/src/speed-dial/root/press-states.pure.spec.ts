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
    const sheet = read('speed-dial/root/speed-dial-root.generated.css')
    expect(sheet).toContain(
      '[part="trigger"]:where(:hover) { background-color: var(--speed-dial-background-color, var(--helix-color-primary-surface-hover));',
    )
    expect(sheet).toContain(
      '[part="trigger"]:where(:active) { background-color: var(--speed-dial-background-color, var(--helix-color-primary-surface-active));',
    )
  })

  test("Outline's link takes the press wash when held", () => {
    expect(read('outline/root/outline-root.generated.css')).toContain(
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

  test("Chat's retry and Selection Bar's Clear take the press wash when held", () => {
    expect(read('chat/message/chat-message.generated.css')).toContain(
      '[part="retry"]:where(:active) { background-color: var(--helix-color-press); }',
    )
    expect(read('selection-bar/root/selection-bar-root.css')).toContain(
      '[part="clear"]:active { background-color: var(--helix-color-press); }',
    )
  })

  test('an unchosen Quick Filters preset takes the press wash when held', () => {
    expect(read('quick-filters/root/quick-filters-root.css')).toContain(
      '[part~="preset"]:not([part~="preset-pressed"]):active { background-color: var(--helix-color-press); }',
    )
  })

  test("Column Manager's pin and grip answer the pointer and the press themselves", () => {
    const sheet = read('column-manager/root/column-manager-root.css')
    expect(sheet).toContain(
      '[part="grip"]:hover, [part~="pin"]:hover { color: var(--helix-color-foreground); }',
    )
    expect(sheet).toContain(
      '[part="grip"]:active, [part~="pin"]:active { background-color: var(--helix-color-press); }',
    )
  })
})
