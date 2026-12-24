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
const TIMING = '--helix-duration-normal: 0.2s; --helix-easing-accelerate: linear'

/** An open dialog, its opener with focus before it, and the panel inside. */
const opened = async (): Promise<{ host: Host; panel: HTMLDialogElement; opener: HTMLElement }> => {
  const host = (await mount(
    `<helix-dialog label="Rename" style="${TIMING}"><button autofocus>Save</button></helix-dialog>`,
  )) as Host
  const opener = document.createElement('button')
  document.body.append(opener)
  opener.focus()
  host.open = true
  await host.updateComplete
  await wait(350)
  return { host, opener, panel: host.shadowRoot?.querySelector('dialog') as HTMLDialogElement }
}

const opacity = (panel: Element, pseudo?: string): number =>
  Number(getComputedStyle(panel, pseudo).opacity)

describe('a dialog on its way out', () => {
  run('is closed at once, and fades with its backdrop after', async () => {
    const { host, opener, panel } = await opened()
    let closed = 0
    host.addEventListener('close', () => {
      closed += 1
    })
    host.open = false
    await host.updateComplete
    expect(panel.open).toBe(false)
    expect(document.activeElement).toBe(opener)
    await wait(80)
    expect(closed).toBe(1)
    expect(document.activeElement).toBe(opener)
    for (const pseudo of [undefined, '::backdrop']) {
      expect(opacity(panel, pseudo)).toBeGreaterThan(0)
      expect(opacity(panel, pseudo)).toBeLessThan(1)
    }
    await wait(300)
    expect(getComputedStyle(panel).display).toBe('none')
    expect(panel.hasAttribute('popover')).toBe(false)
    expect(closed).toBe(1)
    opener.remove()
  })

  run('opens again from where it was, with focus inside', async () => {
    const { host, opener, panel } = await opened()
    host.open = false
    await host.updateComplete
    await wait(80)
    host.open = true
    await host.updateComplete
    await wait(0)
    expect(panel.matches(':modal')).toBe(true)
    expect(opacity(panel)).toBeGreaterThan(0)
    await wait(350)
    expect(opacity(panel)).toBe(1)
    expect(host.contains(document.activeElement)).toBe(true)
    opener.remove()
  })
})
