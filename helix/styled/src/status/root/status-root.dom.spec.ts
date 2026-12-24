import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { pauseMotion } from '@fusion.dev/helix-core'
import {
  hasLayout,
  hasState,
  mount,
  part,
  registerDom,
  type Updatable,
} from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

afterEach(() => {
  pauseMotion(false)
})

const TONES = ['accent', 'danger', 'info', 'primary', 'success', 'warning']

/* Browser only: happy-dom resolves no cascade and lays nothing out. */
const drawn = hasLayout() ? test : (): void => {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** The element's own stylesheet, as text. */
const sheet = (): string => {
  const declared = (customElements.get('helix-status') as unknown as { styles: unknown }).styles
  return [declared]
    .flat(Number.POSITIVE_INFINITY)
    .map((one) => String((one as { cssText?: string }).cssText ?? ''))
    .join('\n')
}

const box = (host: HTMLElement, name: string): DOMRect =>
  (part(host, name) as HTMLElement).getBoundingClientRect()

const style = (host: HTMLElement, name: string): CSSStyleDeclaration =>
  getComputedStyle(part(host, name) as HTMLElement)

describe('status', () => {
  test('every tone names its mark and its ink', () => {
    for (const tone of TONES) {
      const rule = sheet().split(`:host([tone="${tone}"]) {`)[1]?.split('}')[0] ?? ''
      expect(rule).toContain('--_status-mark:')
      expect(rule).toContain('--_status-ink:')
    }
  })

  test('hears the page pause its motion, and lets the ring run again', async () => {
    const status = (await mount('<helix-status running>Recording</helix-status>')) as HTMLElement
    expect(hasState(status, 'paused')).toBe(false)
    pauseMotion()
    await settle()
    expect(hasState(status, 'paused')).toBe(true)
    pauseMotion(false)
    await settle()
    expect(hasState(status, 'paused')).toBe(false)
  })

  test('starts still on a page that is already paused', async () => {
    pauseMotion()
    await settle()
    const status = (await mount('<helix-status running>Recording</helix-status>')) as HTMLElement
    expect(hasState(status, 'paused')).toBe(true)
  })

  test('stops hearing the page once it is gone', async () => {
    const status = (await mount('<helix-status running>Recording</helix-status>')) as HTMLElement
    status.remove()
    pauseMotion()
    await settle()
    expect(hasState(status, 'paused')).toBe(false)
  })

  drawn('draws no ring while the page is paused', async () => {
    const status = (await mount('<helix-status running>Recording</helix-status>')) as HTMLElement
    pauseMotion()
    await settle()
    expect(style(status, 'ring').animationName).toBe('none')
    expect(style(status, 'ring').opacity).toBe('0')
  })

  drawn('centers the ring on the dot, and on an icon wider than it', async () => {
    const row = (await mount(
      '<div><helix-status running>Up</helix-status><helix-status running><i slot="icon" style="block-size: 20px; display: block; inline-size: 20px"></i>Up</helix-status></div>',
    )) as HTMLElement
    /* Paused, so the ring is measured at its own size. */
    pauseMotion()
    await settle()
    const [dotted, iconed] = [...row.querySelectorAll<Updatable>('helix-status')] as [
      Updatable,
      Updatable,
    ]
    await Promise.all([dotted.updateComplete, iconed.updateComplete])
    const icon = iconed.querySelector('i') as HTMLElement
    for (const [ring, mark] of [
      [box(dotted, 'ring'), box(dotted, 'dot')],
      [box(iconed, 'ring'), icon.getBoundingClientRect()],
    ] as const) {
      expect(ring.left + ring.width / 2).toBeCloseTo(mark.left + mark.width / 2, 0)
      expect(ring.top + ring.height / 2).toBeCloseTo(mark.top + mark.height / 2, 0)
    }
  })

  drawn('centers the dot on the first line of a word that wraps', async () => {
    const status = (await mount(
      '<helix-status style="inline-size: 90px; line-height: 20px">Waiting for its records</helix-status>',
    )) as HTMLElement
    const dot = box(status, 'dot')
    const label = box(status, 'label')
    expect(label.height).toBeGreaterThan(20)
    expect(Math.abs(dot.top + dot.height / 2 - (label.top + 10))).toBeLessThanOrEqual(1)
  })

  drawn('stands on the line of the words around it, with a word or without one', async () => {
    const line = (await mount(
      '<p style="font-size: 16px; line-height: 24px; margin: 0">Site <helix-status>Up</helix-status> <helix-status label="Up"></helix-status></p>',
    )) as HTMLElement
    const statuses = [...line.querySelectorAll<Updatable>('helix-status')]
    await Promise.all(statuses.map((one) => one.updateComplete))
    const top = line.getBoundingClientRect().top
    for (const status of statuses) {
      const dot = box(status, 'dot')
      expect(Math.abs(dot.top + dot.height / 2 - (top + 12))).toBeLessThanOrEqual(1)
    }
    expect(line.getBoundingClientRect().height).toBeLessThanOrEqual(25)
  })

  drawn('a dot with no word is as wide as the dot', async () => {
    const status = (await mount('<helix-status label="Up"></helix-status>')) as HTMLElement
    expect(status.getBoundingClientRect().width).toBeCloseTo(box(status, 'dot').width, 0)
  })

  drawn('a long word stays inside a narrow row', async () => {
    const row = (await mount(
      '<div style="display: flex; inline-size: 80px"><helix-status>Unverzüglichkeitserklärung</helix-status></div>',
    )) as HTMLElement
    const status = row.querySelector('helix-status') as Updatable
    await status.updateComplete
    expect(box(status, 'label').right).toBeLessThanOrEqual(row.getBoundingClientRect().right + 0.5)
  })

  drawn('leaves the word in the ink around it, until ink asks for the tone', async () => {
    const row = (await mount(
      '<div style="color: rgb(1, 2, 3)"><helix-status tone="danger">Failed</helix-status><helix-status ink="tone" tone="danger">Failed</helix-status></div>',
    )) as HTMLElement
    const [plain, inked] = [...row.querySelectorAll<Updatable>('helix-status')] as [
      Updatable,
      Updatable,
    ]
    await Promise.all([plain.updateComplete, inked.updateComplete])
    expect(style(plain, 'label').color).toBe('rgb(1, 2, 3)')
    expect(style(inked, 'label').color).toBe(style(inked, 'mark').color)
  })

  drawn('an outlined dot is clear in the middle', async () => {
    const status = (await mount(
      '<helix-status emphasis="outlined" tone="info">Scheduled</helix-status>',
    )) as HTMLElement
    expect(style(status, 'dot').backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(style(status, 'dot').borderTopWidth).toBe('2px')
  })
})
