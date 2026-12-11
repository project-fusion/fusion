import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import {
  hasLayout,
  nextFrame,
  part,
  registerDom,
  settle,
  type Updatable,
} from '@fusion.dev/helix-testing/dom'

/**
 * A bar chart moved on the page measures its axis again.
 *
 * React moves a chart during hydration: after its first render and before
 * the `ResizeObserver` watching its names has reported. A reconnected host
 * does not update, so a chart that watched its axis only after an update
 * kept the unmeasured one, all 25 months drawn and each cut to its first
 * letter.
 */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/** Twenty-five months, October 2024 to October 2026, each named by a `<time>`. */
const MONTHS = Array.from({ length: 25 }, (_, place) => {
  const when = new Date(Date.UTC(2024, 9 + place, 1))
  const month = `${when.getUTCFullYear()}-${String(when.getUTCMonth() + 1).padStart(2, '0')}`
  const name = when.toLocaleString('en-US', { month: 'short', timeZone: 'UTC', year: 'numeric' })
  return `<tr><th scope="row"><time datetime="${month}">${name}</time></th><td data-value="${place + 1}">${place + 1}</td></tr>`
}).join('')

const TABLE = `<table id="months">
  <thead><tr><th scope="col">Month</th><th scope="col">Requests</th></tr></thead>
  <tbody>${MONTHS}</tbody>
</table>`

/** A chart drawn once, then taken off the page and put back before anything measured it. */
const moved = async (): Promise<Updatable> => {
  document.body.innerHTML = `<div style="inline-size: 320px">${TABLE}<helix-bar-chart for="months"></helix-bar-chart></div>`
  const host = document.querySelector('helix-bar-chart') as Updatable
  await host.updateComplete
  const box = host.parentElement as HTMLElement
  host.remove()
  box.append(host)
  return host
}

const names = (host: Updatable): Element[] => [
  ...(part(host, 'labels')?.querySelectorAll('[part~="label"]') ?? []),
]

afterEach(() => {
  document.body.innerHTML = ''
})

describe('a bar chart moved on the page', () => {
  /* happy-dom has no layout to measure, so this asks only whether the axis
     is watched again. A browser below answers what the watching is for. */
  test('watches its axis again', async () => {
    const real = globalThis.ResizeObserver
    const watched = new Set<Element>()
    globalThis.ResizeObserver = class {
      private readonly mine = new Set<Element>()
      observe(target: Element): void {
        this.mine.add(target)
        watched.add(target)
      }
      unobserve(target: Element): void {
        this.mine.delete(target)
        watched.delete(target)
      }
      disconnect(): void {
        for (const target of this.mine) {
          watched.delete(target)
        }
        this.mine.clear()
      }
    } as unknown as typeof ResizeObserver
    try {
      const host = await moved()
      await settle(host)
      expect(watched.has(part(host, 'labels') as Element)).toBe(true)
    } finally {
      globalThis.ResizeObserver = real
    }
  })

  const browser = hasLayout() ? test : (): void => {}

  browser('draws the months that fit rather than all 25', async () => {
    const host = await moved()
    await nextFrame()
    await settle(host)
    const drawn = names(host).length
    expect(drawn).toBeGreaterThan(1)
    expect(drawn).toBeLessThan(25)
  })
})
