import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/**
 * The page a family's specs run on. A page keeps every custom element it was
 * ever given, so a second family there met the first one's classes: Menu
 * failed 24 of its specs after four other families, and none alone.
 */
beforeAll(async () => {
  registerDom()
  await import('./sandbox-specs.js')
})

afterEach(() => {
  document.body.innerHTML = ''
})

type Runner = Updatable & { family: string; run: () => void }

const runner = async (family: string): Promise<Runner> => {
  document.body.innerHTML = `<helix-sandbox-specs family="${family}" src="about:blank"></helix-sandbox-specs>`
  const host = document.querySelector('helix-sandbox-specs') as unknown as Runner
  await settle(host)
  return host
}

const frames = (): HTMLIFrameElement[] => [...document.querySelectorAll('iframe')]

/** Says `data` as the page in `frame` would, and lets the runner draw it. */
const says = async (host: Runner, frame: HTMLIFrameElement, data: unknown): Promise<void> => {
  const event = new MessageEvent('message', { data })
  Object.defineProperties(event, {
    origin: { value: new URL('about:blank').origin },
    source: { value: frame.contentWindow },
  })
  window.dispatchEvent(event)
  await settle(host)
}

const results = (family: string): unknown => ({
  duration: 1,
  family,
  results: [{ name: `${family} works`, passed: true, suite: [] }],
  type: 'helix-specs-results',
})

describe('the page a family’s specs run on', () => {
  test('is a new one for each family after the first', async () => {
    const host = await runner('tabs')
    const [first] = frames()
    await says(host, first as HTMLIFrameElement, { type: 'helix-specs-ready' })
    expect(frames().map((one) => one === first)).toEqual([true])

    await says(host, first as HTMLIFrameElement, results('tabs'))
    host.family = 'menu'
    await settle(host)
    const [second] = frames()
    expect(frames().map((one) => one === first)).toEqual([false])

    await says(host, second as HTMLIFrameElement, { type: 'helix-specs-ready' })
    await says(host, second as HTMLIFrameElement, results('menu'))
    expect(part(host, 'summary')?.textContent?.trim()).toBe('1 passed in 1ms')
  })

  test('is a new one when the same family runs again', async () => {
    const host = await runner('tabs')
    const [first] = frames()
    await says(host, first as HTMLIFrameElement, { type: 'helix-specs-ready' })
    await says(host, first as HTMLIFrameElement, results('tabs'))
    host.run()
    expect(frames().map((one) => one === first)).toEqual([false])
  })

  test('is the first one where the family changes before it is ready', async () => {
    const host = await runner('tabs')
    const [first] = frames()
    host.family = 'menu'
    await settle(host)
    expect(frames().map((one) => one === first)).toEqual([true])
  })
})
