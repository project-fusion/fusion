import { describe, expect, test } from 'bun:test'
import { rendered, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('price server output', () => {
  test('serves the price written, so it is read before any script', () => {
    const served = ssr(
      html`<helix-headless-price amount="28" compare-at="35" currency="USD" locale="en-US"></helix-headless-price>`,
    )
    const shown = rendered(served, 'helix-headless-price')
    expect(shown).toMatch(/part="amount".*\$28/s)
    expect(shown).toMatch(/<del part="compare">.*\$35/s)
  })
})
