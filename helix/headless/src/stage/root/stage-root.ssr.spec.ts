import { describe, expect, test } from 'bun:test'
import { hostAttributes, partTag, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('stage server output', () => {
  const markup = ssr(html`<helix-headless-stage presentation="auto"></helix-headless-stage>`)

  test('serves the regions docked and the canvas with no space taken', () => {
    expect(partTag(markup, 'top-start')).toContain('data-region="top-start"')
    expect(partTag(markup, 'canvas')).toContain('--stage-inset-top: 0px')
    expect(partTag(markup, 'sheet')).toBe('')
  })

  test('the host carries only what the page wrote', () => {
    expect(hostAttributes(markup, 'helix-headless-stage')).toEqual(['presentation'])
  })
})

describe('stage panel server output', () => {
  test('a named panel is a region landmark', () => {
    const markup = ssr(
      html`<helix-headless-stage-panel label="Layers"></helix-headless-stage-panel>`,
    )
    expect(partTag(markup, 'surface')).toContain('role="region"')
    expect(partTag(markup, 'surface')).toContain('aria-label="Layers"')
  })

  test('a panel with no name is not', () => {
    const markup = ssr(html`<helix-headless-stage-panel></helix-headless-stage-panel>`)
    expect(partTag(markup, 'surface')).not.toContain('role=')
  })
})
