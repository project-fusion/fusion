import { describe, expect, test } from 'bun:test'
import { hasPart, hostAttributes, partTag, ssr, withoutStyles } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'
import './index.js'

describe('menu sheet server output', () => {
  test('a menu that can open as a sheet serves its scrim as a closed popover, and its grip hidden', () => {
    /* The browser keeps a popover hidden until it is shown, so the scrim
       needs no `hidden` of its own. Which presentation the menu opens in is
       decided in the browser as it opens, so the server serves the grip
       hidden. */
    const markup = withoutStyles(
      ssr(html`<helix-headless-menu label="Document" presentation="sheet"></helix-headless-menu>`),
    )
    expect(hasPart(markup, 'backdrop')).toBe(true)
    expect(partTag(markup, 'backdrop')).toContain('popover="manual"')
    expect(partTag(markup, 'grip')).toContain('hidden')
    expect(partTag(markup, 'surface')).toContain('hidden')
  })

  test('serves back what was typed and nothing else', () => {
    expect(
      hostAttributes(
        ssr(html`<helix-headless-menu label="A" presentation="auto"></helix-headless-menu>`),
        'helix-headless-menu',
      ),
    ).toEqual(['label', 'presentation'])
  })

  test('a popover menu serves no scrim and no grip', () => {
    const markup = withoutStyles(ssr(html`<helix-headless-menu label="A"></helix-headless-menu>`))
    expect(hasPart(markup, 'backdrop')).toBe(false)
    expect(hasPart(markup, 'grip')).toBe(false)
  })
})
