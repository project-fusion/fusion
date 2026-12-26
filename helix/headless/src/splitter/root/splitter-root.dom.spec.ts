import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import {
  hasLayout,
  hasState,
  mount,
  part,
  registerDom,
  slotted,
} from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../../switch/index.js')
  await import('../index.js')
})

type Splitter = HTMLElement & { position: number; updateComplete: Promise<unknown> }

const splitter = async (attrs = ''): Promise<Splitter> => {
  const host = (await mount(`<helix-headless-splitter ${attrs}>
    <div slot="start">one</div><div slot="end">two</div>
  </helix-headless-splitter>`)) as Splitter
  await host.updateComplete
  return host
}

const separator = (host: HTMLElement): HTMLElement => part(host, 'separator') as HTMLElement

const press = async (host: Splitter, key: string): Promise<KeyboardEvent> => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key })
  separator(host).dispatchEvent(event)
  await host.updateComplete
  return event
}

describe('splitter collapsed after a resize', () => {
  test('is drawn shut, though the divider was moved by the person first', async () => {
    // The drag stands in for the divider until the consumer answers, and a
    // collapse is an answer: the pane has to be drawn at its collapsed size.
    const host = (await splitter('default-position="40" collapsible="start"')) as Splitter & {
      collapsed?: string
    }
    await press(host, 'ArrowRight')
    host.collapsed = 'start'
    await host.updateComplete

    const start = part(host, 'start') as HTMLElement
    expect(start.getAttribute('style')).toContain('--splitter-position: 0%')
  })
})

describe('splitter', () => {
  test('two panes and a divider between them', async () => {
    const host = await splitter()
    expect(slotted(host, 'start').map((one) => one.textContent)).toEqual(['one'])
    expect(slotted(host, 'end').map((one) => one.textContent)).toEqual(['two'])
    expect(separator(host)).not.toBeNull()
  })

  test('the divider is a real separator a keyboard can reach', async () => {
    // A divider only a mouse can move is unusable without one.
    const host = await splitter('default-position="40"')
    const bar = separator(host)
    expect(bar.getAttribute('role')).toBe('separator')
    expect(bar.getAttribute('tabindex')).toBe('0')
    expect(bar.getAttribute('aria-valuenow')).toBe('40')
  })

  test('the orientation announced is the way it is drawn, not the way it moves', async () => {
    /* A separator between panes laid out side by side is drawn upright, so the
       two words are opposite each other here. */
    const side = await splitter()
    expect(separator(side).getAttribute('aria-orientation')).toBe('vertical')
    const stacked = await splitter('orientation="vertical"')
    expect(separator(stacked).getAttribute('aria-orientation')).toBe('horizontal')
  })

  test('the position sizes the first pane, and never the host', async () => {
    /* The number has to reach the layout, and writing an inline style onto the
       host at upgrade is markup a server's output never had. It goes on the pane
       instead, which is an element in this shadow root. */
    const host = await splitter('default-position="30"')
    expect(part(host, 'start')?.getAttribute('style')).toContain('30%')
    expect(host.getAttribute('style')).toBeNull()
  })
})

describe('splitter keyboard', () => {
  test('the arrows move it by a step', async () => {
    const host = await splitter('default-position="50" step="5"')
    await press(host, 'ArrowRight')
    expect(host.position).toBe(55)
    await press(host, 'ArrowLeft')
    await press(host, 'ArrowLeft')
    expect(host.position).toBe(45)
  })

  test('the arrows follow the axis the panes are on', async () => {
    const host = await splitter('default-position="50" orientation="vertical" step="5"')
    await press(host, 'ArrowDown')
    expect(host.position).toBe(55)
  })

  /* The start pane is on the right of a right-to-left page, so the left
     arrow, which moves the divider left, is the one that grows it. It shrank
     it, sending the divider the opposite way to where the key points. */
  describe('on a right-to-left page', () => {
    afterEach(() => {
      document.documentElement.removeAttribute('dir')
    })

    test('the left arrow moves the divider left, growing the start pane', async () => {
      document.documentElement.dir = 'rtl'
      const host = await splitter('default-position="50" step="5"')
      await press(host, 'ArrowLeft')
      expect(host.position).toBe(55)
      await press(host, 'ArrowRight')
      await press(host, 'ArrowRight')
      expect(host.position).toBe(45)
    })

    test('while panes one above the other keep Down as down', async () => {
      document.documentElement.dir = 'rtl'
      const host = await splitter('default-position="50" orientation="vertical" step="5"')
      await press(host, 'ArrowDown')
      expect(host.position).toBe(55)
    })

    test('and the corner moves each divider the way its arrow points', async () => {
      document.documentElement.dir = 'rtl'
      const [host, within] = await nested(
        'default-position="30" step="5"',
        'orientation="vertical" default-position="60" step="5"',
      )
      const handle = corner(host) as HTMLElement
      handle.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowLeft' }),
      )
      await host.updateComplete
      await within.updateComplete
      expect([host.position, within.position]).toEqual([35, 60])
    })
  })

  test('Home and End go all the way to either end', async () => {
    // A divider that stops dead short of the edge gives a reader no way to put a
    // pane away.
    const host = await splitter('default-position="50"')
    await press(host, 'Home')
    expect(host.position).toBe(0)
    await press(host, 'End')
    expect(host.position).toBe(100)
  })

  test('and only as far as a consumer’s own bounds', async () => {
    const host = await splitter('default-position="50" max="80" min="20"')
    await press(host, 'Home')
    expect(host.position).toBe(20)
    await press(host, 'End')
    expect(host.position).toBe(80)
  })

  test('the arrows are taken, or the page scrolls under the divider', async () => {
    const host = await splitter()
    expect((await press(host, 'ArrowLeft')).defaultPrevented).toBe(true)
  })

  test('a key it does not answer is left alone', async () => {
    const host = await splitter()
    expect((await press(host, 'Tab')).defaultPrevented).toBe(false)
  })
})

describe('splitter settling', () => {
  test('says so when a key move settles', async () => {
    const host = await splitter('default-position="50" step="5"')
    let settled = ''
    host.addEventListener('helix-before-resize', (event) => {
      settled = (event as CustomEvent<{ value: string }>).detail.value
    })
    await press(host, 'ArrowRight')
    expect(settled).toBe('55')
  })

  test('declaring `position` seeds it, and the divider still moves', async () => {
    /* Control is an action: the element applies, and a consumer takes the
       decision by refusing the before event. */
    const host = await splitter('position="50" step="5"')
    let asked = ''
    host.addEventListener('helix-before-resize', (event) => {
      asked = (event as CustomEvent<{ value: string }>).detail.value
    })
    await press(host, 'ArrowRight')
    expect(asked).toBe('55')
    expect(host.position).toBe(55)
  })

  /**
   * **Refusing it takes the position and leaves the rest of the gesture.**
   *
   * The reading this replaces was that the two announcements are one decision,
   * `shutAt` computing the collapse from the position being settled, so refusing
   * the first left the second derived from a number that did not happen. That
   * holds for a splitter nobody else owns, and it reads "no" as "the gesture is
   * over", which is not what a consumer who owns the position means by it: the
   * sandbox refuses every one of these in order to *take* the decision, and
   * returning on its refusal left `panel-collapsed-size` inert two folders away.
   *
   * The collapse is honest on its own because it carries its own position: the
   * pane lands on `collapsed-size`, here 10, and never on the 0 that was
   * refused.
   */
  test('refusing the settling leaves the divider where it was, and still offers the collapse', async () => {
    const host = (await splitter('default-position="40" collapsed-size="10"')) as Splitter & {
      collapsed?: 'end' | 'start'
    }
    let asked = ''
    host.addEventListener('helix-before-resize', (event) => event.preventDefault())
    host.addEventListener('helix-before-collapse', (event) => {
      asked = (event as CustomEvent<{ value: string }>).detail.value
    })
    await press(host, 'Home')
    expect(asked).toBe('start')
    expect(host.collapsed).toBe('start')
    expect(host.position).toBe(10)
  })

  /** And the position they kept is the one it opens back to, never the refused one. */
  test('a collapse allowed over a refused resize opens back to the consumer position', async () => {
    const host = (await splitter('default-position="40" collapsed-size="10"')) as Splitter & {
      collapsed?: 'end' | 'start' | undefined
    }
    host.addEventListener('helix-before-resize', (event) => event.preventDefault())
    await press(host, 'Home')
    expect(host.collapsed).toBe('start')
    host.collapsed = undefined
    await host.updateComplete
    expect(host.position).toBe(40)
  })

  /** Refusing both is the way to take the whole gesture, and it still is. */
  test('refusing the settling and the collapse leaves the divider where it was, and open', async () => {
    const host = (await splitter('default-position="40" collapsed-size="10"')) as Splitter & {
      collapsed?: 'end' | 'start'
    }
    host.addEventListener('helix-before-resize', (event) => event.preventDefault())
    host.addEventListener('helix-before-collapse', (event) => event.preventDefault())
    await press(host, 'Home')
    expect(host.position).toBe(40)
    expect(host.collapsed).toBeUndefined()
  })

  /** And a key announces before it applies, which the corner's own arrows do. */
  test('refusing a step leaves the divider where it was', async () => {
    const host = await splitter('default-position="40" step="5"')
    host.addEventListener('helix-before-resize', (event) => event.preventDefault())
    await press(host, 'ArrowRight')
    expect(host.position).toBe(40)
  })

  test('a double click puts it back where the markup put it', async () => {
    const host = await splitter('default-position="30" step="5"')
    await press(host, 'ArrowRight')
    expect(host.position).toBe(35)
    separator(host).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await host.updateComplete
    expect(host.position).toBe(30)
  })

  /* The two requests are proposals another listener may refuse, so a consumer
     storing the layout needs the notification after each, sent once the state
     is on the element. */
  test('a settling that stood is announced again once it has happened', async () => {
    const host = await splitter('default-position="50" step="5"')
    const heard: string[] = []
    host.addEventListener('helix-resized', (event) => {
      heard.push(`${(event as CustomEvent<{ value: string }>).detail.value}@${host.position}`)
      expect(event.cancelable).toBe(false)
    })
    await press(host, 'ArrowRight')
    expect(heard).toEqual(['55@55'])
  })

  test('and a refused one is not, while the collapse it reached still is', async () => {
    const host = (await splitter('default-position="40" collapsed-size="10"')) as Splitter & {
      collapsed?: 'end' | 'start'
    }
    host.addEventListener('helix-before-resize', (event) => event.preventDefault())
    const heard: string[] = []
    host.addEventListener('helix-resized', () => heard.push('resized'))
    host.addEventListener('helix-collapse', (event) => {
      heard.push(
        `collapse ${(event as CustomEvent<{ value: string }>).detail.value}@${host.collapsed}`,
      )
    })
    await press(host, 'Home')
    expect(heard).toEqual(['collapse start@start'])
  })

  test('Enter reopening a shut pane is announced as a collapse to nothing', async () => {
    const host = (await splitter('default-position="40"')) as Splitter & {
      collapsed?: 'end' | 'start'
    }
    await press(host, 'Enter')
    const heard: string[] = []
    host.addEventListener('helix-collapse', (event) => {
      heard.push((event as CustomEvent<{ value: string }>).detail.value)
    })
    await press(host, 'Enter')
    expect(heard).toEqual([''])
    expect(host.collapsed).toBeUndefined()
  })
})

const nested = async (
  outer = '',
  inner = 'orientation="vertical"',
): Promise<[Splitter, Splitter]> => {
  const host = (await mount(`<helix-headless-splitter ${outer}>
    <div slot="start">one</div>
    <helix-headless-splitter slot="end" ${inner}>
      <div slot="start">two</div><div slot="end">three</div>
    </helix-headless-splitter>
  </helix-headless-splitter>`)) as Splitter
  const within = host.querySelector('helix-headless-splitter') as Splitter
  await host.updateComplete
  await within.updateComplete
  await host.updateComplete
  return [host, within]
}

const corner = (host: HTMLElement): HTMLElement | null =>
  (host.shadowRoot?.querySelector('[part="corner"]') ?? null) as HTMLElement | null

const grab = async (host: Splitter, handle: HTMLElement, type: string): Promise<PointerEvent> => {
  const event = new (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent(
    type,
    { bubbles: true, cancelable: true },
  ) as PointerEvent
  handle.dispatchEvent(event)
  await host.updateComplete
  return event
}

describe('splitter crossings', () => {
  test('the outer one draws the corner, and the nested one does not', async () => {
    // It has to be the outer: the crossing is on a pane's edge, and a pane is
    // `overflow: auto`, so a handle centered there is cut in half by the pane it
    // belongs to.
    const [host, within] = await nested()
    expect(corner(host)).not.toBeNull()
    expect(corner(within)).toBeNull()
  })

  test('a right press on the corner starts no drag', async () => {
    const [host, within] = await nested()
    corner(host)?.dispatchEvent(
      new (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent(
        'pointerdown',
        { bubbles: true, button: 2, cancelable: true },
      ),
    )
    await host.updateComplete
    expect([hasState(host, 'dragging'), hasState(within, 'dragging')]).toEqual([false, false])
  })

  test('the corner is named, and named for what it does rather than what it is', async () => {
    /* It moves both dividers at once, which no other control here does, and it
       is a bare box with a `role="separator"`: a reader arrowing onto it is
       told "separator" twice over unless this says which one it is.

       It cannot be asserted on the server, because a crossing only exists once
       a nested splitter has registered itself with the one outside it, and that
       is a client-side pass over a tree the server does not have.

       A phrase the component does not default to, `cornerLabel` holding "Resize
       both", so a template writing that literal would not satisfy this. */
    const [host] = await nested('corner-label="Move both edges"')
    expect(corner(host)?.getAttribute('aria-label')).toBe('Move both edges')
  })

  test('it sits where the two dividers cross, on both their numbers', async () => {
    const [host] = await nested('default-position="30"', 'orientation="vertical" position="65"')
    const handle = corner(host) as HTMLElement
    expect(handle.getAttribute('style')).toContain('--splitter-position: 30%')
    expect(handle.getAttribute('style')).toContain('--splitter-corner-at: 65%')
  })

  test('it follows the nested divider as that one moves', async () => {
    const [host, within] = await nested('default-position="30"', 'orientation="vertical" step="5"')
    const bar = part(within, 'separator') as HTMLElement
    bar.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown' }),
    )
    await within.updateComplete
    await host.updateComplete
    expect((corner(host) as HTMLElement).getAttribute('style')).toContain(
      '--splitter-corner-at: 55%',
    )
  })

  test('parallel dividers never meet, so there is no corner', async () => {
    const [host] = await nested('', '')
    expect(corner(host)).toBeNull()
  })

  test('a nested splitter that leaves takes its corner with it', async () => {
    const [host, within] = await nested()
    within.remove()
    await host.updateComplete
    expect(corner(host)).toBeNull()
  })

  test('each arrow moves the splitter whose axis it points along', async () => {
    const [host, within] = await nested(
      'default-position="30" step="5"',
      'orientation="vertical" default-position="60" step="5"',
    )
    const handle = corner(host) as HTMLElement
    const press = async (key: string): Promise<KeyboardEvent> => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key })
      handle.dispatchEvent(event)
      await host.updateComplete
      await within.updateComplete
      return event
    }
    await press('ArrowRight')
    expect([host.position, within.position]).toEqual([35, 60])
    await press('ArrowUp')
    expect([host.position, within.position]).toEqual([35, 55])
    expect((await press('Tab')).defaultPrevented).toBe(false)
  })

  test('a double click on the corner puts both dividers back', async () => {
    // The corner sits against the host rather than inside the separator, so
    // none of this arrives by bubbling.
    const [host, within] = await nested(
      'default-position="30" step="5"',
      'orientation="vertical" default-position="60" step="5"',
    )
    const handle = corner(host) as HTMLElement
    handle.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowRight' }),
    )
    handle.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowUp' }),
    )
    await host.updateComplete
    await within.updateComplete
    expect([host.position, within.position]).toEqual([35, 55])
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    await host.updateComplete
    await within.updateComplete
    expect([host.position, within.position]).toEqual([30, 60])
  })

  test('nothing moves until something is pressed', async () => {
    // The move handler runs on every pointer event the handle sees, so the
    // origin taken at `pointerdown` is what says a drag is under way. Without
    // it a bare hover resizes.
    const [host, within] = await nested(
      'default-position="30"',
      'orientation="vertical" default-position="60"',
    )
    const handle = corner(host) as HTMLElement
    await grab(host, handle, 'pointermove')
    expect([host.position, within.position]).toEqual([30, 60])
  })

  test('the divider underneath never starts its own drag from the same press', async () => {
    // Pointer capture would then send every later event to the divider, so the
    // corner's `pointerup` never arrives and it keeps resizing with no button
    // held. The corner is a sibling and stops its events either way.
    const [host] = await nested()
    let pressed = 0
    ;(part(host, 'separator') as HTMLElement).addEventListener('pointerdown', () => {
      pressed += 1
    })
    await grab(host, corner(host) as HTMLElement, 'pointerdown')
    expect(pressed).toBe(0)
  })
})

describe('splitter while it moves', () => {
  test('the divider says it is moving, and stops when it settles', async () => {
    // `:hover` cannot carry this: a drag captures the pointer, and a fast one
    // leaves an eight pixel target behind.
    const host = await splitter()
    const bar = separator(host)
    expect(bar.hasAttribute('data-dragging')).toBe(false)
    await grab(host, bar, 'pointerdown')
    expect(bar.hasAttribute('data-dragging')).toBe(true)
    await grab(host, bar, 'pointerup')
    expect(separator(host).hasAttribute('data-dragging')).toBe(false)
  })

  /* A part on the divider was all a page could select, so a sandbox that
     forwards a splitter as a part had nothing to say a drag with. */
  test('the host says so as `:state(dragging)`', async () => {
    const host = await splitter()
    const bar = separator(host)
    await grab(host, bar, 'pointerdown')
    const during = hasState(host, 'dragging')
    await grab(host, bar, 'pointerup')
    expect([during, hasState(host, 'dragging')]).toEqual([true, false])
  })

  test('a right press starts no drag', async () => {
    const host = await splitter()
    const bar = separator(host)
    bar.dispatchEvent(
      new (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent(
        'pointerdown',
        { bubbles: true, button: 2, cancelable: true },
      ),
    )
    await host.updateComplete
    expect(bar.hasAttribute('data-dragging')).toBe(false)
  })

  test('a keyboard move never reads as a drag', async () => {
    const host = await splitter('default-position="50" step="5"')
    await press(host, 'ArrowRight')
    expect(separator(host).hasAttribute('data-dragging')).toBe(false)
  })

  test('a corner lights both dividers, including the one under nobody', async () => {
    const [host, within] = await nested()
    const handle = corner(host) as HTMLElement
    await grab(host, handle, 'pointerdown')
    await within.updateComplete
    expect(separator(host).hasAttribute('data-dragging')).toBe(true)
    expect((part(within, 'separator') as HTMLElement).hasAttribute('data-dragging')).toBe(true)
    await grab(host, handle, 'pointerup')
    await within.updateComplete
    expect(separator(host).hasAttribute('data-dragging')).toBe(false)
    expect((part(within, 'separator') as HTMLElement).hasAttribute('data-dragging')).toBe(false)
  })

  test('the corner reports the divider whose value it carries', async () => {
    // It moves both, and ARIA has no role for that, so the axis it names has to
    // be the axis of the number it names.
    const [host] = await nested('default-position="30"', 'orientation="vertical" position="65"')
    const handle = corner(host) as HTMLElement
    expect(handle.getAttribute('aria-valuenow')).toBe('65')
    expect(handle.getAttribute('aria-orientation')).toBe('horizontal')
  })

  /* One number could not say where a handle moving two dividers stood, so a
     reader heard one of them and not the other. */
  test('the corner says where both dividers stand', async () => {
    const [host] = await nested('default-position="30"', 'orientation="vertical" position="65"')
    expect((corner(host) as HTMLElement).getAttribute('aria-valuetext')).toBe(
      '30% across, 65% down',
    )
  })
})

describe('a splitter given a bound as a length', () => {
  /* The box, stated. happy-dom lays nothing out, so a length has nothing to
     resolve against and every one of these would fall back; the width is what
     the arithmetic is about, so it is the thing to state. */
  const sized = async (attrs: string, width: number): Promise<Splitter> => {
    const host = await splitter(attrs)
    host.getBoundingClientRect = () => ({ height: 400, width }) as DOMRect
    return host
  }

  test('a percentage minimum is a different distance at different widths, which is the fault', async () => {
    // Twenty per cent of 1400 is 280 and twenty per cent of 500 is 100. The
    // number a consumer picked was about how much text fits, and only one of
    // these two answers holds it.
    const wide = await sized('min="20" default-position="0" step="5"', 1400)
    const narrow = await sized('min="20" default-position="0" step="5"', 500)
    await press(wide, 'Home')
    await press(narrow, 'Home')
    expect({
      narrowPixels: (narrow.position / 100) * 500,
      widePixels: (wide.position / 100) * 1400,
    }).toEqual({ narrowPixels: 100, widePixels: 280 })
  })

  test('a length minimum is the same distance at both, which is the point', async () => {
    const wide = await sized('min="280px" default-position="0" step="5"', 1400)
    const narrow = await sized('min="280px" default-position="0" step="5"', 500)
    await press(wide, 'Home')
    await press(narrow, 'Home')
    expect({
      narrowPixels: Math.round((narrow.position / 100) * 500),
      widePixels: Math.round((wide.position / 100) * 1400),
    }).toEqual({ narrowPixels: 280, widePixels: 280 })
  })

  test("rem is resolved against the root, so a bound tracks the reader's text size", async () => {
    const host = await sized('min="10rem" default-position="0" step="5"', 800)
    await press(host, 'Home')
    // 10rem at the default 16px root is 160px, which is a fifth of 800.
    expect(Math.round(host.position)).toBe(20)
  })
})

describe('a splitter told to choose its own axis', () => {
  /* The observation, stated rather than laid out. happy-dom computes no
     geometry, so a `ResizeObserver` here would report nothing and never fire;
     what is under test is not the arithmetic of comparing a width to a
     threshold but that a turn reaches all three of the things that have to turn
     with it. The carousel specs state `offsetLeft` for the same reason. */
  const stack = async (host: Splitter, stacked: boolean): Promise<void> => {
    ;(host as unknown as { stacked: boolean }).stacked = stacked
    await host.updateComplete
  }

  test('auto rests horizontal, so a splitter with room behaves as it always did', async () => {
    const host = await splitter('orientation="auto" default-position="50" step="5"')
    await press(host, 'ArrowRight')
    expect({
      announced: separator(host).getAttribute('aria-orientation'),
      mirrored: host.dataset.axis,
      position: host.position,
    }).toEqual({ announced: 'vertical', mirrored: undefined, position: 55 })
  })

  /* The whole reason this is a value and not a media query: turning a splitter
     is three changes at once, and a stylesheet can only make one of them. A
     CSS-only version looks stacked and behaves side by side, with the arrow
     keys moving the wrong way and the accessibility tree saying something
     untrue. */
  test('the arrow keys, the announcement and the mirrored axis turn together', async () => {
    const host = await splitter('orientation="auto" default-position="50" step="5"')
    await stack(host, true)
    await press(host, 'ArrowRight')
    const sideways = host.position
    await press(host, 'ArrowDown')
    expect({
      announced: separator(host).getAttribute('aria-orientation'),
      mirrored: host.dataset.axis,
      movedOnTheNewAxis: host.position,
      refusedTheOldOne: sideways,
    }).toEqual({
      announced: 'horizontal',
      mirrored: 'vertical',
      movedOnTheNewAxis: 55,
      refusedTheOldOne: 50,
    })
  })

  test('turning back takes the mirrored attribute off, a host keeping no stale state', async () => {
    const host = await splitter('orientation="auto"')
    await stack(host, true)
    await stack(host, false)
    expect({
      announced: separator(host).getAttribute('aria-orientation'),
      mirrored: host.dataset.axis,
    }).toEqual({ announced: 'vertical', mirrored: undefined })
  })

  test('an explicit orientation is never mirrored, the attribute already saying it', async () => {
    // Two sources for one truth on the host is the trap, and a page rendered
    // before hydration would flash the wrong axis on its way through.
    const host = await splitter('orientation="vertical"')
    expect(host.dataset.axis).toBeUndefined()
  })
})

describe('splitter collapsing', () => {
  test('a shut pane is gone, past whatever bounds a drag answers to', async () => {
    // The bounds keep a pane from vanishing by accident. This is the deliberate
    // version, so it goes through them.
    const host = await splitter('default-position="40" min="20" default-collapsed="start"')
    expect(host.position).toBe(0)
  })

  test('and keeps a sliver where it was asked to', async () => {
    const host = await splitter('default-collapsed="end" collapsed-size="10"')
    expect(host.position).toBe(90)
  })

  test('opening it again returns to where it was, with nothing remembering', async () => {
    const host = (await splitter('default-position="35"')) as Splitter & {
      collapsed?: 'end' | 'start' | undefined
    }
    host.collapsed = 'start'
    await host.updateComplete
    expect(host.position).toBe(0)
    host.collapsed = undefined
    await host.updateComplete
    expect(host.position).toBe(35)
  })

  test('a drag that lands on the edge latches shut, and says which pane', async () => {
    const host = await splitter('default-position="40"')
    let value = ''
    host.addEventListener('helix-before-collapse', (event) => {
      value = (event as CustomEvent<{ value: string }>).detail.value
    })
    await press(host, 'Home')
    expect(value).toBe('start')
    expect(host.hasAttribute('data-collapsed')).toBe(true)
  })

  test('a drag ending shut opens back to where the drag began, not to the edge', async () => {
    const host = (await splitter('default-position="60"')) as Splitter & {
      collapsed?: 'end' | 'start' | undefined
    }
    const bar = separator(host)
    await grab(host, bar, 'pointerdown')
    /* The moves are stood in for, a pointer drag needing a box this harness
       does not lay out. What matters is that every one of them overwrites the
       position, so by the edge the start is gone unless the press took it. */
    host.position = 20
    await host.updateComplete
    await press(host, 'Home')
    expect(host.collapsed).toBe('start')
    host.collapsed = undefined
    await host.updateComplete
    expect(host.position).toBe(60)
  })

  /* **And so does every other way of shutting one**, which is the half the
     press capture could not answer for. A key applies nothing before it
     settles, so where the divider is when the settling starts is where it was;
     read from the press alone, this reopened at the edge the resize had just
     written, under a class docstring saying a shut pane knows where to go
     back to. */
  test('a key ending shut opens back to where it was, not to the edge', async () => {
    const host = (await splitter('default-position="60"')) as Splitter & {
      collapsed?: 'end' | 'start' | undefined
    }
    await press(host, 'Home')
    expect(host.collapsed).toBe('start')
    host.collapsed = undefined
    await host.updateComplete
    expect(host.position).toBe(60)
  })

  test('and a step that lands on the edge is the same', async () => {
    const host = (await splitter('default-position="4" step="2"')) as Splitter & {
      collapsed?: 'end' | 'start' | undefined
    }
    await press(host, 'ArrowLeft')
    await press(host, 'ArrowLeft')
    expect(host.collapsed).toBe('start')
    host.collapsed = undefined
    await host.updateComplete
    expect(host.position).toBe(2)
  })

  test('and the reading is this gesture’s, never the one before it', async () => {
    /* Never cleared, the press capture outlived its own gesture and measured
       the next one: a press at 60, an hour of other work, and a key collapse
       from 20 reopened at 60. */
    const host = (await splitter('default-position="60"')) as Splitter & {
      collapsed?: 'end' | 'start' | undefined
    }
    const bar = separator(host)
    await grab(host, bar, 'pointerdown')
    await grab(host, bar, 'pointerup')
    host.position = 20
    await host.updateComplete
    await press(host, 'Home')
    expect(host.collapsed).toBe('start')
    host.collapsed = undefined
    await host.updateComplete
    expect(host.position).toBe(20)
  })

  test('any move opens it, so a shut pane is still draggable', async () => {
    const host = (await splitter('default-collapsed="start" step="5"')) as Splitter & {
      collapsed?: 'end' | 'start' | undefined
    }
    expect(host.position).toBe(0)
    await press(host, 'ArrowRight')
    expect(host.collapsed).toBeUndefined()
    expect(host.position).toBe(5)
    expect(host.hasAttribute('data-collapsed')).toBe(false)
  })

  test('a pane shut to nothing leaves no line behind, but keeps its target', async () => {
    // The divider is flush against whatever contains the splitter, and that has
    // its own edge: two lines a pixel apart with nothing between them.
    const host = await splitter('default-collapsed="start"')
    expect(separator(host).hasAttribute('data-flush')).toBe(true)
  })

  test('a pane shut to a sliver keeps its line, because a sliver is a pane', async () => {
    const host = await splitter('default-collapsed="start" collapsed-size="10"')
    expect(separator(host).hasAttribute('data-flush')).toBe(false)
  })

  test('and the line comes back the moment the pane opens', async () => {
    const host = await splitter('default-collapsed="start" step="5"')
    await press(host, 'ArrowRight')
    expect(separator(host).hasAttribute('data-flush')).toBe(false)
  })

  test('declaring `collapsed` seeds it, and the pane still collapses', async () => {
    /* Control is an action: the element applies, and a consumer takes the
       decision by refusing the before event. */
    const host = (await splitter('collapsed="start"')) as Splitter & { collapsed?: 'end' | 'start' }
    let asked = ''
    host.addEventListener('helix-before-collapse', (event) => {
      asked = (event as CustomEvent<{ value: string }>).detail.value
    })
    await press(host, 'End')
    expect(asked).toBe('end')
    expect(host.collapsed).toBe('end')
  })
})

describe('splitter under a consumer that owns the position', () => {
  const drag = async (host: Splitter, from: number, to: number): Promise<void> => {
    const bar = separator(host)
    const box = host.getBoundingClientRect()
    const at = (type: string, fraction: number) =>
      bar.dispatchEvent(
        new (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: box.left + box.width * fraction,
          clientY: box.top + box.height * fraction,
        }) as PointerEvent,
      )
    let held = false
    bar.setPointerCapture = () => {
      held = true
    }
    bar.releasePointerCapture = () => {
      held = false
    }
    bar.hasPointerCapture = () => held
    at('pointerdown', from)
    at('pointermove', to)
    at('pointerup', to)
    await host.updateComplete
  }

  /* Web Awesome's snap: a drag that comes near a written point lands on it, a
     bare number as a percentage and a length measured along the box. */
  test('a drag near a snap point lands on it, and one beyond the threshold does not', async () => {
    const host = await splitter('position="50" snap="25, 150px" snap-threshold="12"')
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ bottom: 100, height: 100, left: 0, right: 200, top: 0, width: 200 }),
    })
    await drag(host, 0.5, 0.28)
    expect(host.position).toBe(25)
    await drag(host, 0.25, 0.72)
    expect(host.position).toBe(75)
    await drag(host, 0.75, 0.4)
    expect(host.position).toBe(40)
  })

  /* Ark's onResize: a page laying something out with the panes heard nothing
     until the drag ended. */
  test('says each step of a drag as input, and the settling once', async () => {
    const host = await splitter('position="50"')
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ bottom: 100, height: 100, left: 0, right: 200, top: 0, width: 200 }),
    })
    const heard: string[] = []
    host.addEventListener('input', () => heard.push(`input ${host.position}`))
    host.addEventListener('helix-resized', () => heard.push(`resized ${host.position}`))
    await drag(host, 0.5, 0.3)
    expect(heard).toEqual(['input 30', 'resized 30'])
  })

  /* A range input sends `input` for a key as well; a keyboard step sent only
     `helix-resized`, so a page laying out with the panes missed every key. */
  test('says a key step and a double click as input, before the settling', async () => {
    const host = await splitter('default-position="50" step="5"')
    const heard: string[] = []
    host.addEventListener('input', () => heard.push(`input ${host.position}`))
    host.addEventListener('helix-resized', () => heard.push(`resized ${host.position}`))
    await press(host, 'ArrowRight')
    separator(host).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await host.updateComplete
    expect(heard).toEqual(['input 55', 'resized 55', 'input 50', 'resized 50'])
  })

  test('a splitter whose markup declared a position can still be dragged', async () => {
    /* A declared `position` is a seed, not a claim of ownership: there is
       nothing to defer to, and the drag applies like any other change.
 */
    const host = await splitter('position="50"')
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ bottom: 100, height: 100, left: 0, right: 200, top: 0, width: 200 }),
    })
    let asked = ''
    host.addEventListener('helix-before-resize', (event) => {
      asked = (event as CustomEvent<{ value: string }>).detail.value
    })
    await drag(host, 0.5, 0.25)
    expect(asked).toBe('25')
    expect(host.position).toBe(25)
  })

  test('and announces once at the end, however many times it is drawn', async () => {
    /* The divider follows the hand and says nothing until the hand lets go. It
       is drawn on every move and tells once, at the end. */
    const host = await splitter('position="50"')
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ bottom: 100, height: 100, left: 0, right: 200, top: 0, width: 200 }),
    })
    const said: string[] = []
    host.addEventListener('helix-before-resize', (event) => {
      said.push((event as CustomEvent<{ value: string }>).detail.value)
    })
    const bar = separator(host)
    const at = (type: string, fraction: number) =>
      bar.dispatchEvent(
        new (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: 200 * fraction,
          clientY: 50,
        }) as PointerEvent,
      )
    let held = false
    bar.setPointerCapture = () => {
      held = true
    }
    bar.releasePointerCapture = () => {
      held = false
    }
    bar.hasPointerCapture = () => held

    at('pointerdown', 0.5)
    at('pointermove', 0.8)
    await host.updateComplete
    // Drawn at the pointer, moved with it, and silent until it is dropped.
    expect(part(host, 'start')?.getAttribute('style')).toContain('80%')
    expect(host.position).toBe(80)
    expect(said).toEqual([])

    at('pointerup', 0.8)
    await host.updateComplete
    expect(said).toEqual(['80'])
  })

  test('and holds where it was dropped until the consumer answers', async () => {
    /* `dragging` goes false on `pointerup`. If the drawn position fell back to
       `position` there and then, the divider snapped to where the gesture began
       and jumped again a frame later when the answer arrived: a flash on every
       drag. */
    const host = await splitter('position="50"')
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ bottom: 100, height: 100, left: 0, right: 200, top: 0, width: 200 }),
    })
    const bar = separator(host)
    let held = false
    bar.setPointerCapture = () => {
      held = true
    }
    bar.releasePointerCapture = () => {
      held = false
    }
    bar.hasPointerCapture = () => held
    const at = (type: string, fraction: number) =>
      bar.dispatchEvent(
        new (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: 200 * fraction,
          clientY: 50,
        }) as PointerEvent,
      )
    at('pointerdown', 0.5)
    at('pointermove', 0.9)
    at('pointerup', 0.9)
    await host.updateComplete
    // A consumer that has not answered yet: still drawn where it was dropped.
    expect(part(host, 'start')?.getAttribute('style')).toContain('90%')

    // And the moment they do, whatever they say is what is drawn.
    host.position = 40
    await host.updateComplete
    expect(part(host, 'start')?.getAttribute('style')).toContain('40%')
  })

  test('an uncontrolled one is unchanged by the same path', async () => {
    const host = await splitter('default-position="50"')
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ bottom: 100, height: 100, left: 0, right: 200, top: 0, width: 200 }),
    })
    await drag(host, 0.5, 0.75)
    expect(host.position).toBe(75)
  })
})

describe('a press that moves nothing', () => {
  const pointer = (type: string, y = 0): PointerEvent =>
    new PointerEvent(type, { bubbles: true, clientY: y, composed: true, pointerId: 1 })

  test('announces nothing, because nothing changed', async () => {
    /* A press that settles dispatches the position the divider already had.
       Harmless where a consumer's value round-trips exactly, and not where it
       does not: the sandbox stores pixels and divides by a box, so a plain click
       rewrites a stored size from a gesture that moved nothing. */
    const host = await splitter('default-position="40"')
    const said: string[] = []
    host.addEventListener('helix-before-resize', (event) => {
      said.push((event as CustomEvent<{ value: string }>).detail.value)
    })
    const bar = separator(host)
    bar.dispatchEvent(pointer('pointerdown', 100))
    bar.dispatchEvent(pointer('pointerup', 100))
    await host.updateComplete
    expect(said).toEqual([])
  })

  test('and neither does a drag that came back to where it started', async () => {
    /* `reached === undefined` was the question asked here, which is whether the
       pointer ever moved rather than whether the divider ended anywhere new. A
       gesture out and back is the second one, and it announced. */
    const host = await splitter('default-position="40"')
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ bottom: 100, height: 100, left: 0, right: 200, top: 0, width: 200 }),
    })
    const said: string[] = []
    host.addEventListener('helix-before-resize', (event) => {
      said.push((event as CustomEvent<{ value: string }>).detail.value)
    })
    const bar = separator(host)
    const at = (type: string, fraction: number) =>
      bar.dispatchEvent(
        new (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: 200 * fraction,
          clientY: 50,
        }) as PointerEvent,
      )
    at('pointerdown', 0.4)
    at('pointermove', 0.8)
    at('pointermove', 0.4)
    at('pointerup', 0.4)
    await host.updateComplete
    expect(said).toEqual([])
  })

  test('and neither does a key that had nowhere left to go', async () => {
    // Home on a divider already at its minimum is the same announcement of a
    // number nobody changed, reached by the other door.
    const host = await splitter('default-position="40"')
    const said: string[] = []
    host.addEventListener('helix-before-resize', (event) => {
      said.push((event as CustomEvent<{ value: string }>).detail.value)
    })
    await press(host, 'Home')
    expect(said).toEqual(['0'])
    await press(host, 'Home')
    await press(host, 'ArrowLeft')
    expect(said).toEqual(['0'])
  })

  test('and neither does a double click on a divider already where it goes back to', async () => {
    const host = await splitter('default-position="40"')
    const said: string[] = []
    host.addEventListener('helix-before-resize', (event) => {
      said.push((event as CustomEvent<{ value: string }>).detail.value)
    })
    separator(host).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    await host.updateComplete
    expect(said).toEqual([])
  })

  test('and the panes go inert only while it is actually moving', async () => {
    /* A pane holds whatever a consumer slotted, and a cross-origin iframe is its
       own hit-testing world: a drag whose path crosses one can be lost to it.
       Asserted on both edges, since a pane left inert after the gesture is a
       pane nobody can click. */
    const host = await splitter('default-position="40"')
    const pane = part(host, 'start') as HTMLElement
    expect(pane.hasAttribute('data-dragging')).toBe(false)

    separator(host).dispatchEvent(pointer('pointerdown', 100))
    await host.updateComplete
    expect(pane.hasAttribute('data-dragging')).toBe(true)
    expect((part(host, 'end') as HTMLElement).hasAttribute('data-dragging')).toBe(true)

    separator(host).dispatchEvent(pointer('pointerup', 100))
    await host.updateComplete
    expect(pane.hasAttribute('data-dragging')).toBe(false)
  })
})

/**
 * The same rule at the handle that moves two dividers at once.
 *
 * The separator held it and the corner did not, so a press and a release on the
 * crossing with nothing between announced on both splitters, each carrying the
 * position it already had. Measured in Chromium 17 Sep 2026.
 *
 * **"Moved nothing" is asked of each divider and never of the gesture**, which
 * is what a handle on two axes costs: a drag along one of them moves one and
 * leaves the other exactly where it was, and the one that moved still has
 * something to say.
 */
describe('a corner gesture that moves nothing', () => {
  /** Both boxes stated, since happy-dom lays nothing out and the corner divides by them. */
  const crossing = async (): Promise<[Splitter, Splitter, HTMLElement, string[]]> => {
    const [host, within] = await nested(
      'default-position="50"',
      'orientation="vertical" default-position="50"',
    )
    for (const one of [host, within]) {
      Object.defineProperty(one, 'getBoundingClientRect', {
        value: () => ({ bottom: 400, height: 400, left: 0, right: 400, top: 0, width: 400 }),
      })
    }
    const said: string[] = []
    /* One listener, on the outer, labeled by what announced: the nested one is a
       child in the light DOM, so its events reach here by bubbling and a
       listener on each would record those twice. */
    host.addEventListener('helix-before-resize', (event) => {
      const value = (event as CustomEvent<{ value: string }>).detail.value
      said.push(`${event.target === host ? 'outer' : 'inner'} ${value}`)
    })
    return [host, within, corner(host) as HTMLElement, said]
  }

  const trace = async (
    host: Splitter,
    within: Splitter,
    handle: HTMLElement,
    path: [string, number, number][],
  ): Promise<void> => {
    for (const [type, x, y] of path) {
      handle.dispatchEvent(
        new (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
        }) as PointerEvent,
      )
    }
    await host.updateComplete
    await within.updateComplete
  }

  test('announces on neither divider, because neither moved', async () => {
    const [host, within, handle, said] = await crossing()
    await trace(host, within, handle, [
      ['pointerdown', 200, 200],
      ['pointerup', 200, 200],
    ])
    expect(said).toEqual([])
    expect([host.position, within.position]).toEqual([50, 50])
  })

  test('and on one of them where the gesture moved one of them', async () => {
    /* Along the outer divider's axis only. The corner feeds both on every step,
       so the nested one has a number from this gesture too: the one it already
       had. */
    const [host, within, handle, said] = await crossing()
    await trace(host, within, handle, [
      ['pointerdown', 200, 200],
      ['pointermove', 300, 200],
      ['pointerup', 300, 200],
    ])
    expect(said).toEqual(['outer 75'])
    expect([host.position, within.position]).toEqual([75, 50])
  })

  test('and on the nested one where that is the one that moved', async () => {
    const [host, within, handle, said] = await crossing()
    await trace(host, within, handle, [
      ['pointerdown', 200, 200],
      ['pointermove', 200, 300],
      ['pointerup', 200, 300],
    ])
    expect(said).toEqual(['inner 75'])
    expect([host.position, within.position]).toEqual([50, 75])
  })

  test('and on both where both moved', async () => {
    const [host, within, handle, said] = await crossing()
    await trace(host, within, handle, [
      ['pointerdown', 200, 200],
      ['pointermove', 300, 100],
      ['pointerup', 300, 100],
    ])
    expect(said).toEqual(['outer 75', 'inner 25'])
  })

  test('and a double click on it announces only what it actually puts back', async () => {
    /* `reset` goes straight to the settling, so a divider already sitting on its
       `default-position` is a move of zero arriving by a fourth door. The two
       presses a double click is made of are two more. */
    const [host, within, handle, said] = await crossing()
    await trace(host, within, handle, [
      ['pointerdown', 200, 200],
      ['pointermove', 200, 300],
      ['pointerup', 200, 300],
    ])
    said.length = 0
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    await host.updateComplete
    await within.updateComplete
    expect(said).toEqual(['inner 50'])
  })
})

/**
 * A splitter under a tag this package has never heard of.
 *
 * **This is the case a tag match cannot answer.** Matching
 * `'helix-splitter, helix-headless-splitter'` has a headless package naming a
 * styled one by string, and only `@fusion.dev/helix` registers the first.
 * Subclassing a headless element under a third tag is exactly what this tier
 * exists to allow and exactly what `helix/styled` itself does, and under one the
 * lookup returns null: a nested splitter with no corner and nothing saying why.
 *
 * `closestInstance` asks whether the ancestor *is* a splitter, which is true of
 * every subclass whatever it is called, and walks through shadow roots on the
 * way, which `closest` does not.
 */
describe('a splitter a consumer has subclassed', () => {
  test('still finds the one it crosses, whatever either of them is called', async () => {
    const { HelixHeadlessSplitter } = await import('./splitter-root.js')
    for (const tag of ['probe-splitter-outer', 'probe-splitter-inner']) {
      if (!customElements.get(tag)) {
        customElements.define(tag, class extends HelixHeadlessSplitter {})
      }
    }
    const host = (await mount(`<probe-splitter-outer>
      <div slot="start">one</div>
      <probe-splitter-inner slot="end" orientation="vertical">
        <div slot="start">two</div><div slot="end">three</div>
      </probe-splitter-inner>
    </probe-splitter-outer>`)) as Splitter
    const within = host.querySelector('probe-splitter-inner') as Splitter
    await host.updateComplete
    await within.updateComplete
    await host.updateComplete
    expect(corner(host)).not.toBeNull()
    expect(corner(within)).toBeNull()
  })
})

describe('a divider beside a shut pane', () => {
  test('reports a value inside its own range, and says the pane is shut', async () => {
    /* A shut pane is off the scale the divider reports, `min` to `max`, and
       the divider said 0 against a minimum of 20, which reads as broken. */
    const host = await splitter('default-collapsed="start" min="20" collapsed-label="Replié"')
    const divider = separator(host)
    const now = Number(divider.getAttribute('aria-valuenow'))
    expect(now).toBeGreaterThanOrEqual(Number(divider.getAttribute('aria-valuemin')))
    expect(now).toBeLessThanOrEqual(Number(divider.getAttribute('aria-valuemax')))
    expect(divider.getAttribute('aria-valuetext')).toBe('Replié')
  })

  /* A bare `aria-valuenow` is read as a number with no unit; the rubric's
     value text is localized and formatted. */
  test('and an open one reports its own bounds, and its share as a percentage', async () => {
    const host = await splitter('min="20" default-position="40"')
    expect(separator(host).getAttribute('aria-valuemin')).toBe('20')
    expect(separator(host).getAttribute('aria-valuetext')).toBe(
      new Intl.NumberFormat(undefined, { style: 'percent' }).format(0.4),
    )
  })
})

describe('the window splitter keys and names', () => {
  type Collapsing = Splitter & { collapsed: 'end' | 'start' | undefined }

  /* Enter is the pattern's key for collapsing the primary pane, and with
     `min` set it is the only key that reaches the collapse. */
  test('Enter collapses the start pane past min, and Enter opens it where it was', async () => {
    const host = (await splitter('default-position="60" min="20"')) as Collapsing
    await press(host, 'Enter')
    expect(host.collapsed).toBe('start')
    expect(host.position).toBe(0)
    await press(host, 'Enter')
    expect(host.collapsed).toBeUndefined()
    expect(host.position).toBe(60)
  })

  /* Zag's panels each say whether they can be collapsed. */
  test('collapsible="end" makes Enter collapse the end pane, and the start pane stops at the edge', async () => {
    const host = (await splitter('collapsible="end" default-position="60"')) as Collapsing
    await press(host, 'Enter')
    expect(host.collapsed).toBe('end')
    expect(host.position).toBe(100)
    await press(host, 'Enter')
    expect([host.collapsed, host.position]).toEqual([undefined, 60])
    await press(host, 'Home')
    expect([host.collapsed, host.position]).toEqual([undefined, 0])
  })

  test('collapsible="none" keeps both panes open, by Enter or at an edge', async () => {
    const host = (await splitter('collapsible="none" default-position="60"')) as Collapsing
    await press(host, 'Enter')
    expect([host.collapsed, host.position]).toEqual([undefined, 60])
    await press(host, 'End')
    expect([host.collapsed, host.position]).toEqual([undefined, 100])
  })

  test('end-min keeps room for the end pane, as min does for the start pane', async () => {
    const host = await splitter('default-position="50" end-min="30" max="90"')
    await press(host, 'End')
    expect(host.position).toBe(70)
    expect(separator(host).getAttribute('aria-valuemax')).toBe('70')
  })

  test('and a refused collapse leaves the pane open', async () => {
    const host = (await splitter('default-position="60"')) as Collapsing
    host.addEventListener('helix-before-collapse', (event) => event.preventDefault())
    await press(host, 'Enter')
    expect(host.collapsed).toBeUndefined()
    expect(host.position).toBe(60)
  })

  test('the divider says which pane it sizes', async () => {
    const host = await splitter()
    const controls = separator(host).getAttribute('aria-controls')
    expect(host.shadowRoot?.getElementById(controls ?? '')).toBe(part(host, 'start') as HTMLElement)
  })

  test('takes its name from an aria-label on the host', async () => {
    const host = await splitter('aria-label="Resize the sidebar"')
    expect(separator(host).getAttribute('aria-label')).toBe('Resize the sidebar')
  })
})

describe('the channel between two splitters', () => {
  /* `cross` and `uncross` were public methods kept off the manifest only, so a
     script could still call them. */
  test('is nothing a script can call on the element', async () => {
    const host = (await mount(
      '<helix-headless-splitter><div slot="start"></div><div slot="end"></div></helix-headless-splitter>',
    )) as HTMLElement & Record<string, unknown>
    expect(host.cross).toBeUndefined()
    expect(host.uncross).toBeUndefined()
  })
})

/* Only `dragging` was a state; a shut pane and a turned axis were attributes,
   and `auto` turning said so only through `data-axis`. */
describe('splitter states and handle', () => {
  test('says a shut pane and a column of panes as states', async () => {
    const host = await splitter('default-collapsed="start" orientation="vertical"')
    expect([hasState(host, 'collapsed'), hasState(host, 'vertical')]).toEqual([true, true])
    const open = await splitter()
    expect([hasState(open, 'collapsed'), hasState(open, 'vertical')]).toEqual([false, false])
  })

  /* Web Awesome's split panel takes a slotted handle on its divider. */
  test('draws a slotted handle inside the divider, where a press on it is a press on the divider', async () => {
    const host = (await mount(`<helix-headless-splitter>
      <div slot="start">one</div><div slot="end">two</div><span slot="handle">grip</span>
    </helix-headless-splitter>`)) as Splitter
    await host.updateComplete
    const slot = separator(host).querySelector('slot[name="handle"]') as HTMLSlotElement
    expect(slot.assignedElements().map((one) => one.textContent)).toEqual(['grip'])
  })
})

describe('a primary pane', () => {
  type Holding = Splitter & { holdPrimary(length: number): void }

  test('keeps its pixels as the splitter grows, and the other pane takes the change', async () => {
    const start = (await splitter('primary="start" default-position="25"')) as Holding
    /* What the length watch reports: 800 pixels, then 1000. */
    start.holdPrimary(800)
    start.holdPrimary(1000)
    await start.updateComplete
    expect(start.position).toBe(20)

    const end = (await splitter('primary="end" default-position="75"')) as Holding
    end.holdPrimary(800)
    end.holdPrimary(1000)
    await end.updateComplete
    expect(end.position).toBe(80)
  })

  test('and without one, both panes keep their share', async () => {
    const host = (await splitter('default-position="25"')) as Holding
    host.holdPrimary(800)
    host.holdPrimary(1000)
    await host.updateComplete
    expect(host.position).toBe(25)
  })
})

describe('a position written as a length', () => {
  type Holding = Splitter & { holdPrimary(length: number): void }
  const drawn = (host: HTMLElement): string =>
    (part(host, 'start') as HTMLElement).style.getPropertyValue('--splitter-position')

  /* The stylesheet places a length as written, so the divider is where it
     belongs before anything has measured the box: a sidebar of 280 pixels is
     280 pixels on the first paint, not 50% corrected to 280 a frame later. */
  test('is drawn as the length, between the bounds, with nothing measured', async () => {
    const host = await splitter('default-position="280px"')
    expect(drawn(host)).toBe('clamp(max(0%, 0%), 280px, min(100%, 100%, calc(100% - 0%)))')
  })

  test('holds to `min`, `max` and `end-min` in CSS, whichever way each is written', async () => {
    const host = await splitter('position="20rem" min="10" max="16rem" end-min="25"')
    expect(drawn(host)).toBe('clamp(max(0%, 10%), 20rem, min(100%, 16rem, calc(100% - 25%)))')
  })

  test('is taken from script as well as from markup', async () => {
    /* `position` reads back a percentage and takes a length too. */
    const host = (await splitter()) as Omit<Splitter, 'position'> & { position: number | string }
    host.position = '300px'
    await host.updateComplete
    expect(drawn(host)).toContain(', 300px, ')
  })

  /* The box, stated, as the specs above state it: with no layout a length has
     nothing to resolve against, and in a browser it resolves against whatever
     box the page gives, so the width the arithmetic is about is set here. */
  const boxed = (host: Splitter, width: number): Splitter => {
    host.getBoundingClientRect = () => ({ height: 400, width }) as DOMRect
    return host
  }

  /* Two frames, after which a browser has laid the splitter out and reported its size. */
  const frames = () =>
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))

  test('reads as a percentage of the box, and as 50 where there is no box to measure', async () => {
    const none = boxed(await splitter('default-position="280px"'), 0)
    expect(none.position).toBe(50)
    const wide = boxed(await splitter('default-position="280px"'), 1400) as Splitter & {
      requestUpdate(): void
    }
    expect(wide.position).toBe(20)
    wide.requestUpdate()
    await wide.updateComplete
    expect(separator(wide).getAttribute('aria-valuenow')).toBe('20')
  })

  test('settles on a percentage once the reader moves it', async () => {
    const host = boxed(await splitter('default-position="280px"'), 1400)
    await press(host, 'ArrowRight')
    expect(drawn(host)).toBe('22%')
  })

  test('says the percentage it is drawn at once it is laid out, and again as it resizes', async () => {
    if (!hasLayout()) {
      return
    }
    const host = await splitter(
      'default-position="280px" style="display: block; inline-size: 1400px"',
    )
    await frames()
    await host.updateComplete
    expect(separator(host).getAttribute('aria-valuenow')).toBe('20')
    host.style.inlineSize = '700px'
    await frames()
    await host.updateComplete
    expect(separator(host).getAttribute('aria-valuenow')).toBe('40')
  })

  test('a start pane written as a length keeps it as the splitter resizes', async () => {
    const host = (await splitter('primary="start" default-position="280px"')) as Holding
    host.holdPrimary(800)
    host.holdPrimary(1000)
    await host.updateComplete
    expect(drawn(host)).toContain(', 280px, ')
  })

  test('a length the splitter cannot read keeps the default, as a number it cannot read does', async () => {
    const host = await splitter('default-position="wide"')
    expect(drawn(host)).toBe('50%')
  })
})

describe('a row of three panes from splitters nested on one axis', () => {
  type Holding = Splitter & { holdPrimary(length: number): void }

  /* Zag's splitter: moving one divider resizes only the two panes beside it,
     so the nested divider stays put while the outer one moves. */
  test('keeps the far pane while the outer divider moves, and every share as the row resizes', async () => {
    const outer = (await mount(`<helix-headless-splitter default-position="40">
      <div slot="start">Files</div>
      <helix-headless-splitter slot="end" default-position="50">
        <div slot="start">Source</div>
        <div slot="end">Outline</div>
      </helix-headless-splitter>
    </helix-headless-splitter>`)) as Splitter
    let outerWidth = 1000
    outer.getBoundingClientRect = () => ({ height: 400, width: outerWidth }) as DOMRect
    const inner = outer.querySelector('helix-headless-splitter') as Holding
    await inner.updateComplete
    await outer.updateComplete
    ;(inner as unknown as { findOuter(): void }).findOuter()
    /* The outer divider moves from 40 to 50: the inner box goes from 600 to 500. */
    inner.holdPrimary(600)
    inner.holdPrimary(500)
    await inner.updateComplete
    expect(inner.position).toBe(40)
    /* The whole row grows, and the inner box with it: shares stay. */
    outerWidth = 1200
    inner.holdPrimary(600)
    await inner.updateComplete
    expect(inner.position).toBe(40)
  })
})

describe('F6', () => {
  test('moves focus from one pane to the first control in the other', async () => {
    const host = (await mount(`<helix-headless-splitter>
      <div slot="start"><button id="a">A</button></div>
      <div slot="end"><p>Text</p><button id="b">B</button></div>
    </helix-headless-splitter>`)) as Splitter
    await host.updateComplete
    const a = host.querySelector('#a') as HTMLElement
    const b = host.querySelector('#b') as HTMLElement
    const f6 = (from: HTMLElement): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'F6',
      })
      from.dispatchEvent(event)
      return event
    }
    a.focus()
    expect(f6(a).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(b)
    f6(b)
    expect(document.activeElement).toBe(a)
    separator(host).focus()
    f6(separator(host))
    expect(document.activeElement).toBe(a)
  })
})

describe('F6 into a component', () => {
  test('goes to a switch before the first button', async () => {
    const host = (await mount(`<helix-headless-splitter>
      <div slot="start"><button id="from">A</button></div>
      <div slot="end"><helix-headless-switch id="sw">On</helix-headless-switch><button>B</button></div>
    </helix-headless-splitter>`)) as HTMLElement
    const from = host.querySelector('#from') as HTMLElement
    from.focus()
    from.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: 'F6' }),
    )
    expect(document.activeElement?.id).toBe('sw')
  })
})
