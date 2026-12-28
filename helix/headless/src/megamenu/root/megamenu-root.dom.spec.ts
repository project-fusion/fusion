import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom, role } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../../switch/index.js')
  await import('../index.js')
  // A Helix trigger, which is the only kind that can hold the disclosure state
  // without it reaching the consumer's markup. See `tellDisclosure`.
  await import('../../button/index.js')
})

type Section = HTMLElement & { open: boolean; updateComplete: Promise<boolean> }

const section = async (label = 'Products'): Promise<Section> => {
  const host = (await mount(
    `<helix-headless-megamenu label="${label}"><a href="/one">One</a></helix-headless-megamenu>`,
  )) as Section
  await host.updateComplete
  return host
}

const trigger = (host: Section) => part(host, 'trigger') as HTMLElement

/* `PointerEvent` is not in every DOM this runs in, and a plain `Event` carries
   no `pointerType`, which is the whole thing under test. */
const pointer = (type: string, pointerType: string): Event => {
  const event = new Event(type, { bubbles: false, cancelable: true })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  return event
}

const press = (host: Section, pointerType: string, detail = 1): void => {
  if (pointerType !== 'none') {
    host.dispatchEvent(pointer('pointerdown', pointerType))
  }
  trigger(host).dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
}

const settle = (ms: number): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, ms)
  })

describe('a megamenu taking a destination', () => {
  const opened = async (): Promise<Section> => {
    /* Its own row, at a fragment rather than a path. These dispatch a real
       click on it, and a real browser follows that and destroys the page the
       rest of the suite is running in. Under happy-dom nothing navigates and
       the difference never shows up. The handler under test cannot tell the
       two apart, so the fragment costs the spec nothing. */
    const host = (await mount(
      `<helix-headless-megamenu label="Products"><a href="#one">One</a></helix-headless-megamenu>`,
    )) as Section
    await host.updateComplete
    /* Detail 0, which is a keyboard press: a mouse click on the trigger is
       hover's business in the default mode and deliberately does not toggle. */
    press(host, 'none', 0)
    await host.updateComplete
    expect(host.open).toBe(true)
    return host
  }

  const clickItem = async (host: Section, init: MouseEventInit = {}): Promise<void> => {
    const item = host.querySelector('a') as HTMLElement
    /* `composed`, because the listener is on the panel inside the shadow root
       and the row is slotted light DOM: an uncomposed event stops at the host
       and never reaches it. A real click is composed, so leaving it off makes
       every case here pass by never running the handler under test. */
    item.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, ...init }),
    )
    await host.updateComplete
  }

  test('shuts, rather than following the reader onto the page they chose', async () => {
    /* With a router that navigates in place, a panel nothing closes stays up
       over the page it was just asked to go to. */
    const host = await opened()
    await clickItem(host)
    expect(host.open).toBe(false)
  })

  test('and does not pull focus back to the trigger on the way out', async () => {
    // The reader is going somewhere. `close()` would scroll them back to the bar.
    const host = await opened()
    const focused = host.ownerDocument.activeElement
    await clickItem(host)
    expect(host.ownerDocument.activeElement).toBe(focused)
  })

  for (const key of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
    test(`stays open under ${key}, because that click opened a tab behind this page`, async () => {
      /* The same position this element already takes on a middle click: the
         reader is still standing in the menu and collecting from it. */
      const host = await opened()
      await clickItem(host, { [key]: true })
      expect(host.open).toBe(true)
    })
  }

  test('stays open on a click that chose nothing', async () => {
    // A heading, a gap between rows, the panel's own padding.
    const host = await opened()
    const heading = host.ownerDocument.createElement('h3')
    host.append(heading)
    heading.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }),
    )
    await host.updateComplete
    expect(host.open).toBe(true)
  })

  test('stays open when something already answered the click', async () => {
    /* A consumer calling `preventDefault()` has said the click was theirs, and
       a row that opens a submenu rather than navigating is the case. */
    const host = await opened()
    const item = host.querySelector('a') as HTMLElement
    item.addEventListener('click', (event) => {
      event.preventDefault()
    })
    await clickItem(host)
    expect(host.open).toBe(true)
  })
})

describe('a megamenu opening on hover', () => {
  test('waits for the pointer to mean it, then opens', async () => {
    /* Without the wait, a pointer crossing the bar on its way somewhere else
       opens every panel it passes. */
    const host = await section()
    host.dispatchEvent(pointer('pointerenter', 'mouse'))
    expect(host.open).toBe(false)

    await settle(200)
    await host.updateComplete
    expect(host.open).toBe(true)

    /* Closed before leaving, because `showing` is module state and the only
       thing that clears it is `disconnectedCallback`. A test that leaves its
       panel up hands the next one a page where another megamenu is the one
       showing, which changes the open delay from 120ms to 0 for whoever comes
       next: cross-test coupling that fails on a runner and passes on a desk. */
    host.dispatchEvent(pointer('pointerleave', 'mouse'))
    await settle(300)
    await host.updateComplete
    expect(host.open).toBe(false)
  })

  test('waits as long as `open-delay` and `close-delay` say', async () => {
    const host = (await mount(
      `<helix-headless-megamenu label="Products" open-delay="0" close-delay="400"><a href="/one">One</a></helix-headless-megamenu>`,
    )) as Section
    host.dispatchEvent(pointer('pointerenter', 'mouse'))
    await settle(20)
    await host.updateComplete
    expect(host.open).toBe(true)
    host.dispatchEvent(pointer('pointerleave', 'mouse'))
    await settle(300)
    await host.updateComplete
    expect(host.open).toBe(true)
    await settle(200)
    await host.updateComplete
    expect(host.open).toBe(false)
  })

  test('and a touch does not open it, because a tap has to', async () => {
    /* A touch screen synthesizes an enter on tap. Acting on it would open the
       panel and let the click behind it close the panel again, so a tap would
       do nothing at all: the commonest way a hover nav is unusable on a phone. */
    const host = await section()
    /* Asserted before acting, so a page left dirty by something else fails
       here saying so, rather than at the assertion below saying a touch
       opened a panel it never touched. */
    expect(host.open).toBe(false)

    /* The `pointerType` a listener on this host actually receives, folded into
       the assertion because bun prints the compared value and nothing else. A
       bare `expected true to be false` cannot say whether the guard ran and let
       a touch through or the synthetic `pointerType` did not survive dispatch
       in that browser. `Object.defineProperty` on a plain `Event` is what
       carries it, and that is a browser behavior rather than a component one. */
    let carried: unknown
    host.addEventListener('pointerenter', (event) => {
      carried = (event as PointerEvent).pointerType
    })

    host.dispatchEvent(pointer('pointerenter', 'touch'))
    await settle(200)
    await host.updateComplete
    expect(`open=${host.open} type=${String(carried)}`).toBe('open=false type=touch')

    press(host, 'touch')
    await host.updateComplete
    expect(host.open).toBe(true)
  })

  test('a keyboard press opens it, having no pointer to hover with', async () => {
    const host = await section()
    press(host, 'none', 0)
    await host.updateComplete
    expect(host.open).toBe(true)
  })

  test('and the mouse cannot click a hovered panel shut', async () => {
    /* Toggling on a mouse click would close the panel while the pointer is
       still on the trigger, and the pointer would open it again: a trigger that
       flickers and never closes. Hover governs on its own. */
    const host = await section()
    host.dispatchEvent(pointer('pointerenter', 'mouse'))
    await settle(200)
    await host.updateComplete
    expect(host.open).toBe(true)

    press(host, 'mouse')
    await host.updateComplete
    expect(host.open).toBe(true)
  })

  test('but a mouse press that beats the wait opens it at once', async () => {
    /* The press clears the wait, so a quick click would otherwise open nothing. */
    const host = await section()
    host.dispatchEvent(pointer('pointerenter', 'mouse'))
    press(host, 'mouse')
    await host.updateComplete
    expect(host.open).toBe(true)
    await settle(200)
    await host.updateComplete
    expect(host.open).toBe(true)
  })

  test('leaving closes it, and later than entering opened it', async () => {
    /* The pointer has to get from the trigger down to the panel, and the line
       it takes is not the straight one. */
    const host = await section()
    host.dispatchEvent(pointer('pointerenter', 'mouse'))
    await settle(200)
    await host.updateComplete
    expect(host.open).toBe(true)

    host.dispatchEvent(pointer('pointerleave', 'mouse'))
    await host.updateComplete
    expect(host.open).toBe(true)

    await settle(300)
    await host.updateComplete
    expect(host.open).toBe(false)
  })

  test('open-on="click" hears no pointer at all', async () => {
    const host = (await mount(
      `<helix-headless-megamenu open-on="click" label="Products"><a href="/one">One</a></helix-headless-megamenu>`,
    )) as Section
    await host.updateComplete

    host.dispatchEvent(pointer('pointerenter', 'mouse'))
    await settle(200)
    await host.updateComplete
    expect(host.open).toBe(false)

    press(host, 'mouse')
    await host.updateComplete
    expect(host.open).toBe(true)

    /* And there it toggles, because nothing else is going to close it. */
    press(host, 'mouse')
    await host.updateComplete
    expect(host.open).toBe(false)
  })
})

describe('a megamenu', () => {
  test('is a disclosure, not a menu, because its contents are destinations', async () => {
    /* `role="menu"` and `menuitem` are for an application's commands: they take
       the arrow keys, announce "menu" to a reader who asked for navigation, and
       put every link inside a role that is not a link. A button saying whether a
       region is showing is the pattern the APG gives for site navigation, and it
       leaves a middle click and a modified click working. */
    const host = await section()
    expect(role(part(host, 'surface') as HTMLElement)).not.toBe('menu')
    expect(trigger(host).tagName).toBe('BUTTON')
    expect(trigger(host).getAttribute('aria-expanded')).toBe('false')
    expect(trigger(host).getAttribute('aria-controls')).toBe('panel')
  })

  test('the trigger says what the panel is doing', async () => {
    const host = await section()
    trigger(host).click()
    await host.updateComplete
    expect(host.open).toBe(true)
    expect(trigger(host).getAttribute('aria-expanded')).toBe('true')

    trigger(host).click()
    await host.updateComplete
    expect(host.open).toBe(false)
  })

  test('it renders no links, which is the same rule Navigation follows', async () => {
    // A router renders its own anchor and cannot render one inside this shadow
    // root, so the panel is a slot and its contents are the consumer's.
    const host = await section()
    expect(host.shadowRoot?.querySelector('a')).toBeNull()
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/one')
  })

  test('opening one closes the one already showing', async () => {
    /* A nav bar with two panels down is a nav bar with two panels over the page.
       Coordinated through module scope rather than a parent, so it holds in
       whatever container the consumer used. */
    const bar = (await mount(
      `<nav>
        <helix-headless-megamenu id="a" label="A"><a href="/a">A</a></helix-headless-megamenu>
        <helix-headless-megamenu id="b" label="B"><a href="/b">B</a></helix-headless-megamenu>
      </nav>`,
    )) as HTMLElement
    const first = bar.querySelector('#a') as Section
    const second = bar.querySelector('#b') as Section
    await first.updateComplete
    await second.updateComplete

    ;(part(first, 'trigger') as HTMLElement).click()
    await first.updateComplete
    expect(first.open).toBe(true)
    ;(part(second, 'trigger') as HTMLElement).click()
    await second.updateComplete
    await first.updateComplete
    expect(second.open).toBe(true)
    expect(first.open).toBe(false)
  })

  test('and each says which way the reader moved, for a sliding stylesheet', async () => {
    /* Radix's data-motion: moving toward the end, the panel taking over
       enters from the end and the old one leaves toward the start. */
    const bar = (await mount(
      `<nav>
        <helix-headless-megamenu id="a" label="A"><a href="/a">A</a></helix-headless-megamenu>
        <helix-headless-megamenu id="b" label="B"><a href="/b">B</a></helix-headless-megamenu>
      </nav>`,
    )) as HTMLElement
    const first = bar.querySelector('#a') as Section
    const second = bar.querySelector('#b') as Section
    await first.updateComplete
    ;(part(first, 'trigger') as HTMLElement).click()
    await first.updateComplete
    expect(hasState(first, 'from-start') || hasState(first, 'from-end')).toBe(false)
    ;(part(second, 'trigger') as HTMLElement).click()
    await second.updateComplete
    await first.updateComplete
    expect(hasState(second, 'from-end')).toBe(true)
    expect(hasState(first, 'to-start')).toBe(true)
    expect(hasState(first, 'to-end')).toBe(false)
    ;(part(first, 'trigger') as HTMLElement).click()
    await first.updateComplete
    await second.updateComplete
    expect(hasState(first, 'from-start')).toBe(true)
    expect(hasState(first, 'to-start')).toBe(false)
    expect(hasState(second, 'to-end')).toBe(true)
    expect(hasState(second, 'from-end')).toBe(false)
  })

  test('and a panel that closes on its own moved nowhere, so every direction clears', async () => {
    const bar = (await mount(
      `<nav>
        <helix-headless-megamenu id="a" label="A"><a href="/a">A</a></helix-headless-megamenu>
        <helix-headless-megamenu id="b" label="B"><a href="/b">B</a></helix-headless-megamenu>
      </nav>`,
    )) as HTMLElement
    const first = bar.querySelector('#a') as Section
    const second = bar.querySelector('#b') as Section
    await first.updateComplete
    ;(part(first, 'trigger') as HTMLElement).click()
    await first.updateComplete
    ;(part(second, 'trigger') as HTMLElement).click()
    await second.updateComplete
    await first.updateComplete
    expect(hasState(second, 'from-end')).toBe(true)
    ;(part(second, 'trigger') as HTMLElement).click()
    await second.updateComplete
    expect(second.open).toBe(false)
    for (const host of [first, second]) {
      for (const name of ['from-end', 'from-start', 'to-end', 'to-start']) {
        expect(hasState(host, name)).toBe(false)
      }
    }
  })

  test('and a press on another trigger hands over with a direction, rather than dismissing first', async () => {
    const bar = (await mount(
      `<nav>
        <helix-headless-megamenu id="a" label="A" open-on="click"><a href="/a">A</a></helix-headless-megamenu>
        <helix-headless-megamenu id="b" label="B" open-on="click"><a href="/b">B</a></helix-headless-megamenu>
      </nav>`,
    )) as HTMLElement
    const first = bar.querySelector('#a') as Section
    const second = bar.querySelector('#b') as Section
    await first.updateComplete
    first.open = true
    await first.updateComplete
    /* The press the dismissal watches for, landing on the other trigger. */
    trigger(second).dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerType: 'mouse' }),
    )
    await first.updateComplete
    expect(first.open).toBe(true)
    trigger(second).dispatchEvent(
      new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }),
    )
    await second.updateComplete
    await first.updateComplete
    expect(second.open).toBe(true)
    expect(first.open).toBe(false)
    expect(hasState(second, 'from-end')).toBe(true)
    expect(hasState(first, 'to-start')).toBe(true)
  })

  test('and the one taking over carries the size of the one it replaced', async () => {
    /* Radix's viewport size, for a sheet that grows one panel into the next. */
    const bar = (await mount(
      `<nav>
        <helix-headless-megamenu id="a" label="A"><a href="/a">A</a></helix-headless-megamenu>
        <helix-headless-megamenu id="b" label="B"><a href="/b">B</a></helix-headless-megamenu>
      </nav>`,
    )) as HTMLElement
    const first = bar.querySelector('#a') as Section
    const second = bar.querySelector('#b') as Section
    await first.updateComplete
    first.open = true
    await first.updateComplete
    const surface = (host: Section) => part(host, 'surface') as HTMLElement
    expect(surface(first).style.getPropertyValue('--megamenu-surface-inline-size')).toMatch(/px$/)
    expect(surface(first).style.getPropertyValue('--megamenu-from-inline-size')).toBe('')
    second.open = true
    await second.updateComplete
    expect(surface(second).style.getPropertyValue('--megamenu-from-inline-size')).toMatch(/px$/)
    expect(surface(second).style.getPropertyValue('--megamenu-from-block-size')).toMatch(/px$/)
  })

  test('and asks rather than overrules, so a consumer holding one open is heard', async () => {
    // The other closes through `requestOpen`, which announces first.
    const bar = (await mount(
      `<nav>
        <helix-headless-megamenu id="a" label="A"><a href="/a">A</a></helix-headless-megamenu>
        <helix-headless-megamenu id="b" label="B"><a href="/b">B</a></helix-headless-megamenu>
      </nav>`,
    )) as HTMLElement
    const first = bar.querySelector('#a') as Section
    const second = bar.querySelector('#b') as Section
    await first.updateComplete
    await second.updateComplete
    first.addEventListener('helix-before-close', (event) => event.preventDefault())

    ;(part(first, 'trigger') as HTMLElement).click()
    await first.updateComplete
    ;(part(second, 'trigger') as HTMLElement).click()
    await second.updateComplete
    await first.updateComplete
    expect(first.open).toBe(true)
  })
})

describe('the regions a sheet reaches', () => {
  /* Radix's indicator marks the open trigger. Rendered only while the panel is
     open, so a mark of your own needs no rule to hide it, and out of the
     accessibility tree, the trigger's `aria-expanded` saying it already. */
  test('the indicator is there while the panel is open, and only then', async () => {
    const host = await section()
    expect(part(host, 'indicator')).toBeNull()
    host.open = true
    await host.updateComplete
    const indicator = part(host, 'indicator')
    expect(indicator?.localName).toBe('slot')
    expect(indicator?.getAttribute('name')).toBe('indicator')
    expect(indicator?.getAttribute('aria-hidden')).toBe('true')
    host.open = false
    await host.updateComplete
    expect(part(host, 'indicator')).toBeNull()
  })

  /* The columns were reachable only through the base layer's recipes. A part
     on the bare slot draws no box, so nothing moves until a sheet asks. */
  test('the columns are a part on the panel’s default slot', async () => {
    const columns = part(await section(), 'columns')
    expect(columns?.localName).toBe('slot')
    expect(columns?.hasAttribute('name')).toBe(false)
    expect(columns?.parentElement?.getAttribute('part')).toBe('surface')
  })
})

/**
 * Past the frame and the window a page without React's root mark is looked at
 * for, which is when a plain trigger is first told. See `untilReactHydrated`.
 */
const told = (host: { whenSettled: Promise<void> }): Promise<void> =>
  host.whenSettled.then(() => new Promise((done) => setTimeout(done, 150)))

describe('a megamenu whose trigger the consumer slotted', () => {
  const slotted = async (): Promise<Section> => {
    const host = (await mount(
      `<helix-headless-megamenu label="Products"><button slot="trigger" type="button">Products</button><a href="/one">One</a></helix-headless-megamenu>`,
    )) as Section
    await host.updateComplete
    return host
  }

  const own = (host: Section) => host.querySelector('button[slot="trigger"]') as HTMLButtonElement

  /** The arrangement the docs recommend: a Helix element in the trigger slot. */
  const slottedHelixTrigger = async (): Promise<Section> => {
    const host = (await mount(
      `<helix-headless-megamenu label="Products"><helix-headless-button slot="trigger">Products</helix-headless-button><a href="/one">One</a></helix-headless-megamenu>`,
    )) as Section
    await host.updateComplete
    return host
  }

  /* The reason the slot exists at all in this codebase: no declarative shadow
     DOM ships, so the default trigger's label lives only in the shadow root and
     a server-rendered page has no word in the bar until the element upgrades.
     Slotted content is light DOM and arrives with the HTML. */
  test('the trigger is light DOM, which is the reason to slot one at all', async () => {
    /* Not asserted by looking for the default button's absence: slot fallback
       content lives in the shadow root whether or not the slot is filled, and
       the platform simply stops rendering it. What matters is that the word is
       in the consumer's own tree.

       That the click reaches the panel is not asserted here and cannot be:
       happy-dom does not retarget events through a slot, so a press on this
       button never reaches the `@click` on the slot in the shadow root. It does
       in a browser, which is where that half was measured. */
    const host = await slotted()
    expect(own(host).textContent).toBe('Products')
    expect(own(host).isConnected).toBe(true)
  })

  test('the disclosure state reaches it, by property rather than by attribute', async () => {
    /* `render` writes `aria-expanded` onto the button it renders itself, and a
       slotted trigger replaces that button. Without this the panel opens and
       closes and nothing announces it: a reader is told the control is a plain
       button forever, and the failure is audible only.

       By property, never by attribute: writing the attribute onto the consumer's
       element is a hydration mismatch React reports and does not patch up.
       Measured against 19.2.8, this family and `SpeedDial` both produced one in
       either load order while `Popover` and `Menu`, which wrote nothing, were
       clean. The property never reaches the markup, so there is nothing for
       React to compare, and a Helix trigger renders the attribute inside its own
       shadow root. See `tellDisclosure` and (322). */
    const host = await slottedHelixTrigger()
    const trigger = host.querySelector('helix-headless-button') as HTMLElement & {
      expanded?: boolean
      updateComplete: Promise<boolean>
    }
    await trigger.updateComplete
    expect(trigger.expanded).toBe(false)
    expect(trigger.hasAttribute('aria-expanded')).toBe(false)

    host.open = true
    await host.updateComplete
    await trigger.updateComplete
    expect(trigger.expanded).toBe(true)
    expect(part(trigger, 'button')?.getAttribute('aria-expanded')).toBe('true')
    // Still nothing on the consumer's own element, which is the whole point.
    expect(trigger.hasAttribute('aria-expanded')).toBe(false)

    host.open = false
    await host.updateComplete
    await trigger.updateComplete
    expect(trigger.expanded).toBe(false)
  })

  test('a plain trigger is told it is collapsed a frame after the first render, and then each change', async () => {
    /* A plain `<button slot="trigger">` has no shadow root to keep the state
       out of the markup, so it is written onto the button, late enough that a
       framework has finished hydrating it, as `Popover` does. */
    const host = (await slotted()) as Section & { whenSettled: Promise<void> }
    expect(own(host).hasAttribute('aria-expanded')).toBe(false)
    await told(host)
    expect(own(host).getAttribute('aria-expanded')).toBe('false')
    host.open = true
    await host.updateComplete
    expect(own(host).getAttribute('aria-expanded')).toBe('true')
  })

  /* **On a page React is hydrating, not until React holds this element's
     props.** React compares a node's attributes as it begins hydrating it and
     writes its props as it completes it, after the nodes inside it, so a
     trigger written before then is a mismatch React reports and never patches:
     measured against React 19.3.1 with the definitions loaded first. */
  test('a plain trigger on a page React is hydrating is told once React reaches the megamenu', async () => {
    const mark = '_reactListeningm2q7'
    const root = '__reactContainer$m2q7'
    Object.assign(document, { [mark]: true })
    Object.assign(document.body, { [root]: {} })
    try {
      const host = (await slotted()) as Section & { whenSettled: Promise<void> }
      await told(host)
      expect(own(host).hasAttribute('aria-expanded')).toBe(false)
      Object.assign(host, { __reactProps$m2q7: { label: 'Products' } })
      await new Promise((done) => setTimeout(done, 50))
      expect(own(host).getAttribute('aria-expanded')).toBe('false')
    } finally {
      delete (document as unknown as Record<string, unknown>)[mark]
      delete (document.body as unknown as Record<string, unknown>)[root]
    }
  })

  test('a plain trigger that says its own state is left to the page', async () => {
    const host = (await mount(
      `<helix-headless-megamenu label="Products"><button slot="trigger" aria-expanded="mixed">Products</button><a href="/one">One</a></helix-headless-megamenu>`,
    )) as Section & { whenSettled: Promise<void> }
    await host.whenSettled
    host.open = true
    await host.updateComplete
    expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('mixed')
  })

  test('and it is not given an `aria-controls` that could never resolve', async () => {
    /* `aria-controls="panel"` on a slotted trigger names an id inside this
       component's own shadow root from an element in the light DOM. An IDREF
       resolves only within the tree that holds it, so the reference is to
       nothing at all, and an inert one is worse than none because an audit
       reports it as satisfied. Asserted here rather than left to a reader
       noticing, since nothing about the markup looks wrong. */
    const host = await slotted()
    expect(own(host).hasAttribute('aria-controls')).toBe(false)
  })
})

describe('the arrows along a bar of megamenus', () => {
  const key = (from: HTMLElement, name: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: name,
    })
    from.dispatchEvent(event)
    return event
  }

  /* Radix moves along its list with the arrows. A bar of megamenus in a plain
     `<nav>` had none unless a `Navigation` with `arrows` held it. */
  test('move between the triggers beside each other, and stop at the ends', async () => {
    document.body.innerHTML = `<nav>
      <helix-headless-megamenu label="Products"><a href="/a">A</a></helix-headless-megamenu>
      <helix-headless-megamenu label="Solutions"><a href="/b">B</a></helix-headless-megamenu>
      <helix-headless-megamenu label="Docs"><a href="/c">C</a></helix-headless-megamenu>
    </nav>`
    const bar = [...document.querySelectorAll('helix-headless-megamenu')] as Section[]
    await Promise.all(bar.map((one) => one.updateComplete))
    const [first, second, third] = bar.map(trigger)
    expect(key(first as HTMLElement, 'ArrowRight').defaultPrevented).toBe(true)
    expect((bar[1] as Section).shadowRoot?.activeElement).toBe(second)
    key(second as HTMLElement, 'End')
    expect((bar[2] as Section).shadowRoot?.activeElement).toBe(third)
    key(third as HTMLElement, 'ArrowRight')
    expect((bar[2] as Section).shadowRoot?.activeElement).toBe(third)
    key(third as HTMLElement, 'Home')
    expect((bar[0] as Section).shadowRoot?.activeElement).toBe(first)
  })

  /* A component holding the megamenus in a slot decides, as `Navigation`
     does with `arrows`, and its readers may scroll with the keys. */
  test('are left to a component that holds the megamenu in a slot', async () => {
    await import('../../navigation/index.js')
    document.body.innerHTML = `<helix-headless-navigation>
      <helix-headless-megamenu label="Products"><a href="/a">A</a></helix-headless-megamenu>
      <helix-headless-megamenu label="Solutions"><a href="/b">B</a></helix-headless-megamenu>
    </helix-headless-navigation>`
    const bar = [...document.querySelectorAll('helix-headless-megamenu')] as Section[]
    await (document.body.firstElementChild as Section).updateComplete
    await Promise.all(bar.map((one) => one.updateComplete))
    expect(key(trigger(bar[0] as Section), 'ArrowRight').defaultPrevented).toBe(false)
  })

  test('and an arrow among an open panel’s links stays with the panel', async () => {
    document.body.innerHTML = `<nav>
      <helix-headless-megamenu label="Products"><a href="/a">A</a></helix-headless-megamenu>
      <helix-headless-megamenu label="Solutions"><a href="/b">B</a></helix-headless-megamenu>
    </nav>`
    const bar = [...document.querySelectorAll('helix-headless-megamenu')] as Section[]
    await Promise.all(bar.map((one) => one.updateComplete))
    ;(bar[0] as Section).open = true
    await (bar[0] as Section).updateComplete
    const link = (bar[0] as Section).querySelector('a') as HTMLElement
    expect(key(link, 'ArrowRight').defaultPrevented).toBe(false)
  })
})

describe('a megamenu and keyboard focus', () => {
  /* Only a pointer outside, Escape and leaving with the mouse closed it, so a
     reader tabbing past the last link left the panel over the page. */
  test('closes when focus leaves it for the page', async () => {
    const host = await section()
    host.open = true
    await host.updateComplete
    const link = host.querySelector('a') as HTMLElement
    const after = document.createElement('button')
    document.body.append(after)
    link.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: after }),
    )
    await host.updateComplete
    expect(host.open).toBe(false)
    after.remove()
  })

  test('Down Arrow on the trigger opens the panel where it is closed, and moves to its first link', async () => {
    const host = await section()
    const down = (): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'ArrowDown',
      })
      trigger(host).dispatchEvent(event)
      return event
    }
    /* Closed, it opens the panel and moves in. */
    const link = host.querySelector('a') as HTMLElement
    expect(down().defaultPrevented).toBe(true)
    await host.updateComplete
    expect(host.open).toBe(true)
    expect(document.activeElement).toBe(link)
    /* Open, it moves in. */
    trigger(host).focus()
    expect(down().defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(link)
  })

  test('and stays open while focus moves inside it, or leaves the window', async () => {
    const host = await section()
    host.open = true
    await host.updateComplete
    const link = host.querySelector('a') as HTMLElement
    link.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: trigger(host) }),
    )
    link.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: null }),
    )
    await host.updateComplete
    expect(host.open).toBe(true)
  })
})

/* Radix's navigation menu marks the link of the page you are on. */
describe('the section you are in', () => {
  test('is current while a link in its panel says it is the page', async () => {
    const host = (await mount(
      `<helix-headless-megamenu label="Docs"><a href="/a">A</a><a href="/b" aria-current="page">B</a></helix-headless-megamenu>`,
    )) as Section
    expect(hasState(host, 'current')).toBe(true)
    host.querySelector('[aria-current]')?.removeAttribute('aria-current')
    await new Promise((done) => setTimeout(done, 0))
    expect(hasState(host, 'current')).toBe(false)
    host.querySelector('a')?.setAttribute('aria-current', 'page')
    await new Promise((done) => setTimeout(done, 0))
    expect(hasState(host, 'current')).toBe(true)
    host.querySelector('[aria-current]')?.remove()
    await new Promise((done) => setTimeout(done, 0))
    expect(hasState(host, 'current')).toBe(false)
  })

  /* A page of the section that its panel does not list. */
  test('is current where the page says so, and its trigger says it to a screen reader', async () => {
    const host = await section('Developers')
    expect(hasState(host, 'current')).toBe(false)
    expect(trigger(host).hasAttribute('aria-current')).toBe(false)
    host.setAttribute('current', '')
    await host.updateComplete
    expect(hasState(host, 'current')).toBe(true)
    expect(trigger(host).getAttribute('aria-current')).toBe('true')
    host.setAttribute('current', 'page')
    await host.updateComplete
    expect(trigger(host).getAttribute('aria-current')).toBe('page')
    host.setAttribute('current', 'false')
    await host.updateComplete
    expect(hasState(host, 'current')).toBe(false)
    expect(trigger(host).hasAttribute('aria-current')).toBe(false)
  })

  test('stays current by a link in its panel once `current` is taken off', async () => {
    const host = (await mount(
      `<helix-headless-megamenu current label="Docs"><a href="/b" aria-current="page">B</a></helix-headless-megamenu>`,
    )) as Section
    await host.updateComplete
    host.removeAttribute('current')
    await host.updateComplete
    expect(hasState(host, 'current')).toBe(true)
  })
})

/* A panel of Megamenu Items, which draw their own links. */
describe('a panel of Megamenu Items', () => {
  const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

  test('is current while an item in it is the page, and follows the page as it moves', async () => {
    const host = (await mount(`<helix-headless-megamenu label="Docs">
      <helix-headless-megamenu-item href="#a">A</helix-headless-megamenu-item>
      <helix-headless-megamenu-item href="#b" current="page">B</helix-headless-megamenu-item>
    </helix-headless-megamenu>`)) as Section
    expect(hasState(host, 'current')).toBe(true)
    host.querySelector('[current]')?.removeAttribute('current')
    await tick()
    expect(hasState(host, 'current')).toBe(false)
    host.querySelector('helix-headless-megamenu-item')?.setAttribute('current', 'page')
    await tick()
    expect(hasState(host, 'current')).toBe(true)
  })

  test('closes when you choose an item, and stays open where its helix-before-select was refused', async () => {
    const host = (await mount(`<helix-headless-megamenu label="Products">
      <helix-headless-megamenu-item href="#one">One</helix-headless-megamenu-item>
    </helix-headless-megamenu>`)) as Section
    await host.updateComplete
    press(host, 'none', 0)
    await host.updateComplete
    expect(host.open).toBe(true)
    const item = host.querySelector('helix-headless-megamenu-item') as HTMLElement
    item.addEventListener('helix-before-select', (event) => event.preventDefault(), { once: true })
    const link = part(item, 'link') as HTMLElement
    const click = () =>
      link.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }),
      )
    click()
    await host.updateComplete
    expect(host.open).toBe(true)
    click()
    await host.updateComplete
    expect(host.open).toBe(false)
  })
})

describe('a megamenu with no name', () => {
  test('draws no trigger of its own, and draws one once it is named', async () => {
    const host = await section('')
    expect(part(host, 'trigger')).toBeNull()
    host.setAttribute('label', 'Products')
    await host.updateComplete
    expect(trigger(host).textContent?.trim()).toBe('Products')
  })
})

describe('Down Arrow into a component', () => {
  test('goes to a switch before the first link', async () => {
    const host = (await mount(`<helix-headless-megamenu>
      <button slot="trigger" id="trigger">Products</button><helix-headless-switch id="sw">On</helix-headless-switch><a href="#one">One</a>
    </helix-headless-megamenu>`)) as HTMLElement
    host.querySelector('#trigger')?.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'ArrowDown',
      }),
    )
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(document.activeElement?.id).toBe('sw')
  })
})

test('`current` says no where it is false or empty, set either way', async () => {
  const menu = (await mount(
    '<helix-headless-megamenu label="Products" current="false"></helix-headless-megamenu>',
  )) as HTMLElement & { current?: unknown; updateComplete: Promise<unknown> }
  for (const value of ['false', null, undefined]) {
    menu.current = value
    await menu.updateComplete
    expect(hasState(menu, 'current')).toBe(false)
  }
  menu.current = 'page'
  await menu.updateComplete
  expect(hasState(menu, 'current')).toBe(true)
})
