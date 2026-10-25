import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { IndicatorController } from './indicator-controller.js'

/**
 * Measuring the marked child and writing the geometry onto a traveling mark.
 *
 * What these specs are about is the two things separate copies of this
 * arithmetic disagreed on: the sign of the inline axis in a right-to-left
 * document, and whether the surface's own border comes off the measurement.
 *
 * The boxes are supplied. happy-dom answers `0 0 0 0` to every
 * `getBoundingClientRect`, and the arithmetic between two rectangles is the
 * whole subject, so the rectangles are its inputs. `direction`, `clientLeft`,
 * `ResizeObserver`, `TransitionEvent` and custom properties are all real here,
 * and were checked before being relied on.
 */
beforeAll(() => {
  registerDom()
})

const live: IndicatorController[] = []
afterEach(() => {
  for (const one of live.splice(0)) {
    one.hostDisconnected()
  }
})

interface Box {
  bottom: number
  height: number
  left: number
  right: number
  top: number
  width: number
}

const box = (left: number, top: number, width: number, height: number): Box => ({
  bottom: top + height,
  height,
  left,
  right: left + width,
  top,
  width,
})

interface Scene {
  active: HTMLElement
  indicator: HTMLElement
  mark: IndicatorController
  place(): void
  surface: HTMLElement
}

const scene = (
  options: {
    active?: Box | null
    border?: number
    own?: Box
    rtl?: boolean
    settles?: Promise<void>
  } = {},
): Scene => {
  const {
    active: activeBox = box(40, 0, 60, 30),
    border = 0,
    own = box(0, 0, 300, 30),
    rtl,
    settles,
  } = options
  document.body.innerHTML =
    '<div id="host"><div id="surface"><span id="active"></span><i id="indicator"></i></div></div>'
  const host = document.getElementById('host') as HTMLElement
  Object.assign(host, { addController: () => {}, requestUpdate: () => {} })
  if (settles) {
    Object.assign(host, { whenSettled: settles })
  }
  const surface = document.getElementById('surface') as HTMLElement
  const active = document.getElementById('active') as HTMLElement
  const indicator = document.getElementById('indicator') as HTMLElement
  if (rtl) {
    surface.style.direction = 'rtl'
  }
  Object.defineProperty(surface, 'clientLeft', { configurable: true, value: border })
  Object.defineProperty(surface, 'clientTop', { configurable: true, value: border })
  surface.getBoundingClientRect = (() => own) as never
  active.getBoundingClientRect = (() => activeBox ?? box(0, 0, 0, 0)) as never
  const mark = new IndicatorController(host as never, {
    active: () => (activeBox === null ? null : active),
    indicator: () => indicator,
    surface: () => surface,
  })
  live.push(mark)
  return { active, indicator, mark, place: () => mark.place(), surface }
}

const at = (indicator: HTMLElement): Record<string, string> =>
  Object.fromEntries(
    ['block-size', 'inline-size', 'x', 'y'].map((name) => [
      name,
      indicator.style.getPropertyValue(`--indicator-${name}`),
    ]),
  )

describe('what is watched for a change of size', () => {
  /* The host is not enough on its own: an item can change width inside a
     strip that keeps its size, and the host never fires for that. The items
     are read again on every placement, because a tab strip's tabs have not
     upgraded by its first update and a list read then is empty. Observed
     through a stand-in, put back afterwards, that records what it was given. */
  const observing = (): {
    boxes: (ResizeObserverBoxOptions | undefined)[]
    observed: Element[]
    restore: () => void
  } => {
    const real = globalThis.ResizeObserver
    const observed: Element[] = []
    const boxes: (ResizeObserverBoxOptions | undefined)[] = []
    globalThis.ResizeObserver = class {
      disconnect(): void {}
      observe(element: Element, options?: ResizeObserverOptions): void {
        observed.push(element)
        boxes.push(options?.box)
      }
      unobserve(): void {}
    } as unknown as typeof ResizeObserver
    return {
      boxes,
      observed,
      restore: () => {
        globalThis.ResizeObserver = real
      },
    }
  }

  test('is the host and whatever `observe` names, read again as the set grows', () => {
    const watching = observing()
    try {
      document.body.innerHTML = '<div id="host"><b id="one"></b><b id="two"></b></div>'
      const host = document.getElementById('host') as HTMLElement
      Object.assign(host, { addController: () => {}, requestUpdate: () => {} })
      const items: Element[] = [document.getElementById('one') as Element]
      const mark = new IndicatorController(host as never, {
        active: () => null,
        indicator: () => null,
        observe: () => items,
        surface: () => null,
      })
      live.push(mark)
      mark.hostConnected()
      expect(watching.observed.map((each) => each.id)).toEqual(['host', 'one'])
      items.push(document.getElementById('two') as Element)
      mark.place()
      expect(watching.observed.map((each) => each.id)).toEqual(['host', 'one', 'one', 'two'])
    } finally {
      watching.restore()
    }
  })

  /* A Toggle Group's label sits inside its track, so the label growing moves
     every item along without resizing one, and the host the track grows
     within kept its size: on the home page the mark stayed 12 pixels short of
     its item. And padding taken off an item moves its edges while its content
     box stays put, which is all an observer reports unless asked for more. */
  test('is the surface too, and every box at its border box, which is what is measured', () => {
    const watching = observing()
    try {
      document.body.innerHTML = '<div id="host"><div id="surface"><b id="one"></b></div></div>'
      const host = document.getElementById('host') as HTMLElement
      Object.assign(host, { addController: () => {}, requestUpdate: () => {} })
      const mark = new IndicatorController(host as never, {
        active: () => null,
        indicator: () => null,
        observe: () => [document.getElementById('one') as Element],
        surface: () => document.getElementById('surface'),
      })
      live.push(mark)
      mark.hostConnected()
      expect(watching.observed.map((each) => each.id)).toEqual(['host', 'surface', 'one'])
      expect(watching.boxes).toEqual(['border-box', 'border-box', 'border-box'])
    } finally {
      watching.restore()
    }
  })
})

describe('the geometry of the marked child', () => {
  test('is written as the four properties whoever draws the mark reads', () => {
    const one = scene()
    one.place()
    expect(at(one.indicator)).toEqual({
      'block-size': '30px',
      'inline-size': '60px',
      x: '40px',
      y: '0px',
    })
  })

  /* `getBoundingClientRect` gives the border box and the containing block is
     the *padding* box, so a surface with a border of its own puts the mark one
     border-width out, on both axes rather than one. `clientLeft` and
     `clientTop` are the resolved widths, which is why they are read rather
     than `borderLeftWidth` parsed. */
  test('with the surface’s own border off both axes, not one', () => {
    const one = scene({ active: box(40, 10, 60, 30), border: 2, own: box(0, 0, 300, 40) })
    one.place()
    expect(at(one.indicator)).toMatchObject({ x: '38px', y: '8px' })
  })

  /* A mark inside a surface that scrolls is placed against the surface's
     content, which has moved up by the scroll from the box the measurement
     reads. Menu's panel scrolls past a long list. */
  test('with how far the surface has scrolled added back', () => {
    const one = scene({ active: box(0, 20, 60, 30), own: box(0, 0, 300, 100) })
    Object.defineProperty(one.surface, 'scrollTop', { configurable: true, value: 150 })
    one.place()
    expect(at(one.indicator)).toMatchObject({ y: '170px' })
  })
})

describe('a right-to-left document', () => {
  /* The mark travels from the inline start and the inline start is on the
     right, so the distance is measured from the surface's right edge and
     applied as a negative translation. Measuring from the physical left and
     applying it from the inline-start edge unsigned sends the mark the wrong
     way. */
  test('measures from the right edge and travels the other way', () => {
    const one = scene({ active: box(40, 0, 60, 30), own: box(0, 0, 300, 30), rtl: true })
    one.place()
    expect(at(one.indicator).x).toBe('-200px')
  })

  test('and takes the border off that edge too', () => {
    const one = scene({ active: box(40, 0, 60, 30), border: 2, own: box(0, 0, 300, 30), rtl: true })
    one.place()
    expect(at(one.indicator).x).toBe('-198px')
  })
})

describe('a component whose children have not upgraded', () => {
  /* A zero box is exactly that, and writing zeroes would park the mark at the
     origin and leave it there. `data-placed` is what a stylesheet waits for, so
     a mark fades in where it belongs rather than sliding from the corner on
     first paint. */
  test('is not measured, and the mark is not placed', () => {
    const one = scene({ active: box(0, 0, 0, 0) })
    one.place()
    expect(one.indicator.hasAttribute('data-placed')).toBe(false)
    expect(at(one.indicator).x).toBe('')
  })
})

describe('a set with nothing marked', () => {
  test('takes the mark away rather than leaving it where it was', () => {
    const one = scene()
    one.place()
    expect(one.indicator.hasAttribute('data-placed')).toBe(true)
    const gone = scene({ active: null })
    gone.indicator.toggleAttribute('data-placed', true)
    gone.place()
    expect(gone.indicator.hasAttribute('data-placed')).toBe(false)
  })
})

describe('a mark that has nothing to be drawn against', () => {
  test('writes nothing rather than throwing', () => {
    document.body.innerHTML = '<div id="host"></div>'
    const host = document.getElementById('host') as HTMLElement
    Object.assign(host, { addController: () => {} })
    const mark = new IndicatorController(host as never, {
      active: () => null,
      indicator: () => null,
      surface: () => null,
    })
    expect(() => {
      mark.place()
    }).not.toThrow()
  })
})

describe('a mark on its way somewhere', () => {
  /* There is no CSS state for "a transition is running", and the effect this
     exists for wants one: a mark that swells as it leaves and settles back when
     it lands reads as a thing being carried rather than a rectangle being
     repositioned. */
  const moved = (): Scene => {
    const one = scene()
    one.place()
    one.active.getBoundingClientRect = (() => box(140, 0, 60, 30)) as never
    one.place()
    return one
  }

  test('says so, so a stylesheet can say something about the travel', () => {
    expect(moved().indicator.hasAttribute('data-moving')).toBe(true)
  })

  /* Never on the first placement: the mark arrives by fading in, and swelling
     on arrival would be an animation about nothing. */
  test('but not on arrival, which is not a journey', () => {
    const one = scene()
    one.place()
    expect(one.indicator.hasAttribute('data-moving')).toBe(false)
  })

  /* A Helix host has its transitions off until it settles, so nothing would
     end a move made before then and the marker would stay until the timer. */
  test('nor on a move made before the host has settled', async () => {
    let settle = (): void => {}
    const one = scene({ settles: new Promise<void>((resolve) => (settle = resolve)) })
    one.place()
    one.active.getBoundingClientRect = (() => box(140, 0, 60, 30)) as never
    one.place()
    expect(one.indicator.hasAttribute('data-moving')).toBe(false)
    settle()
    await Promise.resolve()
    one.active.getBoundingClientRect = (() => box(40, 0, 60, 30)) as never
    one.place()
    expect(one.indicator.hasAttribute('data-moving')).toBe(true)
  })

  test('nor on a placement that put it back where it was', () => {
    const one = scene()
    one.place()
    one.place()
    expect(one.indicator.hasAttribute('data-moving')).toBe(false)
  })

  /* A resize places the mark again where the layout now has its item: the
     items settling as they upgrade or as a font arrives. That is not the mark
     going anywhere, and calling it a move swept Toggle Group's mark from 144.6
     to 46.1 pixels on load in round 19. The observer's callback is captured
     through a stand-in, put back afterwards. */
  test('nor on a placement a change of size asked for, though the item moved', () => {
    const real = globalThis.ResizeObserver
    let resized: (() => void) | undefined
    globalThis.ResizeObserver = class {
      constructor(callback: () => void) {
        resized = callback
      }
      disconnect(): void {}
      observe(): void {}
      unobserve(): void {}
    } as unknown as typeof ResizeObserver
    try {
      const one = scene()
      one.mark.hostConnected()
      one.place()
      one.active.getBoundingClientRect = (() => box(140, 0, 60, 30)) as never
      resized?.()
      expect(at(one.indicator)).toMatchObject({ x: '140px' })
      expect(one.indicator.hasAttribute('data-moving')).toBe(false)
      one.active.getBoundingClientRect = (() => box(40, 0, 60, 30)) as never
      one.place()
      expect(one.indicator.hasAttribute('data-moving')).toBe(true)
    } finally {
      globalThis.ResizeObserver = real
    }
  })

  /* `transitionend` fires once per property, and a stylesheet reacting to
     `data-moving` is very likely to transition something shorter than the
     travel: the outline's mark widens over `duration-fast` while it travels
     over `duration-normal`, so an unfiltered listener had the width's own
     transition end the move that caused it, a third of the way through. */
  /* Defined rather than passed to the constructor: happy-dom's
     `TransitionEvent` accepts `propertyName` and reports it as undefined, so
     both halves of this test would take the same branch and it would pass
     against a filter that does nothing. Measured before relying on it. */
  const ended = (on: HTMLElement, propertyName: string): void => {
    const event = new TransitionEvent('transitionend')
    Object.defineProperty(event, 'propertyName', { value: propertyName })
    on.dispatchEvent(event)
  }

  test('and lands when the travel ends, not when something shorter does', () => {
    const one = moved()
    ended(one.indicator, 'width')
    expect(one.indicator.hasAttribute('data-moving')).toBe(true)
    ended(one.indicator, 'translate')
    expect(one.indicator.hasAttribute('data-moving')).toBe(false)
  })

  /* The event is the honest signal and it does not always come: a move under
     reduced motion has no transition to end, and neither does one whose
     computed position turns out identical after a resize. A marker that can
     stick is worse than one that clears a little early. */
  test('and lands when the host leaves, which ends the move with nothing to say so', () => {
    /* The guard and the listener go with the host, so nothing else would
       take the swell off a host that comes back. */
    const one = moved()
    expect(one.indicator.hasAttribute('data-moving')).toBe(true)
    one.mark.hostDisconnected()
    expect(one.indicator.hasAttribute('data-moving')).toBe(false)
  })

  test('or lands on the guard, for the move that has no transition to end', async () => {
    const one = moved()
    expect(one.indicator.hasAttribute('data-moving')).toBe(true)
    await new Promise((done) => setTimeout(done, 1050))
    expect(one.indicator.hasAttribute('data-moving')).toBe(false)
  })
})

describe('a second move before the first has settled', () => {
  /* A placement must take the previous listener off itself rather than leave it
     to the previous placement's timer: under reduced motion there is no
     transition to end, so the event never arrives, and a reader changing tabs
     quickly leaves one dead listener per selection on an element that lives as
     long as the page. */
  test('takes the first listener off before adding its own', () => {
    const one = scene()
    let held = 0
    const added = one.indicator.addEventListener.bind(one.indicator)
    const removed = one.indicator.removeEventListener.bind(one.indicator)
    one.indicator.addEventListener = ((...args: Parameters<typeof added>) => {
      held += 1
      added(...args)
    }) as never
    one.indicator.removeEventListener = ((...args: Parameters<typeof removed>) => {
      held -= 1
      removed(...args)
    }) as never
    one.place()
    for (const left of [140, 200, 260]) {
      one.active.getBoundingClientRect = (() => box(left, 0, 60, 30)) as never
      one.place()
    }
    expect(held).toBe(1)
  })

  test('and the host leaving takes the last one with it', () => {
    const one = scene()
    let held = 0
    const added = one.indicator.addEventListener.bind(one.indicator)
    const removed = one.indicator.removeEventListener.bind(one.indicator)
    one.indicator.addEventListener = ((...args: Parameters<typeof added>) => {
      held += 1
      added(...args)
    }) as never
    one.indicator.removeEventListener = ((...args: Parameters<typeof removed>) => {
      held -= 1
      removed(...args)
    }) as never
    one.place()
    one.active.getBoundingClientRect = (() => box(140, 0, 60, 30)) as never
    one.place()
    one.mark.hostDisconnected()
    expect(held).toBe(0)
  })
})

describe('what makes it measure again', () => {
  test('is every update, which is when the marked child may have moved', () => {
    const one = scene()
    one.mark.hostUpdated()
    expect(one.indicator.hasAttribute('data-placed')).toBe(true)
  })

  /* The host's own size is not enough: a strip that keeps its width while its
     children rewrap moves every one of them, and a mark measured against the
     old layout is left behind. Observing the host catches both, because a
     rewrap changes its height. */
  test('and the host changing size, which a rewrap also does', () => {
    const one = scene()
    one.mark.hostConnected()
    expect(() => {
      one.mark.hostDisconnected()
    }).not.toThrow()
  })
})

describe('under a transformed ancestor', () => {
  /* `getBoundingClientRect` includes every transform above the component and
     the mark is placed in layout pixels. A surface laid out 200 wide and drawn
     300 wide is under a 1.5 scale, so every measured distance shrinks by it. */
  const laidOut = (surface: HTMLElement, width: number, height: number): void => {
    Object.defineProperty(surface, 'offsetWidth', { configurable: true, value: width })
    Object.defineProperty(surface, 'offsetHeight', { configurable: true, value: height })
  }

  test('a 1.5 scale is taken off the position and the size', () => {
    const { indicator, place, surface } = scene({
      active: box(60, 15, 90, 30),
      own: box(0, 0, 300, 60),
    })
    laidOut(surface, 200, 40)
    place()
    expect(at(indicator)).toEqual({
      'block-size': '20px',
      'inline-size': '60px',
      x: '40px',
      y: '10px',
    })
  })

  test('the border comes off in layout pixels, after the scale', () => {
    const { indicator, place, surface } = scene({
      active: box(63, 0, 90, 60),
      border: 2,
      own: box(0, 0, 300, 60),
    })
    laidOut(surface, 200, 40)
    place()
    expect(at(indicator).x).toBe('40px')
  })

  test('right to left measures from the right edge, scaled', () => {
    const { indicator, place, surface } = scene({
      active: box(150, 0, 90, 60),
      own: box(0, 0, 300, 60),
      rtl: true,
    })
    laidOut(surface, 200, 40)
    place()
    expect(at(indicator).x).toBe('-40px')
  })

  test('a difference of a pixel or less is offsetWidth rounding, not a scale', () => {
    const { indicator, place, surface } = scene({
      active: box(40, 0, 60, 30),
      own: box(0, 0, 300.4, 30),
    })
    laidOut(surface, 300, 30)
    place()
    expect(at(indicator)).toEqual({
      'block-size': '30px',
      'inline-size': '60px',
      x: '40px',
      y: '0px',
    })
  })
})

describe('an item that is moving', () => {
  /** A finite move of the item's transform, which ends when `end` is called. */
  const moving = (keyframes: Keyframe[], endTime = 200) => {
    let end = (): void => {}
    const finished = new Promise<Animation>((resolve) => {
      end = () => resolve({} as Animation)
    })
    const animation = {
      effect: { getComputedTiming: () => ({ endTime }), getKeyframes: () => keyframes },
      finished,
      playState: 'running',
    } as unknown as Animation
    return { animation, end }
  }

  test('is marked once it comes to rest, not from where the move has it', async () => {
    const { active, indicator, place } = scene()
    const { animation, end } = moving([{ transform: 'translate(0, -6px)' }, { transform: 'none' }])
    let animations = [animation]
    active.getAnimations = () => animations
    place()
    expect(indicator.hasAttribute('data-placed')).toBe(false)
    animations = []
    end()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(at(indicator).x).toBe('40px')
    expect(indicator.hasAttribute('data-placed')).toBe(true)
  })

  test('is marked at once where its animation moves nothing, or never ends', () => {
    const { active, indicator, place } = scene()
    active.getAnimations = () => [
      moving([{ opacity: 0 }, { opacity: 1 }]).animation,
      moving([{ transform: 'scale(1.1)' }], Number.POSITIVE_INFINITY).animation,
    ]
    place()
    expect(indicator.hasAttribute('data-placed')).toBe(true)
  })
})
