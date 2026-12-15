import { describe, expect, test } from 'bun:test'
import { hostAttributes, partTag, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('pane bar server output', () => {
  const served = ssr(html`<helix-pane-bar>Inbox<button slot="end">Filter</button></helix-pane-bar>`)

  test('serves both regions, so the bar has its layout before it upgrades', () => {
    expect(partTag(served, 'start')).toContain('part="start"')
    expect(partTag(served, 'end')).toContain('part="end"')
  })

  test('the host carries nothing the page did not write', () => {
    expect(hostAttributes(served, 'helix-pane-bar')).toEqual([])
  })
})
