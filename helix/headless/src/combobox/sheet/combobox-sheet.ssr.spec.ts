import { describe, expect, test } from 'bun:test'
import { hasPart, hostAttributes, partTag, ssr, withoutStyles } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'
import './index.js'

describe('combobox sheet server output', () => {
  test('a combobox that can open as a sheet serves its backdrop as a closed popover, and its grip hidden', () => {
    const markup = withoutStyles(
      ssr(
        html`<helix-headless-combobox label="Language" presentation="sheet"></helix-headless-combobox>`,
      ),
    )
    expect(partTag(markup, 'backdrop')).toContain('popover="manual"')
    expect(partTag(markup, 'grip')).toContain('hidden')
    expect(partTag(markup, 'surface')).toContain('hidden')
  })

  test('serves back what was typed and nothing else', () => {
    expect(
      hostAttributes(
        ssr(
          html`<helix-headless-combobox label="A" presentation="auto"></helix-headless-combobox>`,
        ),
        'helix-headless-combobox',
      ),
    ).toEqual(['label', 'presentation'])
  })

  test('a popover combobox serves no backdrop and no grip', () => {
    const markup = withoutStyles(
      ssr(html`<helix-headless-combobox label="A"></helix-headless-combobox>`),
    )
    expect(hasPart(markup, 'backdrop')).toBe(false)
    expect(hasPart(markup, 'grip')).toBe(false)
  })
})
