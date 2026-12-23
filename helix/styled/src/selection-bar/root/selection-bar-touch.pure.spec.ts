import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

/* The browser that runs the specs has a mouse, so what the bar does under a
   finger is read from its sheet. Touch sets the words a step larger, and in the
   318 pixels a 390 pixel phone leaves the bar, the count, two actions and Clear
   no longer share a line. */
test('on touch the count takes its own line in a wider bar', () => {
  const css = readFileSync(new URL('./selection-bar-root.css', import.meta.url), 'utf8')
  const touch = css.slice(css.indexOf('@media (pointer: coarse)'))
  const wide = Number(/@container \(width < ([\d.]+)rem\)/.exec(touch)?.[1])
  expect(wide * 16).toBeGreaterThan(318)
  expect(touch).toMatch(/\[part="count"\] \{\s*flex-basis: 100%/)
})
