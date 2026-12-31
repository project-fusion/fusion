import { expect, test } from 'bun:test'
import { hasPart, hostAttributes, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

/* The server cannot see the Canvas by its id, so it sends no picture. */
test('the server draws no picture', () => {
  const markup = ssr(html`<helix-headless-canvas-minimap for="b"></helix-headless-canvas-minimap>`)
  expect(hasPart(markup, 'minimap')).toBe(false)
  expect(hostAttributes(markup, 'helix-headless-canvas-minimap')).toEqual(['for'])
})
