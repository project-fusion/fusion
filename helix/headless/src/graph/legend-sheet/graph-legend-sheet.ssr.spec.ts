import { describe, expect, test } from 'bun:test'
import { hasPart, hostAttributes, ssr, withoutStyles } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'
import './index.js'

describe('graph legend sheet server output', () => {
  test('serves back what was typed and nothing else', () => {
    expect(
      hostAttributes(
        ssr(
          html`<helix-headless-graph label="Notes" legend legend-presentation="sheet"></helix-headless-graph>`,
        ),
        'helix-headless-graph',
      ),
    ).toEqual(['label', 'legend', 'legend-presentation'])
  })

  test('a frame with no groups serves no scrim and no grip, having no legend panel', () => {
    const markup = withoutStyles(
      ssr(
        html`<helix-headless-graph label="Notes" legend legend-overflow="more" legend-presentation="sheet"></helix-headless-graph>`,
      ),
    )
    expect(hasPart(markup, 'more-panel')).toBe(false)
    expect(hasPart(markup, 'backdrop')).toBe(false)
  })
})
