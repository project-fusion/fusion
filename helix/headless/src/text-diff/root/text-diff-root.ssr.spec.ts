import { describe, expect, test } from 'bun:test'
import { hostAttributes, rendered, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('text diff server output', () => {
  const served = ssr(
    html`<helix-headless-text-diff from="Open on weekdays." to="Open every day."></helix-headless-text-diff>`,
  )

  test('serves the change drawn, so it is read before any script', () => {
    const shown = rendered(served, 'helix-headless-text-diff')
    expect(shown).toMatch(/<del part="removed">.*on weekdays/s)
    expect(shown).toMatch(/<ins part="added">.*every day/s)
  })

  test('the host carries nothing the page did not write', () => {
    expect(hostAttributes(served, 'helix-headless-text-diff')).toEqual(['from', 'to'])
  })
})
