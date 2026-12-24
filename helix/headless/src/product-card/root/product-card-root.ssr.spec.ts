import { describe, expect, test } from 'bun:test'
import { hostAttributes, rendered, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('product card server output', () => {
  const served = ssr(
    html`<helix-headless-product-card href="/map-tee" label="Map Tee"></helix-headless-product-card>`,
  )

  test('serves its link with the name in it, for a reader and a crawler with no script', () => {
    expect(rendered(served, 'helix-headless-product-card')).toMatch(
      /<a[^>]*href="\/map-tee"[^>]*>.*Map Tee.*<\/a>/s,
    )
  })

  test('the host carries nothing the page did not write', () => {
    expect(hostAttributes(served, 'helix-headless-product-card')).toEqual(['href', 'label'])
  })
})
