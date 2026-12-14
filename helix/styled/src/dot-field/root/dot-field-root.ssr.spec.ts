import { describe, expect, test } from 'bun:test'
import { hostAttributes, partTag, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('dot field server output', () => {
  const served = ssr(html`<helix-dot-field><p>Ask anything</p></helix-dot-field>`)

  test('serves the field, hidden from screen readers', () => {
    expect(partTag(served, 'canvas')).toContain('aria-hidden="true"')
  })

  test('the host carries only the motion it reflects', () => {
    expect(hostAttributes(served, 'helix-dot-field')).toEqual(['motion'])
  })
})
