import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, registerDom } from '@fusion.dev/helix-testing/dom'
import fromData from '../.examples/from-data.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* Browser only: happy-dom does not run a script inserted by script. */
const run = hasLayout() ? test : (): void => {}

describe('the from-data example', () => {
  run('draws one crumb for each entry, the last one as the current page', async () => {
    await example(fromData)
    await idle()
    const trail = document.getElementById('trail') as HTMLElement
    const crumbs = [...(trail.shadowRoot?.querySelectorAll('helix-breadcrumb') ?? [])]
    expect(crumbs.map((one) => one.textContent?.trim())).toEqual([
      'Home',
      'Projects',
      'Website redesign',
    ])
    expect(crumbs.map((one) => one.hasAttribute('href'))).toEqual([true, true, false])
  })
})
