import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, registerDom } from '@fusion.dev/helix-testing/dom'
import map from '../.examples/map.html' with { type: 'text' }
import preview from '../.examples/preview.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../map/index.js')
  await import('../../tag/index.js')
  await import('../../text/index.js')
})

/* Browser only: the stage measures laid-out panels. */
const run = hasLayout() ? test : (): void => {}

interface Stage extends HTMLElement {
  insets: { bottom: number; start: number; top: number }
}

describe('the preview example', () => {
  run('the tools take the top, the layers the start, and the status line the foot', async () => {
    await example(preview)
    await idle()
    const stage = document.querySelector('helix-stage') as Stage
    expect(stage.insets.top).toBeGreaterThan(0)
    expect(stage.insets.start).toBeGreaterThan(0)
    expect(stage.insets.bottom).toBeGreaterThan(0)
  })
})

describe('the map example', () => {
  run("keeps the map's buttons in their own corner, which no panel takes", async () => {
    await example(map)
    await idle()
    const stage = document.querySelector('helix-stage') as Stage
    const controls = document
      .querySelector('helix-map')
      ?.shadowRoot?.querySelector('[part="controls"]')
      ?.getBoundingClientRect()
    const from = (controls?.top ?? 0) - stage.getBoundingClientRect().top
    expect(stage.insets.top).toBeGreaterThan(0)
    expect(from).toBeGreaterThan(0)
    expect(from).toBeLessThan(stage.insets.top)
  })
})
