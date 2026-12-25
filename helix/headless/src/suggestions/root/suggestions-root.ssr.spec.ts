import { describe, expect, test } from 'bun:test'
import { hostAttributes, partTag, ssr, withoutStyles } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

const served = (
  markup = html`<helix-headless-suggestions for="message"></helix-headless-suggestions>`,
) => withoutStyles(ssr(markup))

describe('suggestions server output', () => {
  test('the list is served hidden, and named', () => {
    const markup = served()
    expect(partTag(markup, 'surface')).toContain('hidden')
    expect(partTag(markup, 'surface')).toContain('popover="manual"')
    expect(partTag(markup, 'listbox')).toContain('aria-label="Suggestions"')
  })

  test('open, the list is served shown, under the name the page gave', () => {
    const markup = served(
      html`<helix-headless-suggestions label="People" open></helix-headless-suggestions>`,
    )
    expect(partTag(markup, 'surface')).not.toContain('hidden')
    expect(partTag(markup, 'listbox')).toContain('aria-label="People"')
  })

  test('the host carries only what the page wrote', () => {
    expect(hostAttributes(served(), 'helix-headless-suggestions')).toEqual(['for'])
  })
})
