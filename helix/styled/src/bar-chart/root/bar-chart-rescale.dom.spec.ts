import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

/* A change of scale, frozen part way. Every claim is about a box in a frame,
   so these run in a browser alone. */

const geometry = hasLayout() ? test : (): void => {}

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../line-chart/index.js')
  await import('../../scatter-chart/index.js')
  await import('../../legend/index.js')
})

type Chart = HTMLElement & { updateComplete: Promise<unknown> }

/** `count` rows of a small reading, one across them and one about four times as large. */
const table = (count: number): string =>
  `<table id="range" data-hidden-visually><thead><tr><th>At</th><th>Across</th><th>Small</th><th>Large</th></tr></thead><tbody>${Array.from(
    { length: count },
    (_, at) =>
      `<tr><th>p${at}</th><td>${at}</td><td>${1000 + ((at * 700) % 3100)}</td><td>${9000 + ((at * 3100) % 9400)}</td></tr>`,
  ).join('')}</tbody></table>`

/** The chart as its series `hidden` leaves or comes back, with every transition held at its start. */
const changing = async (
  markup: string,
  rows: number,
  hidden: string,
): Promise<{ at: (ms: number) => void; host: Chart }> => {
  await mount(
    `<div style="inline-size: 360px">${table(rows)}${markup}<helix-legend entries="measures" for="range"></helix-legend></div>`,
  )
  const host = document.querySelector('#chart') as Chart
  const legend = document.querySelector('helix-legend') as Chart & { hiddenSeries: string }
  const root = host.shadowRoot as ShadowRoot
  const show = async (name: string): Promise<void> => {
    legend.hiddenSeries = name
    await legend.updateComplete
    await new Promise((done) => setTimeout(done))
    await host.updateComplete
  }
  await show(hidden === '' ? 'Large' : '')
  for (let pass = 0; pass < 3; pass += 1) {
    await new Promise((done) => requestAnimationFrame(done))
    await host.updateComplete
  }
  for (const one of root.getAnimations()) {
    one.finish()
  }
  await show(hidden)
  const held = root.getAnimations()
  for (const one of held) {
    one.pause()
  }
  return {
    at: (ms) => {
      for (const one of held) {
        one.currentTime = ms
      }
    },
    host,
  }
}

/** The most opaque a number the scale dropped is while it is drawn over one it has. */
const worst = (host: Chart): number => {
  const ticks = [
    ...(host.shadowRoot?.querySelectorAll('[part~="tick"], [part~="y-tick"]') ?? []),
  ].map((one) => {
    const range = document.createRange()
    range.selectNodeContents(one)
    return {
      box: range.getBoundingClientRect(),
      leaving: one.matches('[part*="leaving"]'),
      opacity: Number(getComputedStyle(one).opacity),
    }
  })
  const overlaps = ticks
    .filter((one) => one.leaving)
    .flatMap((one) =>
      ticks
        .filter((other) => !other.leaving)
        .filter(
          (other) =>
            Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left) > 2 &&
            Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top) > 2,
        )
        .map((other) => Math.min(one.opacity, other.opacity)),
    )
  return Math.max(0, ...overlaps)
}

describe('a change of scale', () => {
  for (const [name, markup, rows] of [
    ['columns', '<helix-bar-chart id="chart" for="range"></helix-bar-chart>', 6],
    [
      'bars across',
      '<helix-bar-chart id="chart" for="range" orientation="horizontal"></helix-bar-chart>',
      6,
    ],
    ['a line', '<helix-line-chart id="chart" for="range"></helix-line-chart>', 6],
    ['points', '<helix-scatter-chart id="chart" for="range"></helix-scatter-chart>', 30],
  ] as const) {
    geometry(`draws no number it drops over one it has, beside ${name}`, async () => {
      for (const hidden of ['Large', '']) {
        const { at, host } = await changing(markup, rows, hidden)
        expect(host.shadowRoot?.querySelector('[part*="leaving"]')).not.toBeNull()
        for (const ms of [0, 20, 40, 60, 90, 130, 170]) {
          at(ms)
          expect(worst(host)).toBeLessThan(0.1)
        }
      }
    })
  }

  /* Safari moves no path, so there the points and the axis both stand in
     their new places at once. */
  geometry('keeps a number of a scatter chart beside its rule on every frame', async () => {
    const { at, host } = await changing(
      '<helix-scatter-chart id="chart" for="range" gridlines="y"></helix-scatter-chart>',
      30,
      'Large',
    )
    const all = (part: string): Element[] => [
      ...(host.shadowRoot?.querySelectorAll(`[part="${part}"]`) ?? []),
    ]
    for (const ms of [0, 40, 90, 199]) {
      at(ms)
      const rules = all('gridline').map((one) => one.getBoundingClientRect().top)
      all('y-tick').forEach((one, index) => {
        const box = one.getBoundingClientRect()
        expect(Math.abs(box.top + box.height / 2 - (rules[index] as number))).toBeLessThan(1.5)
      })
    }
  })

  geometry('fades a series a legend hid out of columns drawn as paths', async () => {
    const { at, host } = await changing(
      '<helix-bar-chart id="chart" for="range"></helix-bar-chart>',
      1200,
      'Large',
    )
    const path = host.shadowRoot?.querySelector('path[part~="bar-hidden"]') as SVGPathElement
    at(40)
    expect(getComputedStyle(path).visibility).toBe('visible')
    expect(Number(getComputedStyle(path).opacity)).toBeGreaterThan(0.2)
    expect(Number(getComputedStyle(path).opacity)).toBeLessThan(0.9)
  })
})
