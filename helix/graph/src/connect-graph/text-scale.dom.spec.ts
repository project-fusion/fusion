import '@fusion.dev/helix-testing/dom/register'
import { expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { textScaleFrom } from './looks.js'

registerDom()

test('the names are as large against 12 pixels as the theme’s smallest text, and as they come on a page with no theme', () => {
  const frame = document.createElement('div')
  document.body.append(frame)
  expect(textScaleFrom(frame)).toBe(1)
  frame.style.setProperty('--helix-text-xs', '15px')
  expect(textScaleFrom(frame)).toBe(1.25)
  expect(frame.childElementCount).toBe(0)
  frame.remove()
})
