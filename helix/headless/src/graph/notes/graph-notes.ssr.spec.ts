import { expect, test } from 'bun:test'
import { hasPart, hostAttributes, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

/* The server cannot see the Graph by its id, so it sends the box and no list. */
test('the server draws an empty panel', () => {
  const markup = ssr(html`<helix-headless-graph-notes for="g"></helix-headless-graph-notes>`)
  expect(hasPart(markup, 'panel')).toBe(true)
  expect(hasPart(markup, 'search')).toBe(false)
  expect(hostAttributes(markup, 'helix-headless-graph-notes')).toEqual(['for'])
})
