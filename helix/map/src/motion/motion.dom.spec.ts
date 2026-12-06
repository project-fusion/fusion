import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { easingOf, millisecondsOf, motionOf } from './motion.js'

beforeAll(() => {
  registerDom()
})

/* The page's own, put back after each spec that replaced it. **Put back,
   and deleted only where there was none**: in a browser, deleting it took the
   page's `matchMedia` away from every spec after this file, and MapLibre,
   which reads it on every move, stopped moving. */
const original = (globalThis as { matchMedia?: unknown }).matchMedia

afterEach(() => {
  if (original === undefined) {
    delete (globalThis as { matchMedia?: unknown }).matchMedia
  } else {
    ;(globalThis as { matchMedia?: unknown }).matchMedia = original
  }
})

describe('millisecondsOf', () => {
  test('a CSS time in either unit, and nothing that is not one', () => {
    expect(millisecondsOf('200ms')).toBe(200)
    expect(millisecondsOf(' 0.32s ')).toBe(320)
    expect(millisecondsOf('0ms')).toBe(0)
    expect(millisecondsOf('')).toBeNull()
    expect(millisecondsOf('var(--x)')).toBeNull()
  })

  test('a time times a number, which is how a browser hands back the journey token', () => {
    expect(millisecondsOf('calc(320ms * 2)')).toBe(640)
    expect(millisecondsOf(' calc( 2 * 0.32s ) ')).toBe(640)
    expect(millisecondsOf('calc(0ms * 2)')).toBe(0)
    expect(millisecondsOf('calc(2 * 3)')).toBeNull()
    expect(millisecondsOf('calc(320ms * 2ms)')).toBeNull()
    expect(millisecondsOf('calc(320ms + 2ms)')).toBeNull()
  })
})

describe('easingOf', () => {
  test('a cubic Bézier starts at 0, ends at 1, and is solved for time rather than read off its parameter', () => {
    const standard = easingOf('cubic-bezier(0.2, 0, 0, 1)')
    expect(standard(0)).toBe(0)
    expect(standard(1)).toBe(1)
    // An ease-out: well past halfway at halfway.
    expect(standard(0.5)).toBeGreaterThan(0.8)
    // The same curve CSS calls `linear` is a straight line.
    expect(easingOf('cubic-bezier(0, 0, 1, 1)')(0.3)).toBeCloseTo(0.3, 4)
  })

  test('an emphasized curve overshoots, since its last control point is above 1', () => {
    const emphasized = easingOf('cubic-bezier(0.3, 0, 0, 1.2)')
    const peak = Math.max(...Array.from({ length: 50 }, (_, at) => emphasized(at / 50)))
    expect(peak).toBeGreaterThan(1)
  })

  test('`linear()` joins its outputs, spreading the inputs it was not given', () => {
    const joined = easingOf('linear(0, 1, 0.5)')
    expect(joined(0)).toBe(0)
    expect(joined(0.25)).toBeCloseTo(0.5, 6)
    expect(joined(0.5)).toBe(1)
    expect(joined(1)).toBe(0.5)
  })

  test('and places the ones it was given, which the spring the theme writes has none of', () => {
    const stopped = easingOf('linear(0, 0.9 20%, 1)')
    expect(stopped(0.2)).toBeCloseTo(0.9, 6)
    expect(stopped(0.6)).toBeCloseTo(0.95, 6)
    const spring = easingOf(`linear(
      0,
      0.5,
      1.04,
      1
    )`)
    expect(spring(1)).toBe(1)
  })

  test('the named curves, and the standard curve for what it cannot read', () => {
    expect(easingOf('linear')(0.4)).toBe(0.4)
    expect(easingOf('ease-in')(0.5)).toBeLessThan(0.5)
    expect(easingOf('steps(4)')(0.5)).toBe(easingOf('cubic-bezier(0.2, 0, 0, 1)')(0.5))
  })
})

describe('motionOf', () => {
  test('the page’s own tokens where they are, and the shipped ones where they are not', () => {
    const bare = document.createElement('div')
    document.body.append(bare)
    expect(motionOf(bare, 'step')?.duration).toBe(200)
    expect(motionOf(bare, 'travel')?.duration).toBe(320)

    bare.style.setProperty('--helix-duration-slow', '480ms')
    expect(motionOf(bare, 'travel')?.duration).toBe(480)
  })

  test('no pace passes its end, so the camera does not bounce past where it goes', () => {
    const themed = document.createElement('div')
    document.body.append(themed)
    // The emphasized curve, which overshoots, is on the page and goes unread.
    themed.style.setProperty('--helix-easing-emphasized', 'cubic-bezier(0.3, 0, 0, 1.2)')
    for (const pace of ['step', 'travel', 'journey'] as const) {
      const motion = motionOf(themed, pace)
      const samples = Array.from({ length: 51 }, (_, at) => motion?.easing(at / 50) ?? Number.NaN)
      expect(Math.max(...samples)).toBe(1)
      expect(Math.min(...samples)).toBe(0)
    }
  })

  test('a journey is twice the slow duration, along a curve that does not pass its end', () => {
    const bare = document.createElement('div')
    document.body.append(bare)
    const shipped = motionOf(bare, 'journey')
    expect(shipped?.duration).toBe(640)
    const samples = Array.from({ length: 51 }, (_, at) => shipped?.easing(at / 50) ?? Number.NaN)
    expect(Math.max(...samples)).toBe(1)
    expect(Math.min(...samples)).toBe(0)

    /* A page with a slow duration and no journey token gets twice its own.
       `initial` takes away the journey token a browser page inherits from
       the Helix stylesheet it loads, whose value was worked out at the root
       and so does not follow a slow duration set here. */
    bare.style.setProperty('--helix-duration-journey', 'initial')
    bare.style.setProperty('--helix-duration-slow', '480ms')
    expect(motionOf(bare, 'journey')?.duration).toBe(960)

    // The token as the stylesheet writes it, and as a page overrides it.
    bare.style.setProperty('--helix-duration-journey', 'calc(400ms * 2)')
    expect(motionOf(bare, 'journey')?.duration).toBe(800)
    bare.style.setProperty('--helix-duration-journey', '1s')
    expect(motionOf(bare, 'journey')?.duration).toBe(1000)
  })

  test('a duration of zero is a jump, and so is a reader asking for less motion', () => {
    const themed = document.createElement('div')
    document.body.append(themed)
    themed.style.setProperty('--helix-duration-normal', '0ms')
    expect(motionOf(themed, 'step')).toBeNull()
    // The `instant` character's 0, doubled.
    themed.style.setProperty('--helix-duration-journey', 'calc(0ms * 2)')
    expect(motionOf(themed, 'journey')).toBeNull()

    ;(globalThis as { matchMedia?: unknown }).matchMedia = (query: string) => ({
      matches: query.includes('reduce'),
    })
    expect(motionOf(document.body, 'travel')).toBeNull()
    expect(motionOf(document.body, 'journey')).toBeNull()
  })
})
