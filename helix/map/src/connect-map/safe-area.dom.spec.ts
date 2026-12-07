import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom } from '@fusion.dev/helix-testing/dom'
import type { MapDriver, MapPaddingBox } from './connect-map.js'

/* The camera padded by the safe area a Stage hands a frame: written without
   moving the map, deferred while it moves, given up when the page takes it,
   put back on disconnect, and added to each fit and show where a renderer has
   no camera padding of its own. */

let connectMap: typeof import('./connect-map.js').connectMap

beforeAll(async () => {
  registerDom()
  await import('@fusion.dev/helix-headless/map')
  ;({ connectMap } = await import('./connect-map.js'))
})

const NONE: MapPaddingBox = { bottom: 0, left: 0, right: 0, top: 0 }
const AREA: MapPaddingBox = { bottom: 40, left: 220, right: 0, top: 60 }

/** A camera that keeps its padding and whether it is moving, and writes down each call. */
const camera = (start: MapPaddingBox = NONE) => {
  const state = {
    calls: [] as string[],
    ends: [] as (() => void)[],
    moving: false,
    padding: start,
  }
  const driver: MapDriver = {
    fit: (_bounds, padding) => {
      state.calls.push(`fit ${JSON.stringify(padding)}`)
    },
    getPadding: () => state.padding,
    moving: () => state.moving,
    onMoveEnd: (done) => {
      state.ends.push(done)
      return () => {
        state.ends = state.ends.filter((one) => one !== done)
      }
    },
    padding: (next) => {
      state.calls.push(`padding ${JSON.stringify(next)}`)
      state.padding = next
    },
    panBy: () => undefined,
    zoomBy: () => undefined,
  }
  const stop = (): void => {
    state.moving = false
    const ends = state.ends
    state.ends = []
    for (const done of ends) {
      done()
    }
  }
  return { driver, state, stop }
}

const hand = (frame: HTMLElement, area: MapPaddingBox): void => {
  ;(frame as HTMLElement & { safeArea?: MapPaddingBox }).safeArea = area
  frame.dispatchEvent(new CustomEvent('helix-stage-safe-area', { detail: area }))
}

const frameWith = (places = ''): Promise<HTMLElement> =>
  mount(`<helix-headless-map label="Stops">${places}</helix-headless-map>`)

const MARKERS = `
  <helix-headless-map-marker label="A" lat="1" lng="1"></helix-headless-map-marker>
  <helix-headless-map-marker label="B" lat="2" lng="2"></helix-headless-map-marker>`

let warned: string[] = []
const warn = console.warn
afterEach(() => {
  console.warn = warn
  warned = []
})

describe('the safe area', () => {
  test('pads the camera when the stage hands it, and only by what changed', async () => {
    const frame = await frameWith()
    const { driver, state } = camera()
    connectMap(frame, driver)
    hand(frame, AREA)
    hand(frame, AREA)
    expect(state.calls).toEqual([`padding ${JSON.stringify(AREA)}`])
  })

  test('takes a safe area the stage set before the map connected', async () => {
    const frame = await frameWith()
    ;(frame as HTMLElement & { safeArea?: MapPaddingBox }).safeArea = AREA
    const { driver, state } = camera()
    connectMap(frame, driver)
    expect(state.padding).toEqual(AREA)
  })

  test('a map outside any stage is never padded', async () => {
    const frame = await frameWith()
    const { driver, state } = camera()
    connectMap(frame, driver)
    expect(state.calls).toEqual([])
  })

  test('safeArea: false leaves the camera alone', async () => {
    const frame = await frameWith()
    const { driver, state } = camera()
    connectMap(frame, driver, { safeArea: false })
    hand(frame, AREA)
    expect(state.calls).toEqual([])
  })

  test('a function adjusts the area', async () => {
    const frame = await frameWith()
    const { driver, state } = camera()
    connectMap(frame, driver, { safeArea: (area) => ({ ...area, top: area.top + 20 }) })
    hand(frame, AREA)
    expect(state.padding).toEqual({ ...AREA, top: 80 })
  })

  test('waits while the camera moves, and pads it once it stops', async () => {
    const frame = await frameWith()
    const { driver, state, stop } = camera()
    connectMap(frame, driver)
    state.moving = true
    hand(frame, AREA)
    expect(state.calls).toEqual([])
    stop()
    expect(state.padding).toEqual(AREA)
  })

  test("a fit of the connector's own in flight frames again once the padding is in", async () => {
    const frame = await frameWith(MARKERS)
    const { driver, state, stop } = camera()
    const connection = connectMap(frame, driver)
    state.moving = true
    connection.fit()
    hand(frame, AREA)
    stop()
    expect(state.calls).toEqual(['fit 48', `padding ${JSON.stringify(AREA)}`, 'fit 48'])
  })

  test('the first safe area frames the places again, unless the reader has moved the map', async () => {
    const frame = await frameWith(MARKERS)
    const { driver, state } = camera()
    const connection = connectMap(frame, driver)
    connection.fit({ animate: false })
    hand(frame, AREA)
    expect(state.calls).toEqual(['fit 48', `padding ${JSON.stringify(AREA)}`, 'fit 48'])

    const moved = await frameWith(MARKERS)
    const other = camera()
    connectMap(moved, other.driver).fit({ animate: false })
    moved.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    hand(moved, AREA)
    expect(other.state.calls).toEqual(['fit 48', `padding ${JSON.stringify(AREA)}`])
  })

  test('backs off, and says so once, when the page sets the padding itself', async () => {
    console.warn = (...words: unknown[]) => {
      warned.push(words.join(' '))
    }
    const frame = await frameWith()
    const { driver, state } = camera()
    connectMap(frame, driver)
    hand(frame, AREA)
    state.padding = { bottom: 0, left: 0, right: 0, top: 100 }
    hand(frame, { ...AREA, top: 90 })
    hand(frame, { ...AREA, top: 70 })
    expect(state.padding).toEqual({ bottom: 0, left: 0, right: 0, top: 100 })
    expect(warned.filter((one) => one.includes('camera padding')).length).toBe(1)
  })

  test('disconnecting puts the camera back as it was', async () => {
    const frame = await frameWith()
    const before = { bottom: 0, left: 0, right: 0, top: 12 }
    const { driver, state } = camera(before)
    const connection = connectMap(frame, driver)
    hand(frame, AREA)
    connection.disconnect()
    expect(state.padding).toEqual(before)
  })
})

describe('a renderer with no camera padding', () => {
  test('has the safe area added to each fit, and handed to each show', async () => {
    const frame = await frameWith(MARKERS)
    const calls: string[] = []
    const driver: MapDriver = {
      fit: (_bounds, padding) => {
        calls.push(`fit ${JSON.stringify(padding)}`)
      },
      panBy: () => undefined,
      project: () => ({ x: 10, y: 10 }),
      show: (_place, _motion, padding) => {
        calls.push(`show ${JSON.stringify(padding)}`)
      },
      zoomBy: () => undefined,
    }
    const connection = connectMap(frame, driver)
    hand(frame, AREA)
    connection.fit({ animate: false })
    expect(calls).toContain(`fit ${JSON.stringify({ bottom: 88, left: 268, right: 48, top: 108 })}`)
    /* A marker the keyboard reaches under a panel is brought into the open. */
    frame
      .querySelector('helix-headless-map-marker')
      ?.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    expect(calls.at(-1)).toBe(`show ${JSON.stringify(AREA)}`)
  })
})
