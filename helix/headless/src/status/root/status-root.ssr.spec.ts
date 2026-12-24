import { describe, expect, test } from 'bun:test'
import {
  hostAttributes,
  partTag,
  rendered,
  ssr,
  withoutStyles,
} from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('status server output', () => {
  test('serves the dot hidden beside its word', () => {
    const served = ssr(html`<helix-headless-status>Published</helix-headless-status>`)
    expect(partTag(served, 'mark')).toContain('aria-hidden="true"')
    expect(partTag(served, 'mark')).not.toContain('role=')
    expect(partTag(served, 'dot')).toContain('part="dot"')
  })

  /* The served mark is the hydrated one, since `label` alone decides. */
  test('serves a labeled dot as a named image', () => {
    const served = ssr(
      html`<helix-headless-status label="Needs attention"></helix-headless-status>`,
    )
    expect(partTag(served, 'mark')).toContain('role="img"')
    expect(partTag(served, 'mark')).toContain('aria-label="Needs attention"')
    expect(partTag(served, 'mark')).not.toContain('aria-hidden')
  })

  test('serves the ring only while it is running', () => {
    const still = withoutStyles(ssr(html`<helix-headless-status>Track</helix-headless-status>`))
    expect(rendered(still, 'helix-headless-status')).not.toContain('part="ring"')
    const running = withoutStyles(
      ssr(html`<helix-headless-status running>Recording</helix-headless-status>`),
    )
    expect(rendered(running, 'helix-headless-status')).toContain('part="ring"')
  })

  test('the host carries only what the page wrote', () => {
    const served = ssr(html`<helix-headless-status tone="info">In review</helix-headless-status>`)
    expect(hostAttributes(served, 'helix-headless-status')).toEqual(['tone'])
  })
})
