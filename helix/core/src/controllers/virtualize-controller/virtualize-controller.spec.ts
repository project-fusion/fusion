import { afterEach, describe, expect, test } from 'bun:test'
import { VirtualizeController } from './virtualize-controller.js'
import { Waterfall } from './waterfall.js'

/**
 * The arithmetic on its own, with a box that reports numbers and nothing else.
 *
 * No DOM and no layout: what is being asked here is whether an offset and a
 * height turn into the right slice, which is a function of three numbers. A
 * browser is needed to know whether the scroller is the right element, and that
 * is a different question asked in a different place.
 */
const box = (scrollTop: number, clientHeight: number): HTMLElement =>
  ({
    addEventListener: () => {},
    clientHeight,
    removeEventListener: () => {},
    scrollTop,
  }) as unknown as HTMLElement

const host = () => {
  let updates = 0
  return {
    addController: () => {},
    addEventListener: () => {},
    removeController: () => {},
    requestUpdate: () => {
      updates += 1
    },
    updateComplete: Promise.resolve(true),
    get updates(): number {
      return updates
    },
  }
}

const windowFor = (
  scrollTop: number,
  { count = 10_000, estimate = 32, height = 320, overscan = 4 } = {},
) => {
  const owner = host()
  const controller = new VirtualizeController(owner, {
    container: () => box(scrollTop, height),
    count: () => count,
    estimate: () => estimate,
    overscan,
  })
  controller.measure()
  return { owner, window: controller.window }
}

/* A strip of cards scrolled sideways read its window off `scrollTop`, which
   is always zero there, so the window never moved past the first cards. */
describe('a set that runs across the box', () => {
  const across = (scrollLeft: number, direction = 'ltr') => {
    const element = {
      addEventListener: () => {},
      clientHeight: 0,
      clientWidth: 320,
      removeEventListener: () => {},
      scrollLeft,
      scrollTop: 0,
    } as unknown as HTMLElement
    const was = globalThis.getComputedStyle
    globalThis.getComputedStyle = (() => ({ direction })) as unknown as typeof getComputedStyle
    const controller = new VirtualizeController(host(), {
      container: () => element,
      count: () => 1000,
      estimate: () => 32,
      horizontal: () => true,
    })
    controller.measure()
    return {
      controller,
      element,
      restore: () => {
        globalThis.getComputedStyle = was
      },
    }
  }

  test('windows by the inline offset and the width of the box', () => {
    const { controller, restore } = across(3200)
    expect([controller.window.first, controller.window.last]).toEqual([96, 114])
    restore()
  })

  test('reads a right-to-left offset, which counts down from zero, from the start of the line', () => {
    const { controller, element, restore } = across(-3200, 'rtl')
    expect(controller.window.first).toBe(96)
    controller.reveal(10)
    expect(element.scrollLeft).toBe(-320)
    restore()
  })
})

describe('the window a scroll offset asks for', () => {
  test('starts at the top, with overscan clamped away', () => {
    /* `first` cannot go below zero however much overscan is asked for, or the
       spacer before it is negative and the list starts above its own box. */
    expect(windowFor(0).window).toEqual({ after: 319_424, before: 0, first: 0, last: 18 })
  })

  test('moves with the offset, and the spacers move with it', () => {
    const { window } = windowFor(3200)
    /* 3200 / 32 is row 100, less four of overscan. Ten rows fit in 320, plus
       eight of overscan either side. */
    expect([window.first, window.last]).toEqual([96, 114])
    /* The room the absent rows would have taken, which is what keeps the
       scrollbar honest: 96 rows above and 9,886 below, at 32 each. */
    expect([window.before, window.after]).toEqual([3072, 316_352])
  })

  test('stops at the end rather than running past it', () => {
    const { window } = windowFor(10_000 * 32)
    expect(window.last).toBe(10_000)
    expect(window.after).toBe(0)
  })

  test('an offset left past the end of a set that shrank still asks for the set', () => {
    /* A box clamps its offset only after the content under it has shrunk, so
       for a pass the offset is past the last item. Started there, the window
       held nothing and moved again when the offset came back. */
    expect(windowFor(20_000, { count: 1 }).window).toEqual({
      after: 0,
      before: 0,
      first: 0,
      last: 1,
    })
  })

  test('an empty set asks for nothing', () => {
    expect(windowFor(0, { count: 0 }).window).toEqual({ after: 0, before: 0, first: 0, last: 0 })
  })

  test('the spacers and the rendered rows account for every item', () => {
    const { window } = windowFor(5000)
    const rendered = window.last - window.first
    const total = window.before / 32 + rendered + window.after / 32
    expect(total).toBe(10_000)
  })
})

describe('what it asks the host to do', () => {
  test('asks for one update when the slice moves', () => {
    const owner = host()
    let top = 0
    const controller = new VirtualizeController(owner, {
      container: () => box(top, 320),
      count: () => 10_000,
      estimate: () => 32,
    })
    controller.measure()
    top = 3200
    controller.measure()
    expect(owner.updates).toBe(2)
  })

  test('and none at all while it has not', () => {
    /* A scroll fires many events a frame and most land inside the row already
       at the top. Asking for an update per event re-renders the list for every
       pixel, which is the cost this whole controller exists to avoid. */
    const owner = host()
    let top = 0
    const controller = new VirtualizeController(owner, {
      container: () => box(top, 320),
      count: () => 10_000,
      estimate: () => 32,
    })
    controller.measure()
    const after = owner.updates
    for (top = 1; top < 32; top += 1) {
      controller.measure()
    }
    expect(owner.updates).toBe(after)
  })

  test('and nothing at all before there is a box to read', () => {
    const owner = host()
    const controller = new VirtualizeController(owner, {
      container: () => null,
      count: () => 10_000,
      estimate: () => 32,
    })
    controller.measure()
    expect([owner.updates, controller.window.last]).toEqual([0, 0])
  })
})

/**
 * The box the browser actually produced, reporting the heights it reported.
 *
 * **A scroller with no height of its own**, which is what the headless tier is
 * until a consumer's stylesheet gives it one: `clientHeight` is then the rows
 * just drawn plus the two spacers, so measuring moves what is being measured.
 *
 * It does not diverge, and that is what made it hard to see. Measured in
 * Chromium with 500 rows against an estimate of 32, it converged toward a
 * non-integer and then quantized into a two-cycle: 11842 pixels reads as 379
 * rows, 379 rows lay out as 11831 pixels, 11831 reads as 378, and 378 lay out
 * as 11842. Two-and-a-half thousand passes in eight seconds, forever.
 *
 * **The two heights are the measured ones, never a row height chosen to produce
 * them.** The fault is the cycle, and a stub that only approximates the physics
 * converges instead and warns about nothing.
 */
const CYCLE = { at378: 11_842, at379: 11_831 }

const unstable = ({ part, tag }: { part?: string; tag?: string } = {}) => {
  let updates = 0
  const said: string[] = []
  const owner = {
    addController: () => {},
    addEventListener: () => {},
    localName: tag,
    removeController: () => {},
    requestUpdate: () => {
      updates += 1
      /* The render the host would do, which is the half that closes the loop:
         what it draws decides the height the next measurement reads. Bounded
         here only so a controller with no guard fails this file rather than
         hanging it. */
      if (updates < 200) {
        made.measure()
      }
    },
    updateComplete: Promise.resolve(true),
  }
  const made = new VirtualizeController(owner as never, {
    container: () =>
      ({
        addEventListener: () => {},
        get clientHeight(): number {
          return made.window.last === 378 ? CYCLE.at378 : CYCLE.at379
        },
        getAttribute: (name: string) => (name === 'part' ? (part ?? null) : null),
        removeEventListener: () => {},
        scrollTop: 0,
      }) as unknown as HTMLElement,
    count: () => 500,
    estimate: () => 32,
  })
  const real = console.warn
  console.warn = (message: string): void => {
    said.push(message)
  }
  try {
    made.measure()
  } finally {
    console.warn = real
  }
  return { controller: made, said, updates: () => updates, warnings: () => said.length }
}

describe('a box whose height depends on what was drawn into it', () => {
  /* Ten passes, not a deadline. Every deadline written to catch this is a
     `setTimeout`, and a microtask loop is exactly the thing a timer cannot
     interrupt. */
  test('is measured a bounded number of times rather than forever', () => {
    const run = unstable()
    expect(run.updates()).toBeLessThanOrEqual(10)
  })

  /* The last window is the one that is *rendered*. Adopting the newest reading
     and refusing the update would leave the two disagreeing with no way back:
     the next measurement would find them the same and do nothing. */
  test('and holds a window rather than none', () => {
    const run = unstable()
    expect(run.controller.window.last).toBeGreaterThan(0)
  })

  /* A warning rather than a throw: the list still works, it still draws rows,
     and a reader can still scroll. What it cannot do is choose the window well,
     and that is the consumer's stylesheet to fix. */
  test('and says so once, naming the thing the consumer can change', () => {
    const run = unstable()
    expect(run.warnings()).toBe(1)
  })

  /* The report prints only the message, so it names what a stylesheet can
     select: the element, and the part it scrolls in. It named the controller
     and "the container", and a data table windows only in its `table` part. */
  test('naming the element and the part to give a block size', () => {
    const run = unstable({ part: 'table', tag: 'helix-data-table' })
    expect(run.said).toEqual([
      'The number of rows that fit in the `table` part of <helix-data-table> did not settle, ' +
        'which usually means the part has no block size of its own. ' +
        'Give helix-data-table::part(table) a block size and an overflow.',
    ])
  })
})

describe('a box with a height of its own', () => {
  /* The ordinary case, and the one the bound must not touch: a real scroller
     reports the same height whatever is drawn in it, so the second measurement
     agrees with the first and there is nothing to count. */
  test('settles, and is never accused of anything', () => {
    let updates = 0
    let warnings = 0
    const owner = {
      addController: () => {},
      addEventListener: () => {},
      removeController: () => {},
      requestUpdate: () => {
        updates += 1
        made.measure()
      },
      updateComplete: Promise.resolve(true),
    }
    const made = new VirtualizeController(owner as never, {
      container: () =>
        ({
          addEventListener: () => {},
          clientHeight: 320,
          removeEventListener: () => {},
          scrollTop: 0,
        }) as unknown as HTMLElement,
      count: () => 500,
      estimate: () => 32,
    })
    const real = console.warn
    console.warn = (): void => {
      warnings += 1
    }
    try {
      made.measure()
    } finally {
      console.warn = real
    }
    expect([updates, warnings]).toEqual([1, 0])
  })
})

describe('a list being scrolled for a long time', () => {
  /**
   * The bound counts a runaway, not work.
   *
   * Every real move is two measurements: the one that sees the new offset and
   * changes the window, and the one after the render that agrees with it. The
   * second is what clears the count, so a reader scrolling all afternoon never
   * approaches the bound. Without that reset the tenth move would be the last
   * one this answered, and the list would quietly stop following the scrollbar.
   */
  test('keeps answering, however many moves it has already answered', () => {
    let updates = 0
    let warnings = 0
    let top = 0
    const owner = {
      addController: () => {},
      addEventListener: () => {},
      removeController: () => {},
      requestUpdate: () => {
        updates += 1
        // The measurement after the render, which is the one that agrees.
        made.measure()
      },
      updateComplete: Promise.resolve(true),
    }
    const made = new VirtualizeController(owner as never, {
      container: () =>
        ({
          addEventListener: () => {},
          clientHeight: 320,
          removeEventListener: () => {},
          get scrollTop(): number {
            return top
          },
        }) as unknown as HTMLElement,
      count: () => 10_000,
      estimate: () => 32,
    })
    const real = console.warn
    console.warn = (): void => {
      warnings += 1
    }
    try {
      for (let move = 1; move <= 40; move += 1) {
        top = move * 320
        made.measure()
      }
    } finally {
      console.warn = real
    }
    expect([updates, warnings]).toEqual([40, 0])
    expect(made.window.first).toBeGreaterThan(300)
  })
})

/**
 * A box whose `scrollTop` can be written, which the measured path needs.
 *
 * The uniform helper above hands back a fresh object per call and never reads
 * a write, which is right for arithmetic and useless for anchoring: the whole
 * assertion there is that the controller *moved* the reader.
 */
const scroller = (scrollTop: number, clientHeight: number) => {
  const it = {
    addEventListener: () => {},
    clientHeight,
    removeEventListener: () => {},
    scrollTop,
  }
  return it as unknown as HTMLElement & { scrollTop: number }
}

/** Rows of a fixed height, standing in for what a host just rendered. */
const drawn = (heights: number[], from = 0) =>
  heights.map((height, at) => ({
    element: { getBoundingClientRect: () => ({ height }) } as unknown as HTMLElement,
    index: from + at,
  }))

describe('a set whose items are not the same height', () => {
  test('places by what was measured rather than by the estimate', () => {
    const owner = host()
    const box = scroller(0, 100)
    let rows: ReturnType<typeof drawn> = []
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 100,
      estimate: () => 10,
      overscan: 0,
      rows: () => rows,
    })

    controller.measure()
    // Nothing measured yet, so ten items of ten fill the hundred-pixel box.
    expect(controller.window.first).toBe(0)
    expect(controller.window.before).toBe(0)

    // The first row turns out to be a hundred tall, so it fills the box alone.
    rows = drawn([100])
    controller.hostUpdated()
    expect(controller.window.first).toBe(0)
    expect(controller.window.last).toBe(1)
    // 100 for the measured row, then 99 unmeasured at ten.
    expect(controller.window.after).toBe(990)
  })

  test('holds the reader still when something above them grows', () => {
    /* The reason the measured path is not simply the uniform one with better
       numbers. An item above the window turning out taller moves everything
       below it, and a reader watching the middle of a list would see it walk. */
    const owner = host()
    const box = scroller(500, 100)
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 1000,
      estimate: () => 10,
      overscan: 0,
      rows: () => drawn([30], 50),
    })

    controller.measure()
    const first = controller.window.first
    expect(first).toBe(50)

    controller.hostUpdated()
    /* Item 50 measured 30 rather than 10, so everything from 51 down moved by
       twenty, and the offset moved with it. */
    expect(box.scrollTop).toBe(500)
    expect(controller.window.before).toBe(500)
  })

  test('stops asking, because a height is news exactly once', () => {
    /* What bounds the loop the fixed-estimate note warns about: measuring feeds
       the window and the window feeds the render. The second pass over the same
       rows records nothing new, so it returns without asking for an update. */
    const owner = host()
    const box = scroller(0, 100)
    const rows = drawn([40, 40, 40])
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 50,
      estimate: () => 10,
      overscan: 0,
      rows: () => rows,
    })

    controller.measure()
    controller.hostUpdated()
    const settled = owner.updates
    controller.hostUpdated()
    expect(owner.updates).toBe(settled)
  })

  test('keeps the straight line when no rows are offered', () => {
    /* The option is the switch. Without it nothing is measured and the window
       is the division it always was, which is what every existing consumer
       gets. */
    const owner = host()
    const controller = new VirtualizeController(owner, {
      container: () => box(0, 320),
      count: () => 10_000,
      estimate: () => 32,
    })
    controller.measure()
    controller.hostUpdated()
    expect(controller.window).toEqual({ after: 319_424, before: 0, first: 0, last: 18 })
  })

  test('forgets on request, for a host that swapped its set', () => {
    const owner = host()
    const box = scroller(0, 100)
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 100,
      estimate: () => 10,
      overscan: 0,
      rows: () => drawn([100]),
    })
    controller.measure()
    controller.hostUpdated()
    expect(controller.window.after).toBe(990)

    controller.forget()
    controller.measure()
    // Back to a hundred items of ten, less the ten that fit.
    expect(controller.window.after).toBe(900)
  })
})

describe('an item a host has to show that is outside the window', () => {
  /* A writable box, so the offset `reveal` writes can be read back. */
  const scroller = (scrollTop: number, clientHeight: number) =>
    ({
      addEventListener: () => {},
      clientHeight,
      removeEventListener: () => {},
      scrollTop,
    }) as unknown as HTMLElement

  test('is scrolled to the least distance that shows it whole', () => {
    const container = scroller(0, 320)
    const controller = new VirtualizeController(host(), {
      container: () => container,
      count: () => 10_000,
      estimate: () => 32,
    })
    controller.reveal(500)
    // Its bottom at the box's bottom: 501 rows of 32, less the 320 that show.
    expect(container.scrollTop).toBe(501 * 32 - 320)
    controller.reveal(2)
    expect(container.scrollTop).toBe(64)
    // Already whole in view: nothing moves.
    controller.reveal(4)
    expect(container.scrollTop).toBe(64)
  })

  test('below a heading that covers the top of the box', () => {
    const container = scroller(0, 320)
    const controller = new VirtualizeController(host(), {
      container: () => container,
      count: () => 10_000,
      estimate: () => 32,
    })
    controller.reveal(500, 40)
    expect(container.scrollTop).toBe(501 * 32 + 40 - 320)
  })

  test('has its own measured height, for the spacer that gives up its room', () => {
    const row = { getBoundingClientRect: () => ({ height: 48 }) } as unknown as HTMLElement
    const controller = new VirtualizeController(host(), {
      container: () => scroller(0, 320),
      count: () => 100,
      estimate: () => 32,
      rows: () => [{ element: row, index: 3 }],
    })
    controller.hostUpdated()
    expect(controller.sizeOf(3)).toBe(48)
    expect(controller.sizeOf(4)).toBe(32)
  })
})

describe('what a reader sees, as opposed to what is drawn', () => {
  const scroller = (scrollTop: number, clientHeight: number) =>
    ({
      addEventListener: () => {},
      clientHeight,
      removeEventListener: () => {},
      scrollTop,
    }) as unknown as HTMLElement

  test('the visible span has no overscan, and slices like an array', () => {
    const controller = new VirtualizeController(host(), {
      container: () => scroller(3200, 320),
      count: () => 10_000,
      estimate: () => 32,
    })
    controller.measure()
    // Rows 100 to 109 show; the window draws four more either side.
    expect(controller.visible()).toEqual({ first: 100, last: 110 })
    expect(controller.window.first).toBe(96)
  })

  test('a row cut by the bottom edge counts as visible', () => {
    const controller = new VirtualizeController(host(), {
      container: () => scroller(16, 320),
      count: () => 10_000,
      estimate: () => 32,
    })
    expect(controller.visible()).toEqual({ first: 0, last: 11 })
  })

  test('an empty set or a box with no height shows nothing', () => {
    const empty = new VirtualizeController(host(), {
      container: () => scroller(0, 320),
      count: () => 0,
      estimate: () => 32,
    })
    expect(empty.visible()).toEqual({ first: 0, last: 0 })
    const flat = new VirtualizeController(host(), {
      container: () => scroller(0, 0),
      count: () => 50,
      estimate: () => 32,
    })
    expect(flat.visible()).toEqual({ first: 0, last: 0 })
  })

  test('measured rows are read by what they came to', () => {
    const row = { getBoundingClientRect: () => ({ height: 160 }) } as unknown as HTMLElement
    const controller = new VirtualizeController(host(), {
      container: () => scroller(0, 320),
      count: () => 100,
      estimate: () => 32,
      rows: () => [{ element: row, index: 0 }],
    })
    controller.hostUpdated()
    // One row of 160, then five of 32 fill the rest of 320.
    expect(controller.visible()).toEqual({ first: 0, last: 6 })
  })

  test('says how much of the set is below the box', () => {
    const controller = new VirtualizeController(host(), {
      container: () => scroller(1000, 320),
      count: () => 100,
      estimate: () => 32,
    })
    expect(controller.remaining()).toBe(3200 - 1320)
    const end = new VirtualizeController(host(), {
      container: () => scroller(2880, 320),
      count: () => 100,
      estimate: () => 32,
    })
    expect(end.remaining()).toBe(0)
  })
})

describe('the spacers around a row kept for focus', () => {
  const controllerAt = (scrollTop: number) => {
    const controller = new VirtualizeController(host(), {
      container: () =>
        ({
          addEventListener: () => {},
          clientHeight: 320,
          removeEventListener: () => {},
          scrollTop,
        }) as unknown as HTMLElement,
      count: () => 1000,
      estimate: () => 32,
    })
    controller.measure()
    return controller
  }

  test("are the window's own when nothing is kept, or the kept row is inside it", () => {
    const controller = controllerAt(3200)
    const { after, before } = controller.window
    expect(controller.spacers()).toEqual({ after, before })
    expect(controller.spacers(100)).toEqual({ after, before })
  })

  test("give up the kept row's room on its side", () => {
    const controller = controllerAt(3200)
    const { after, before } = controller.window
    expect(controller.spacers(2)).toEqual({ after, before: before - 32 })
    expect(controller.spacers(900)).toEqual({ after: after - 32, before })
  })
})

describe('taking a reader to an item', () => {
  const scroller = (scrollTop: number, clientHeight: number) =>
    ({
      addEventListener: () => {},
      clientHeight,
      removeEventListener: () => {},
      scrollTop,
    }) as unknown as HTMLElement

  const at = (container: HTMLElement) =>
    new VirtualizeController(host(), {
      container: () => container,
      count: () => 10_000,
      estimate: () => 32,
    })

  test('puts the item at the start, the center or the end of the box', () => {
    const container = scroller(0, 320)
    const controller = at(container)
    controller.reveal(500, 0, { align: 'start' })
    expect(container.scrollTop).toBe(500 * 32)
    controller.reveal(500, 0, { align: 'end' })
    expect(container.scrollTop).toBe(501 * 32 - 320)
    controller.reveal(500, 0, { align: 'center' })
    expect(container.scrollTop).toBe(500 * 32 - (320 - 32) / 2)
  })

  test('never scrolls above the top of the set', () => {
    const container = scroller(400, 320)
    at(container).reveal(0, 0, { align: 'center' })
    expect(container.scrollTop).toBe(0)
  })

  test('hands a smooth scroll to the platform', () => {
    const asked: ScrollToOptions[] = []
    const container = {
      ...scroller(0, 320),
      scrollTo: (options: ScrollToOptions) => asked.push(options),
    } as unknown as HTMLElement
    at(container).reveal(10, 0, { align: 'start', behavior: 'smooth' })
    expect(asked).toEqual([{ behavior: 'smooth', top: 320 }])
  })

  test('says where an item starts', () => {
    expect(at(scroller(0, 320)).offsetOf(7)).toBe(224)
  })
})

describe('a uniform set of rows shorter than the estimate', () => {
  /* The straight line with its rows offered and `measured` off, which is
     Virtual List's default. Rows of 21 against an estimate of 32 covered two
     thirds of the room they were counted for, so the window stopped short of
     the bottom of the box and the last rows were never drawn. */
  const uniformOf = (box: ReturnType<typeof scroller>, height: number, count = 5000) => {
    const owner = host()
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => count,
      estimate: () => 32,
      measured: () => false,
      overscan: 0,
      rows: () => drawn(Array(12).fill(height), controller.window.first),
    })
    return { controller, owner }
  }

  test('fills the box, read once from the rows it drew', () => {
    const box = scroller(0, 300)
    const { controller } = uniformOf(box, 21)
    controller.measure()
    // Placed by the estimate: ten rows of 32 for a box of 300.
    expect(controller.window.last).toBe(10)
    controller.hostUpdated()
    // Read at 21, fifteen rows fill it, and the spacer after them counts 21 each.
    expect(controller.window.last).toBe(15)
    expect(controller.window.after).toBe((5000 - 15) * 21)
    expect(controller.sizeOf(4999)).toBe(21)
  })

  test('reaches the last row at the end of the scroll', () => {
    const box = scroller(0, 300)
    const { controller } = uniformOf(box, 21)
    controller.measure()
    controller.hostUpdated()
    controller.reveal(4999)
    controller.measure()
    expect(box.scrollTop).toBe(5000 * 21 - 300)
    expect(controller.window.last).toBe(5000)
    expect(controller.window.after).toBe(0)
  })

  test('keeps the item at the top of the box where the line moves', () => {
    const box = scroller(3200, 300)
    const { controller } = uniformOf(box, 16)
    controller.measure()
    expect(controller.window.first).toBe(100)
    controller.hostUpdated()
    expect(box.scrollTop).toBe(1600)
    expect(controller.window.first).toBe(100)
  })

  test('reads once, and again only for a new estimate or a forgotten set', () => {
    const box = scroller(0, 300)
    let height = 21
    const owner = host()
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 100,
      estimate: () => 32,
      measured: () => false,
      overscan: 0,
      rows: () => drawn([height, height]),
    })
    controller.measure()
    controller.hostUpdated()
    height = 40
    controller.hostUpdated()
    expect(controller.sizeOf(0)).toBe(21)
    controller.forget()
    controller.hostUpdated()
    expect(controller.sizeOf(0)).toBe(40)
  })

  test('rows with no height say nothing, and rows that match change nothing', () => {
    const box = scroller(0, 300)
    const flat = uniformOf(box, 0)
    flat.controller.measure()
    flat.controller.hostUpdated()
    expect(flat.controller.sizeOf(0)).toBe(32)
    const even = uniformOf(scroller(0, 300), 32)
    even.controller.measure()
    const updates = even.owner.updates
    even.controller.hostUpdated()
    expect(even.owner.updates).toBe(updates)
  })
})

describe('a measured set of short rows', () => {
  test('draws the last row at the end of the scroll with no space after it', () => {
    const box = scroller(0, 300)
    const controller = new VirtualizeController(host(), {
      container: () => box,
      count: () => 500,
      estimate: () => 32,
      overscan: 0,
      rows: () => drawn(Array(30).fill(18), controller.window.first),
    })
    controller.measure()
    controller.hostUpdated()
    controller.reveal(499)
    controller.measure()
    controller.hostUpdated()
    controller.reveal(499)
    controller.measure()
    expect(controller.window.last).toBe(500)
    expect(controller.window.after).toBe(0)
  })
})

describe('asking for more near the end', () => {
  test('answers once a reader is within one screen of the end, once per length', () => {
    let count = 100
    const box = scroller(0, 320)
    const controller = new VirtualizeController(host(), {
      container: () => box,
      count: () => count,
      estimate: () => 32,
    })
    expect(controller.endInSight()).toBe(false)
    box.scrollTop = 3200 - 640
    expect(controller.endInSight()).toBe(true)
    expect(controller.endInSight()).toBe(false)
    count = 200
    expect(controller.endInSight()).toBe(false)
    box.scrollTop = 6400 - 640
    expect(controller.endInSight()).toBe(true)
  })

  test('asks nothing of a box with no height or a set with no items', () => {
    expect(
      new VirtualizeController(host(), {
        container: () => scroller(0, 0),
        count: () => 10,
        estimate: () => 32,
      }).endInSight(),
    ).toBe(false)
    expect(
      new VirtualizeController(host(), {
        container: () => scroller(0, 320),
        count: () => 0,
        estimate: () => 32,
      }).endInSight(),
    ).toBe(false)
  })

  test('is kept for the length a host passes', () => {
    const controller = new VirtualizeController(host(), {
      container: () => scroller(0, 320),
      count: () => 5,
      estimate: () => 32,
    })
    expect(controller.endInSight(40)).toBe(true)
    expect(controller.endInSight(40)).toBe(false)
    expect(controller.endInSight(60)).toBe(true)
  })
})

/**
 * A box that keeps the listeners it is given, so a test can scroll it and
 * touch it the way a reader does.
 */
const touchable = (scrollTop: number, clientHeight: number) => {
  const listeners = new Map<string, () => void>()
  const box = {
    addEventListener: (type: string, listener: () => void) => {
      listeners.set(type, listener)
    },
    clientHeight,
    removeEventListener: (type: string) => {
      listeners.delete(type)
    },
    scrollTop,
    setAttribute: () => {},
  } as unknown as HTMLElement & { scrollTop: number }
  return { box, fire: (type: string) => listeners.get(type)?.() }
}

/** Longer than the controller waits before it takes a scroll to have ended. */
const still = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 200))

describe('a reader in the middle of a fling', () => {
  /* The controller attaches its listeners once it has an observer, which it
     makes when connected, and there is no ResizeObserver outside a browser. */
  const real = globalThis.ResizeObserver
  afterEach(() => {
    globalThis.ResizeObserver = real
  })
  const connected = (
    box: HTMLElement,
    rows: () => ReturnType<typeof drawn>,
    anchor?: () => boolean,
  ): VirtualizeController => {
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    const controller = new VirtualizeController(host(), {
      ...(anchor ? { anchor } : {}),
      container: () => box,
      count: () => 1000,
      estimate: () => 10,
      overscan: 0,
      rows,
    })
    controller.hostConnected()
    controller.measure()
    return controller
  }

  test('gives a line the host drew above the set its room out of the spacer', async () => {
    const { box, fire } = touchable(500, 100)
    const controller = connected(box, () => [])
    box.scrollTop = 450
    fire('scroll')
    expect(controller.displace(40)).toBe(true)
    expect(box.scrollTop).toBe(450)
    // Forty short of the room its items take, which the line has.
    expect(controller.window.before - controller.window.first * 10).toBe(-40)

    await still()
    controller.hostUpdated()
    expect(box.scrollTop).toBe(490)
    expect(controller.window.before).toBe(controller.window.first * 10)
    // At rest, the host puts its reader back itself.
    expect(controller.displace(-40)).toBe(false)
  })

  test('holds a correction in the spacer, and writes the scroll offset once the box is still', async () => {
    /* A row above the reader turning out taller moves them down. Written to
       the scroll offset during a fling, the correction ends the fling on iOS,
       so the spacer above the window takes it until the box stops. */
    const { box, fire } = touchable(500, 100)
    let rows: ReturnType<typeof drawn> = []
    const controller = connected(box, () => rows)
    box.scrollTop = 450
    fire('scroll')
    rows = drawn([30], 40)
    controller.hostUpdated()
    expect(box.scrollTop).toBe(450)
    expect(controller.scrolling()).toBe(true)
    // Item 45 is still where the reader sees it: twenty further down, less the twenty held.
    expect(controller.offsetOf(45)).toBe(450)

    await still()
    // Squared after the render that takes the twenty out of the spacer.
    controller.hostUpdated()
    expect(box.scrollTop).toBe(470)
    expect(controller.offsetOf(45)).toBe(470)
    expect(controller.scrolling()).toBe(false)
    controller.hostDisconnected()
  })

  test('counts a finger on the box, and a move whose scroll event has not arrived', async () => {
    const { box, fire } = touchable(500, 100)
    const controller = connected(box, () => [])
    expect(controller.scrolling()).toBe(false)
    box.scrollTop = 480
    expect(controller.scrolling()).toBe(true)
    fire('scroll')
    fire('touchstart')
    await still()
    // iOS keeps scrolling after the finger lifts, so the finger is what counts.
    expect(controller.scrolling()).toBe(true)
    fire('touchend')
    expect(controller.scrolling()).toBe(false)
    controller.hostDisconnected()
  })

  test('does not hold the slot for a scroll that is not a touch', () => {
    const { box, fire } = touchable(500, 100)
    const controller = connected(box, () => [])
    box.scrollTop = 520
    fire('scroll')
    expect(controller.scrolling()).toBe(true)
    expect(controller.holdsSlot()).toBe(false)
    controller.hostDisconnected()
  })

  test('holds the rows it has while the box moves under a finger, and draws the next window once it is still', async () => {
    /* A row drawn or taken out while the box moves ends the touch on iOS, so a
       touched list draws two boxes past each edge, keeps those rows while the
       rows cover the box, and moves the window once the box is still. */
    const { box, fire } = touchable(500, 100)
    const controller = connected(box, () => [])
    fire('touchstart')
    box.scrollTop = 520
    fire('scroll')
    expect(controller.holdsSlot()).toBe(true)
    // Two boxes of 100 pixels past each edge, which is 20 rows at 10.
    expect([controller.window.first, controller.window.last]).toEqual([32, 82])
    for (const top of [600, 700]) {
      box.scrollTop = top
      fire('scroll')
      expect([controller.window.first, controller.window.last]).toEqual([32, 82])
      // The spacers still carry the room of the rows that are not drawn.
      expect(controller.window.before).toBe(320)
      expect(controller.window.after).toBe(9180)
    }
    // Past the rows drawn, it draws again.
    box.scrollTop = 900
    fire('scroll')
    expect([controller.window.first, controller.window.last]).toEqual([70, 120])
    box.scrollTop = 880
    fire('scroll')
    box.scrollTop = 800
    fire('scroll')
    expect([controller.window.first, controller.window.last]).toEqual([70, 120])
    fire('touchend')
    await still()
    expect([controller.window.first, controller.window.last]).toEqual([60, 110])
    controller.hostDisconnected()
  })

  test('holds the rows of a waterfall while the box moves under a finger', async () => {
    const { box, fire } = touchable(200, 100)
    const waterfall = new Waterfall()
    waterfall.lanes = 3
    globalThis.ResizeObserver = class {
      disconnect(): void {}
      observe(): void {}
    } as unknown as typeof ResizeObserver
    const controller = new VirtualizeController(host(), {
      container: () => box,
      count: () => 300,
      estimate: () => 20,
      overscan: 0,
      rows: () => [],
      waterfall: () => waterfall,
    })
    controller.hostConnected()
    controller.measure()
    fire('touchstart')
    box.scrollTop = 220
    fire('scroll')
    const held = [controller.window.first, controller.window.last]
    for (const top of [250, 280]) {
      box.scrollTop = top
      fire('scroll')
      expect([controller.window.first, controller.window.last]).toEqual(held)
    }
    controller.hostDisconnected()
  })

  test('holds a waterfall whose columns are different heights', async () => {
    /* Item 0 is tall, the rest short. The next item starts in a short column
       above the bottom of the tall one, so the hold reads how far the drawn
       items reach, the furthest of their ends. */
    const { box, fire } = touchable(0, 100)
    const waterfall = new Waterfall()
    waterfall.lanes = 3
    globalThis.ResizeObserver = class {
      disconnect(): void {}
      observe(): void {}
    } as unknown as typeof ResizeObserver
    const rows = drawn([400, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20])
    const controller = new VirtualizeController(host(), {
      container: () => box,
      count: () => 300,
      estimate: () => 20,
      overscan: 0,
      rows: () => rows,
      waterfall: () => waterfall,
    })
    controller.hostConnected()
    controller.measure()
    controller.hostUpdated()
    fire('touchstart')
    box.scrollTop = 10
    fire('scroll')
    const held = [controller.window.first, controller.window.last]
    box.scrollTop = 40
    fire('scroll')
    expect([controller.window.first, controller.window.last]).toEqual(held)
    controller.hostDisconnected()
  })

  test('counts what a clamp has already moved, near the end of the set', () => {
    /* Rows above the reader drawn shorter than their estimates shrink the
       content, and near the end the box pulls its offset up by part of the
       same difference. The item stays 10 above the top of the box. */
    const { box, fire } = touchable(0, 100)
    let rows: ReturnType<typeof drawn> = []
    const controller = connected(box, () => rows)
    box.scrollTop = 500
    fire('scroll')
    expect(controller.offsetOf(49) - box.scrollTop).toBe(-10)
    rows = drawn([4, 4, 4, 4], 45)
    box.scrollTop = 490
    Object.assign(box, { scrollHeight: 590 })
    controller.hostUpdated()
    expect(controller.offsetOf(49) - box.scrollTop).toBe(-10)
    controller.hostDisconnected()
  })

  test('leaves the reader to a host whose anchor answers false', () => {
    const { box } = touchable(500, 100)
    let rows: ReturnType<typeof drawn> = []
    const controller = connected(
      box,
      () => rows,
      () => false,
    )
    rows = drawn([30], 40)
    controller.hostUpdated()
    expect(box.scrollTop).toBe(500)
    expect(controller.offsetOf(50)).toBe(520)
    controller.hostDisconnected()
  })

  test('leaves it the scroll offset when the straight line is first read, too', () => {
    /* A log kept at its newest line read this write as its reader leaving. */
    const box = scroller(640, 100)
    const controller = new VirtualizeController(host(), {
      anchor: () => false,
      container: () => box,
      count: () => 1000,
      estimate: () => 32,
      measured: () => false,
      overscan: 0,
      rows: () => drawn([18, 18, 18, 18], 20),
    })
    controller.measure()
    controller.hostUpdated()
    expect(box.scrollTop).toBe(640)
  })

  test('asks for an update when its host comes back to the page, and not the first time', () => {
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    const owner = host()
    const controller = new VirtualizeController(owner, {
      container: () => null,
      count: () => 10,
      estimate: () => 10,
    })
    controller.hostConnected()
    expect(owner.updates).toBe(0)
    controller.hostDisconnected()
    controller.hostConnected()
    expect(owner.updates).toBe(1)
    controller.hostDisconnected()
  })
})

/* A waterfall: items down several columns, each under the column that ends
   highest. The window is every item that reaches into the box. */
describe('a set laid out as a waterfall', () => {
  const laid = (scrollTop: number, heights: number[] = []) => {
    const owner = host()
    const box = scroller(scrollTop, 100)
    const waterfall = new Waterfall()
    waterfall.lanes = 3
    let rows = drawn(heights)
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 300,
      estimate: () => 20,
      overscan: 0,
      rows: () => rows,
      waterfall: () => waterfall,
    })
    controller.measure()
    return {
      box,
      controller,
      owner,
      redraw: (next: number[], from = 0) => {
        rows = drawn(next, from)
        controller.hostUpdated()
      },
      waterfall,
    }
  }

  test('draws every item that reaches into the box, a line of three at a time', () => {
    // Every item at 20, three to a line: the box of 100 holds five lines.
    const { controller } = laid(0)
    expect(controller.window).toEqual({ after: 1900, before: 0, first: 0, last: 15 })
    // The set is as long as its longest column.
    expect(controller.offsetOf(300)).toBe(2000)
    const { controller: down } = laid(200)
    expect(down.window.first).toBe(30)
    expect(down.visible()).toEqual({ first: 30, last: 45 })
  })

  test('places each item by its measured height, and asks for the render that moves it', () => {
    const { controller, owner, waterfall, redraw } = laid(0)
    const asked = owner.updates
    redraw([90, 10, 10, 10, 10])
    // Items 1 and 2 are short, so items 3 and 4 go under them.
    expect([3, 4, 5].map((at) => waterfall.lane(at))).toEqual([1, 2, 1])
    expect(controller.offsetOf(5)).toBe(20)
    expect(owner.updates).toBeGreaterThan(asked)
  })

  test('scrolls to an item where its column puts it', () => {
    const { box, controller } = laid(0)
    controller.reveal(31, 0, { align: 'start' })
    expect(box.scrollTop).toBe(200)
  })

  test('is not laid out by a list that measures one column', () => {
    const box = scroller(0, 100)
    const controller = new VirtualizeController(host(), {
      container: () => box,
      count: () => 300,
      estimate: () => 20,
      overscan: 0,
      rows: () => [],
    })
    controller.measure()
    expect(controller.window.last).toBe(5)
    expect(controller.offsetOf(300)).toBe(6000)
  })
})

/* Each item counts the gap after it as part of its own height, so the room an
   item takes is its row and its gap. A gap changed after rows were read was
   left out of both: the straight line kept the height it sampled with the old
   gap, and every measured height kept the old gap inside it. The spacers then
   disagreed with the rows drawn between them, so the set grew or shrank as the
   window did, and in WebKit End on a list of 1,000 left the last row 72 pixels
   below the box. */
describe('a gap that changes after the rows were read', () => {
  test('moves the straight line with it', () => {
    const owner = host()
    const box = scroller(0, 100)
    let gap = 0
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 100,
      estimate: () => 32,
      gap: () => gap,
      measured: () => false,
      overscan: 0,
      rows: () => drawn([32, 32, 32, 32]),
    })
    controller.measure()
    controller.hostUpdated()
    expect(controller.window.after).toBe((100 - controller.window.last) * 32)

    gap = 12
    controller.measure()
    expect(controller.window.after).toBe((100 - controller.window.last) * 44)
  })

  test('moves every measured height with it, drawn or not', () => {
    const owner = host()
    const box = scroller(0, 100)
    let gap = 0
    let rows = drawn([32, 32, 32, 32])
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 100,
      estimate: () => 32,
      gap: () => gap,
      overscan: 0,
      rows: () => rows,
    })
    controller.measure()
    controller.hostUpdated()
    expect(controller.sizeOf(3)).toBe(32)

    // Fewer rows fit once the gap grows, so the fourth is no longer drawn.
    gap = 12
    rows = drawn([32, 32, 32])
    controller.measure()
    controller.hostUpdated()
    expect([controller.sizeOf(0), controller.sizeOf(3)]).toEqual([44, 44])
  })

  test('keeps the reader on the item they were on', () => {
    const owner = host()
    const box = scroller(640, 100)
    let gap = 0
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 1000,
      estimate: () => 32,
      gap: () => gap,
      measured: () => false,
      overscan: 0,
      rows: () => drawn([32, 32, 32, 32], 20),
    })
    controller.measure()
    controller.hostUpdated()
    // Item 20 at the top of the box, at 20 rows of 32.
    expect(Math.floor(box.scrollTop / 32)).toBe(20)

    gap = 12
    controller.measure()
    controller.hostUpdated()
    expect(box.scrollTop).toBe(20 * 44)
  })

  test('keeps the reader on the item they were on when placed by measurement', () => {
    /* The items above the reader that were never drawn move with the gap as
       much as the measured ones do, so the reader's item is found where it
       stood with the old gap and kept there with the new one. */
    const owner = host()
    const box = scroller(640, 100)
    let gap = 0
    const controller = new VirtualizeController(owner, {
      container: () => box,
      count: () => 1000,
      estimate: () => 32,
      gap: () => gap,
      overscan: 0,
      rows: () => drawn([32, 32, 32, 32], 20),
    })
    controller.measure()
    controller.hostUpdated()
    expect(box.scrollTop).toBe(640)

    gap = 12
    controller.measure()
    controller.hostUpdated()
    expect(box.scrollTop).toBe(20 * 44)
  })
})
