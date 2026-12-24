import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* Browser only: happy-dom runs no transitions and has no top layer. */
const run = hasLayout() ? test : (): void => {}

type Host = HTMLElement & { open: boolean; updateComplete: Promise<unknown> }

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const TIMING = '--helix-duration-fast: 0.2s; --helix-easing-accelerate: linear'

describe('a popover on its way out', () => {
  const opened = async (): Promise<{ host: Host; panel: HTMLElement }> => {
    const host = (await mount(
      `<helix-popover label="Notes" style="${TIMING}"><button slot="trigger">Notes</button><p>Words</p></helix-popover>`,
    )) as Host
    host.open = true
    await host.updateComplete
    await wait(350)
    return { host, panel: host.shadowRoot?.querySelector('[part="surface"]') as HTMLElement }
  }

  run('fades, and is then hidden', async () => {
    const { host, panel } = await opened()
    host.open = false
    await host.updateComplete
    await wait(80)
    const shown = Number(getComputedStyle(panel).opacity)
    expect(shown).toBeGreaterThan(0)
    expect(shown).toBeLessThan(1)
    await wait(300)
    expect(panel.matches(':popover-open')).toBe(false)
    expect(getComputedStyle(panel).display).toBe('none')
  })

  run('opens again while it leaves, and stays', async () => {
    const { host, panel } = await opened()
    host.open = false
    await host.updateComplete
    await wait(80)
    host.open = true
    await host.updateComplete
    await wait(500)
    expect(panel.matches(':popover-open')).toBe(true)
    expect(getComputedStyle(panel).opacity).toBe('1')
  })
})
