import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const media = window.matchMedia
afterEach(() => {
  window.matchMedia = media
})

/** The answers to the two media queries the light asks. */
const answer = ({ fine = true, still = false } = {}): void => {
  window.matchMedia = ((query: string) =>
    ({
      matches: query.includes('pointer: fine') ? fine : query.includes('reduced-motion') && still,
    }) as MediaQueryList) as typeof window.matchMedia
}

const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()))

const panel = (rim = 'blur(2px)'): Promise<HTMLElement> =>
  mount(
    `<helix-stage-panel label="Key" material="glass" style="--helix-material-rim: ${rim}"></helix-stage-panel>`,
  )

const point = (host: HTMLElement, type: string, pointerType = 'mouse'): void => {
  host.dispatchEvent(new PointerEvent(type, { clientX: 40, clientY: 12, pointerType }))
}

const written = (host: HTMLElement): string[] => [
  host.style.getPropertyValue('--_stage-panel-light-x'),
  host.style.getPropertyValue('--_stage-panel-light-y'),
]

describe('the light on a liquid rim', () => {
  test('follows a fine pointer, once a frame, and leaves with it', async () => {
    answer()
    const host = await panel()
    point(host, 'pointerenter')
    point(host, 'pointermove')
    await frame()
    expect(written(host).every((value) => value.endsWith('px'))).toBe(true)
    point(host, 'pointerleave')
    expect(written(host)).toEqual(['', ''])
  })

  test('writes nothing for touch', async () => {
    answer()
    const host = await panel()
    point(host, 'pointerenter', 'touch')
    point(host, 'pointermove', 'touch')
    await frame()
    expect(written(host)).toEqual(['', ''])
  })

  test('writes nothing for a pointer that cannot hover and aim', async () => {
    answer({ fine: false })
    const host = await panel()
    point(host, 'pointerenter')
    point(host, 'pointermove')
    await frame()
    expect(written(host)).toEqual(['', ''])
  })

  test('writes nothing where motion is reduced', async () => {
    answer({ still: true })
    const host = await panel()
    point(host, 'pointerenter')
    point(host, 'pointermove')
    await frame()
    expect(written(host)).toEqual(['', ''])
  })

  test('writes nothing on glass that is not liquid, which has no rim', async () => {
    answer()
    const host = await panel('none')
    point(host, 'pointerenter')
    point(host, 'pointermove')
    await frame()
    expect(written(host)).toEqual(['', ''])
  })
})
