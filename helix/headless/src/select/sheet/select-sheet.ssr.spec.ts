import { describe, expect, test } from 'bun:test'
import { hasPart, hostAttributes, partTag, ssr, withoutStyles } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'
import './index.js'

describe('select sheet server output', () => {
  test('a select that can open as a sheet serves its backdrop as a closed popover, and its grip hidden', () => {
    const markup = withoutStyles(
      ssr(html`<helix-headless-select label="Fruit" presentation="sheet"></helix-headless-select>`),
    )
    expect(partTag(markup, 'backdrop')).toContain('popover="manual"')
    expect(partTag(markup, 'grip')).toContain('hidden')
    expect(partTag(markup, 'surface')).toContain('hidden')
  })

  test('serves back what was typed and nothing else', () => {
    expect(
      hostAttributes(
        ssr(html`<helix-headless-select label="A" presentation="auto"></helix-headless-select>`),
        'helix-headless-select',
      ),
    ).toEqual(['label', 'presentation'])
  })

  test('a popover select serves no backdrop and no grip', () => {
    const markup = withoutStyles(
      ssr(html`<helix-headless-select label="A"></helix-headless-select>`),
    )
    expect(hasPart(markup, 'backdrop')).toBe(false)
    expect(hasPart(markup, 'grip')).toBe(false)
  })
})
