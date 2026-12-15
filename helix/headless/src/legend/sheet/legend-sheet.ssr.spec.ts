import { describe, expect, test } from 'bun:test'
import { hasPart, hostAttributes, partTag, ssr, withoutStyles } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'
import './index.js'

describe('legend sheet server output', () => {
  test('a legend whose panel can open as a sheet serves its scrim as a closed popover, and its grip hidden', () => {
    const markup = withoutStyles(
      ssr(
        html`<helix-headless-legend overflow="more" presentation="sheet"></helix-headless-legend>`,
      ),
    )
    expect(hasPart(markup, 'backdrop')).toBe(true)
    expect(partTag(markup, 'backdrop')).toContain('popover="manual"')
    expect(partTag(markup, 'grip')).toContain('hidden')
    expect(partTag(markup, 'more-panel')).toContain('hidden')
  })

  test('serves back what was typed and nothing else', () => {
    expect(
      hostAttributes(
        ssr(
          html`<helix-headless-legend overflow="more" presentation="auto"></helix-headless-legend>`,
        ),
        'helix-headless-legend',
      ),
    ).toEqual(['overflow', 'presentation'])
  })

  test('a popover panel serves no scrim and no grip', () => {
    const markup = withoutStyles(
      ssr(html`<helix-headless-legend overflow="more"></helix-headless-legend>`),
    )
    expect(hasPart(markup, 'backdrop')).toBe(false)
    expect(hasPart(markup, 'grip')).toBe(false)
  })
})
