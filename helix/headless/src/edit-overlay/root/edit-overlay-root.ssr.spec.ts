import { describe, expect, test } from 'bun:test'
import { hasPart, hostAttributes, partTag, rendered, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

const TAG = 'helix-headless-edit-overlay'

describe('edit overlay server output', () => {
  const served = ssr(html`<helix-headless-edit-overlay inset-top="56">
    <helix-headless-edit-overlay-outline
      value="hero"
      name="Hero"
      status="chosen"
      movable
      addable
      rects="0 0 1000 400"
    >
      <helix-headless-edit-overlay-tools slot="toolbar"></helix-headless-edit-overlay-tools>
    </helix-headless-edit-overlay-outline>
    <helix-headless-edit-overlay-outline
      scope="field"
      name="Title"
      status="hover"
      rects="100 120 600 48, 160 168 480 48"
    ></helix-headless-edit-overlay-outline>
    <helix-headless-edit-overlay-format-bar
      marks="bold italic"
      rect="200 300 120 20"
    ></helix-headless-edit-overlay-format-bar>
  </helix-headless-edit-overlay>`)

  test('serves the insertion line hidden, and no live region before a move', () => {
    expect(partTag(served, 'insertion')).toMatch(/hidden/)
    expect(hasPart(served, 'live')).toBe(false)
  })

  test('serves each outline where its boxes are, a field as their union', () => {
    expect(rendered(served, TAG)).toContain('--edit-overlay-outline-width:1000px')
    expect(rendered(served, TAG)).toContain('--edit-overlay-outline-x:100px')
    expect(rendered(served, TAG)).toContain('--edit-overlay-outline-height:96px')
  })

  test('serves the grip and the add button named for the block', () => {
    expect(rendered(served, TAG)).toMatch(/<button\s+part="tag"/)
    expect(rendered(served, TAG)).toContain('aria-label="Move Hero"')
    expect(rendered(served, TAG)).toContain('aria-label="Add a block after Hero"')
  })

  test('serves the tools and the bar as toolbars', () => {
    expect(rendered(served, TAG)).toContain('label="Block tools"')
    expect(rendered(served, TAG)).toContain('label="Format"')
    expect(rendered(served, TAG)).toContain('label="Bold"')
  })

  test('the host carries nothing the page did not write', () => {
    expect(hostAttributes(served, 'helix-headless-edit-overlay')).toEqual(['inset-top'])
  })
})
