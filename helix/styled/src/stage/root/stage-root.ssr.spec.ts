import { describe, expect, test } from 'bun:test'
import { hostAttributes, partTag, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('styled stage server output', () => {
  test('serves the regions and the canvas, and the host carries only what the page wrote', () => {
    const markup = ssr(html`<helix-stage></helix-stage>`)
    expect(partTag(markup, 'canvas')).toContain('--stage-inset-top: 0px')
    expect(hostAttributes(markup, 'helix-stage')).toEqual([])
  })

  test('a glass panel serves its surface named', () => {
    const markup = ssr(html`<helix-stage-panel label="Key" material="glass"></helix-stage-panel>`)
    expect(partTag(markup, 'surface')).toContain('aria-label="Key"')
    expect(hostAttributes(markup, 'helix-stage-panel')).toEqual(['label', 'material'])
  })
})
