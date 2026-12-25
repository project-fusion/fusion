import { describe, expect, test } from 'bun:test'
import { hostAttributes, partTag, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('styled suggestions server output', () => {
  const markup = ssr(html`<helix-suggestions for="message" label="People"></helix-suggestions>`)

  test('serves the styled list, closed and named', () => {
    expect(partTag(markup, 'surface')).toContain('hidden')
    expect(partTag(markup, 'listbox')).toContain('<helix-listbox')
    expect(partTag(markup, 'listbox')).toContain('aria-label="People"')
  })

  test('the host carries only what the page wrote', () => {
    expect(hostAttributes(markup, 'helix-suggestions')).toEqual(['for', 'label'])
  })
})
