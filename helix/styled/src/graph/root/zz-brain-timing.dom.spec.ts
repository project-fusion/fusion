import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, registerDom } from '@fusion.dev/helix-testing/dom'
import a from './brain-a.fixture.html' with { type: 'text' }
import b from './brain-b.fixture.html' with { type: 'text' }
import c from './brain-c.fixture.html' with { type: 'text' }
import d from './brain-d.fixture.html' with { type: 'text' }
import e from './brain-e.fixture.html' with { type: 'text' }
import f from './brain-f.fixture.html' with { type: 'text' }
import g from './brain-g.fixture.html' with { type: 'text' }
import h from './brain-h.fixture.html' with { type: 'text' }

/* Measurement only, on a scratch branch: never merged. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../stage/index.js')
})

const run = hasLayout() ? test : (): void => {}
const variants: Record<string, string> = {
  a_main: a,
  b_branch: b,
  c_noStage: c,
  d_noGlass: d,
  e_noLegend: e,
  f_noLiquid: f,
  g_noSignals: g,
  h_mainNoSignals: h,
}

describe('timing', () => {
  run(
    'every variant',
    async () => {
      const rows: string[] = []
      for (const round of [1, 2, 3]) {
        for (const [name, markup] of Object.entries(variants)) {
          const t0 = performance.now()
          await example(markup)
          const t1 = performance.now()
          await idle()
          const t2 = performance.now()
          rows.push(`${round} ${name} example=${Math.round(t1 - t0)} idle=${Math.round(t2 - t1)} total=${Math.round(t2 - t0)}`)
        }
      }
      expect(`TRACE\n${rows.join('\n')}`).toBe('')
    },
    600_000,
  )
})
