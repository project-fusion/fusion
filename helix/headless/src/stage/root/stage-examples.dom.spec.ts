import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, registerDom } from '@fusion.dev/helix-testing/dom'
import preview from '../.examples/preview.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../checkbox/index.js')
  await import('../../icon/index.js')
  await import('../../icon-button/index.js')
  await import('../../toolbar/index.js')
})

/* Browser only: the example's stylesheet lays the stage out. */
const run = hasLayout() ? test : (): void => {}

describe('the preview example', () => {
  run(
    'docks the tools at the top, Layers at the start, and the status line at the foot',
    async () => {
      await example(preview)
      await idle()
      const stage = document.querySelector('helix-headless-stage') as HTMLElement & {
        insets: { bottom: number; start: number; top: number }
      }
      expect(stage.insets.top).toBeGreaterThan(0)
      expect(stage.insets.start).toBeGreaterThan(0)
      expect(stage.insets.bottom).toBeGreaterThan(0)
    },
  )
})
