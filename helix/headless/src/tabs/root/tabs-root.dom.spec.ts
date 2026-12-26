import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasState, label, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../../switch/index.js')
  await import('../index.js')
})

type Updatable = HTMLElement & { updateComplete: Promise<unknown> }

/* A choice is applied a microtask after its `helix-before-select`, once every
   listener has had the chance to refuse it, so the update to wait for is
   requested after that. */
const turn = async (host: Updatable): Promise<void> => {
  await null
  await host.updateComplete
}

const markup = `
  <helix-headless-tabs default-active="one">
    <helix-headless-tab value="one">One</helix-headless-tab>
    <helix-headless-tab value="two">Two</helix-headless-tab>
    <helix-headless-tab disabled value="three">Three</helix-headless-tab>
    <helix-headless-tab-panel slot="panels" value="one">First</helix-headless-tab-panel>
    <helix-headless-tab-panel slot="panels" value="two">Second</helix-headless-tab-panel>
    <helix-headless-tab-panel slot="panels" value="three">Third</helix-headless-tab-panel>
  </helix-headless-tabs>`

const tabs = (host: HTMLElement) => [...host.querySelectorAll('helix-headless-tab')] as Updatable[]
const panels = (host: HTMLElement) =>
  [...host.querySelectorAll('helix-headless-tab-panel')] as Updatable[]

describe('tabs selection', () => {
  test('shows the panel matching the selected tab', async () => {
    const host = await mount(markup)
    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(true)
    expect(hasState(panels(host)[0] as Element, 'selected')).toBe(true)
    expect(hasState(panels(host)[1] as Element, 'selected')).toBe(false)
  })

  test('choosing a tab moves the panel with it', async () => {
    const host = (await mount(markup)) as Updatable
    const second = tabs(host)[1] as Updatable & { select(): void }
    second.select()
    await turn(host)

    expect(hasState(second, 'selected')).toBe(true)
    expect(hasState(panels(host)[1] as Element, 'selected')).toBe(true)
    expect(hasState(panels(host)[0] as Element, 'selected')).toBe(false)
  })

  test('and refusing the tab`s own event leaves the strip where it was', async () => {
    /* `helix-before-select` is cancelable and the tab documents it as refusable. This
       element is the one thing that acts on it, so a refusal it ignored was a
       veto that did nothing anywhere: valid code, no error, and the selection
       happening regardless. Bound on the tab, which is the position that can
       refuse a bubbling event before the strip sees it. */
    const host = (await mount(markup)) as Updatable & { active: string }
    const second = tabs(host)[1] as Updatable & { select(): void }
    second.addEventListener('helix-before-select', (event) => event.preventDefault())
    second.select()
    await turn(host)

    expect(host.active).toBe('one')
    expect(hasState(second, 'selected')).toBe(false)
    expect(hasState(panels(host)[0] as Element, 'selected')).toBe(true)
  })

  test('and refusing it on the strip itself keeps the selection too', async () => {
    /* The docblock tells you to listen on the root. The root's own listener was
       added first, so it applied the choice before a listener on the same
       element could refuse it. */
    const host = (await mount(markup)) as Updatable & { active: string }
    host.addEventListener('helix-before-select', (event) => event.preventDefault())
    ;(part(tabs(host)[1] as HTMLElement, 'tab') as HTMLElement).click()
    await turn(host)
    expect(host.active).toBe('one')
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(false)
    expect(hasState(panels(host)[0] as Element, 'selected')).toBe(true)
  })

  test('a disabled tab cannot be chosen', async () => {
    const host = (await mount(markup)) as Updatable
    const third = tabs(host)[2] as Updatable & { select(): void }
    third.select()
    await turn(host)
    expect(hasState(third, 'selected')).toBe(false)
  })

  test('the panel is named by its tab, since an IDREF cannot reach one', async () => {
    /* An IDREF resolves only in the tree it is written in, and a tab's control
       is inside its own shadow root, which no reference from the light DOM can
       reach. A name is the one form that crosses, so the root reads the tab's
       words and hands them to the panel, whose host is the `tabpanel`. The tab
       writes no IDREF `aria-controls`: it is an element reference instead. */
    const host = await mount(markup)
    const tab = part(tabs(host)[0] as HTMLElement, 'tab')
    expect(label(panels(host)[0] as HTMLElement)).toBe('One')
    /* Never an IDREF. A browser with element reflection writes the attribute
       empty when the reference is set, which names no id. */
    expect(tab?.getAttribute('aria-controls') ?? '').toBe('')
    expect(part(panels(host)[0] as HTMLElement, 'panel')?.hasAttribute('aria-labelledby')).toBe(
      false,
    )
  })

  test('content stays mounted when its tab is not the current one', async () => {
    // So anything typed into a panel is still there on return, and so the
    // content is in the markup for a crawler whichever tab is open.
    const host = await mount(markup)
    expect(host.textContent).toContain('Second')
  })
})

/* With no `active` and no `default-active`, the first tab drew selected and
   `active` read `''` until the reader moved. */
describe('the tab a set opens on', () => {
  test('is what `active` reports', async () => {
    const host = (await mount(`
      <helix-headless-tabs>
        <helix-headless-tab disabled value="zero">Zero</helix-headless-tab>
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
        <helix-headless-tab-panel slot="panels" value="one">First</helix-headless-tab-panel>
        <helix-headless-tab-panel slot="panels" value="two">Second</helix-headless-tab-panel>
      </helix-headless-tabs>`)) as Updatable & { active: string }
    const heard: Event[] = []
    host.addEventListener('helix-activate', (event) => heard.push(event))
    await turn(host)
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)
    expect(host.active).toBe('one')
    expect(heard).toEqual([])
  })

  test('and a tab the markup marked selected is too', async () => {
    const host = (await mount(`
      <helix-headless-tabs>
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab selected value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`)) as Updatable & { active: string }
    await turn(host)
    expect(host.active).toBe('two')
  })
})

describe('tabs keyboard', () => {
  /* From a named element, not from "whichever is selected".
   *
   * In `manual` focus and selection diverge after the first press, so a helper
   * that presses from the selection re-runs the first press forever, and the
   * manual-mode spec below passes without touching what it is about. */
  const pressFrom = (from: HTMLElement, key: string) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key })
    from.dispatchEvent(event)
    return event
  }
  const press = (host: HTMLElement, key: string) =>
    pressFrom(tabs(host).find((tab) => hasState(tab, 'selected')) as HTMLElement, key)

  test('arrows move selection and wrap past the ends', async () => {
    const host = (await mount(markup)) as Updatable
    press(host, 'ArrowRight')
    await turn(host)
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)

    // Three is disabled, so right from two wraps to one rather than stopping.
    press(host, 'ArrowRight')
    await turn(host)
    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(true)
  })

  /* The strip starts on the right of a right-to-left page, so the left arrow
     points at the next tab. The shared controller asks the host which way the
     line runs, so this is every set built on it, and Tabs is the one a reader
     meets first. */
  test('on a right-to-left page the left arrow is the next tab', async () => {
    document.documentElement.dir = 'rtl'
    try {
      /* From the middle of three, so neither press can arrive by wrapping. */
      const host = (await mount(
        markup.replace('default-active="one"', 'default-active="two"').replace(' disabled', ''),
      )) as Updatable
      press(host, 'ArrowLeft')
      await turn(host)
      expect(hasState(tabs(host)[2] as Element, 'selected')).toBe(true)
      press(host, 'ArrowRight')
      await turn(host)
      expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)
    } finally {
      document.documentElement.removeAttribute('dir')
    }
  })

  test('both axes move the row, not only the one it is laid out on', async () => {
    /* `KeyboardNavigationController` binds both axes on purpose: a reader who
       guesses the wrong axis gets nothing, and `marker` is presentation. Down
       reads as Right, Up as Left. */
    const host = (await mount(markup)) as Updatable
    press(host, 'ArrowDown')
    await turn(host)
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)

    press(host, 'ArrowUp')
    await turn(host)
    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(true)
  })

  test('Home and End reach the ends', async () => {
    const host = (await mount(markup)) as Updatable
    press(host, 'End')
    await turn(host)
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)

    press(host, 'Home')
    await turn(host)
    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(true)
  })

  test('manual holds selection until the tab is chosen', async () => {
    const host = (await mount(
      markup.replace('<helix-headless-tabs ', '<helix-headless-tabs manual '),
    )) as Updatable
    press(host, 'ArrowRight')
    await turn(host)
    // Focus moved; selection did not.
    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(true)
  })

  test('manual can be traversed, because a move starts from focus', async () => {
    /* Two presses from where focus actually is. Starting from the selection
       instead, the second press would compute from tab one again and land on
       tab two a second time, so the set past the first neighbor is
       unreachable by keyboard. */
    const host = (await mount(
      markup.replace('<helix-headless-tabs ', '<helix-headless-tabs manual '),
    )) as Updatable
    /* Focus is what moves in `manual`, and selection is what does not, so the
       assertion has to be on focus. Recorded rather than read back from
       `activeElement`, which cannot see into a shadow root here. */
    const reached: string[] = []
    for (const tab of tabs(host)) {
      ;(tab as unknown as { focusItem: () => void }).focusItem = () => {
        reached.push(tab.getAttribute('value') ?? '')
      }
    }

    pressFrom(tabs(host)[0] as HTMLElement, 'ArrowRight')
    await turn(host)
    pressFrom(tabs(host)[1] as HTMLElement, 'ArrowRight')
    await turn(host)

    // Two moves, and the second wrapped past the disabled third.
    expect(reached).toEqual(['two', 'one'])
    // And nothing was chosen on the way.
    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(true)
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(false)
  })

  test('an arrow pressed while reading a panel leaves the tabs alone', async () => {
    /* A panel is its own tab stop and the listener is on the whole component,
       so a press from inside one would move the row out from under the reader.
       `origin: 'focus'` is what makes it identifiable: the press came from no
       tab, so there is nothing to move. */
    const host = (await mount(markup)) as Updatable
    const event = pressFrom(panels(host)[0] as HTMLElement, 'ArrowRight')
    await turn(host)

    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(true)
    expect(event.defaultPrevented).toBe(false)
  })

  test('an unrelated key is left to the page', async () => {
    const host = await mount(markup)
    expect(press(host, 'PageDown').defaultPrevented).toBe(false)
  })
})

describe('tabs selection can be refused', () => {
  test('a listener that refuses keeps the tab where it was', async () => {
    /* Whether a selection can be refused should not depend on which component
       is being looked at: `Radio.Group` two folders away can be. */
    const host = (await mount(markup)) as Updatable & { active: string }
    await turn(host)
    const started = host.active

    host.addEventListener('helix-before-activate', (event) => event.preventDefault())
    const other = [...host.querySelectorAll('helix-headless-tab')].find(
      (tab) => tab.getAttribute('value') !== started,
    ) as HTMLElement
    other.dispatchEvent(
      new CustomEvent('helix-before-select', {
        bubbles: true,
        composed: true,
        detail: { value: other.getAttribute('value') },
      }),
    )
    await turn(host)

    expect(host.active).toBe(started)
  })

  test('a disabled first tab is not made current by default', async () => {
    // A fallback of `?? tabs[0]` takes whatever is first, so a set opening on
    // a disabled tab shows it as current and brings its panel with it.
    document.body.innerHTML = `<helix-headless-tabs label="Set">
      <helix-headless-tab disabled value="a">A</helix-headless-tab>
      <helix-headless-tab value="b">B</helix-headless-tab>
      <helix-headless-tab-panel slot="panels" value="a">A</helix-headless-tab-panel>
      <helix-headless-tab-panel slot="panels" value="b">B</helix-headless-tab-panel>
    </helix-headless-tabs>`
    const host = document.body.firstElementChild as Updatable
    await turn(host)

    const tabs = [...host.querySelectorAll('helix-headless-tab')] as (HTMLElement & {
      selected: boolean
    })[]
    expect(tabs[0]?.selected).toBe(false)
    expect(tabs[1]?.selected).toBe(true)
  })
})

describe('tabs, controlled and uncontrolled', () => {
  test('writing active seeds the set, and selecting still moves it', async () => {
    const host = (await mount(
      `<helix-headless-tabs active="one">
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`,
    )) as Updatable & { active: string }
    await turn(host)
    ;(tabs(host)[1] as unknown as { select(): void }).select()
    await turn(host)

    // Announced and applied: a declared `active` is a seed.
    expect(host.active).toBe('two')
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)
  })

  test('the change is still announced, so the consumer knows what to set', async () => {
    const host = (await mount(
      `<helix-headless-tabs active="one">
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`,
    )) as Updatable & { active: string }
    await turn(host)
    let asked = ''
    host.addEventListener('helix-before-activate', (event) => {
      asked = (event as CustomEvent<{ value: string }>).detail.value
    })
    ;(tabs(host)[1] as unknown as { select(): void }).select()
    await turn(host)
    expect(asked).toBe('two')
  })

  test('default-active seeds instead, and the set then owns itself', async () => {
    const host = (await mount(
      `<helix-headless-tabs default-active="one">
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`,
    )) as Updatable & { active: string }
    await turn(host)
    ;(tabs(host)[1] as unknown as { select(): void }).select()
    await turn(host)
    expect(host.active).toBe('two')
  })

  test('reading active always gives the real tab, in either mode', async () => {
    // The point of one property rather than two: nobody has to ask which.
    const host = (await mount(
      `<helix-headless-tabs default-active="two">
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`,
    )) as Updatable & { active: string }
    await turn(host)
    expect(host.active).toBe('two')
  })
})

describe('tabs and the markup a server sent', () => {
  test('a set served on its third tab is still on it after upgrade', async () => {
    /* This element cannot choose a tab on the server, having no children to
       count, so a consumer whose first paint is right wrote `selected` on the
       tab and the panel themselves. Resolving over the top of that moved the
       set to the first tab one frame after it painted, which is the promise
       broken at first paint the server specs exist to catch and which no server
       spec can see, the move happening after hydration. `Steps` returns early
       on the same question. */
    const host = (await mount(
      `<helix-headless-tabs>
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
        <helix-headless-tab selected value="three">Three</helix-headless-tab>
        <helix-headless-tab-panel slot="panels" value="one">First</helix-headless-tab-panel>
        <helix-headless-tab-panel selected slot="panels" value="three">Third</helix-headless-tab-panel>
      </helix-headless-tabs>`,
    )) as Updatable
    await turn(host)

    expect(hasState(tabs(host)[2] as Element, 'selected')).toBe(true)
    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(false)
    expect(hasState(panels(host)[1] as Element, 'selected')).toBe(true)
  })

  test('a written active still overrules it, a declared property being a correction', async () => {
    const host = (await mount(
      `<helix-headless-tabs active="one">
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab selected value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`,
    )) as Updatable
    await turn(host)
    expect(hasState(tabs(host)[0] as Element, 'selected')).toBe(true)
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(false)
  })

  test('a set that says nothing at all still opens on the first enabled tab', async () => {
    const host = (await mount(
      `<helix-headless-tabs>
        <helix-headless-tab disabled value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`,
    )) as Updatable
    await turn(host)
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)
  })
})

describe('tabs modes are decided once', () => {
  test('a script may move a seeded set without taking it over', async () => {
    /* The mode is read at the first update, from what declared one then. A
       write afterwards moves the set and leaves it owning itself, which is what
       both a native control and anyone reading this code would expect. */
    const host = (await mount(
      `<helix-headless-tabs default-active="one">
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`,
    )) as Updatable & { active: string }
    await turn(host)

    host.active = 'two'
    await turn(host)
    expect(host.active).toBe('two')

    ;(tabs(host)[0] as unknown as { select(): void }).select()
    await turn(host)
    expect(host.active).toBe('one')
  })
})

describe('tabs and what is inside a panel', () => {
  /* `helix-before-select` bubbles and is composed, and a tree, a menu or another tab
     set inside a panel sends it. Only this set's own tabs may move it. */
  test('a choice from inside a panel leaves the tab set where it is', async () => {
    const host = (await mount(markup)) as Updatable & { active: string }
    ;(tabs(host)[1] as Updatable & { select(): void }).select()
    await turn(host)
    const inside = document.createElement('div')
    panels(host)[1]?.append(inside)
    inside.dispatchEvent(
      new CustomEvent('helix-before-select', {
        bubbles: true,
        cancelable: true,
        composed: true,
        detail: { value: 'elsewhere' },
      }),
    )
    await turn(host)
    expect(host.active).toBe('two')
    expect(hasState(panels(host)[1] as Element, 'selected')).toBe(true)
  })

  test('takes its name from an aria-label on the host', async () => {
    const host = (await mount(
      '<helix-headless-tabs aria-label="Account sections"><helix-headless-tab value="a">A</helix-headless-tab></helix-headless-tabs>',
    )) as Updatable
    expect(part(host, 'tabs')?.getAttribute('aria-label')).toBe('Account sections')
  })
})

describe('vertical tabs', () => {
  /* React Aria's orientation: a column of tabs beside the panels, and a screen
     reader told the list runs down rather than across. */
  test('say so on the tab list, and say nothing while horizontal', async () => {
    const host = await mount(
      markup.replace('default-active="one"', 'default-active="one" orientation="vertical"'),
    )
    expect(part(host, 'tabs')?.getAttribute('aria-orientation')).toBe('vertical')
    const row = await mount(markup)
    expect(part(row, 'tabs')?.hasAttribute('aria-orientation')).toBe(false)
  })
})

describe('a mark of your own', () => {
  /* React Aria's SelectionIndicator: a consumer's own element rides the
     selected tab, reading the place and size the moving part carries. */
  test('is slotted inside the indicator part, which carries the geometry', async () => {
    const host = await mount(markup)
    const slot = host.shadowRoot?.querySelector('slot[name="indicator"]')
    expect(slot?.parentElement).toBe(part(host, 'indicator') as HTMLElement)
  })
})

describe('each tab and the panel it shows', () => {
  /* The pattern's aria-controls, which no id could carry across two sibling
     shadow roots. The set hands each tab its panel's host. */
  test('are paired by the set, for an element reference', async () => {
    const host = (await mount(markup)) as Updatable
    await turn(host)
    const [one, two] = tabs(host) as (Updatable & { controls?: Element })[]
    expect(one?.controls).toBe(panels(host)[0])
    expect(two?.controls).toBe(panels(host)[1])
  })

  /* happy-dom has no element reflection, so the accessor is stood in on the
     button, as an engine with reflection provides it, and taken off after. */
  const reflected = Object.getOwnPropertyDescriptor(
    HTMLButtonElement.prototype,
    'ariaControlsElements',
  )
  afterEach(() => {
    if (reflected) {
      Object.defineProperty(HTMLButtonElement.prototype, 'ariaControlsElements', reflected)
    } else {
      delete (HTMLButtonElement.prototype as unknown as Record<string, unknown>)
        .ariaControlsElements
    }
  })

  test("and each tab's control holds its panel as a reference", async () => {
    Object.defineProperty(HTMLButtonElement.prototype, 'ariaControlsElements', {
      configurable: true,
      get(this: { held?: Element[] | null }) {
        return this.held ?? null
      },
      set(this: { held?: Element[] | null }, value: Element[] | null) {
        this.held = value
      },
    })
    const host = (await mount(markup)) as Updatable
    await turn(host)
    for (const tab of tabs(host)) {
      await tab.updateComplete
    }
    const held = tabs(host).map(
      (tab) =>
        (part(tab, 'tab') as unknown as { ariaControlsElements: Element[] | null })
          .ariaControlsElements,
    )
    expect(held).toEqual(panels(host).map((panel) => [panel]))
  })
})

describe('tabs that are links', () => {
  const links = `
    <helix-headless-tabs>
      <helix-headless-tab value="home" href="/home" selected>Home</helix-headless-tab>
      <helix-headless-tab value="docs" href="/docs">Docs</helix-headless-tab>
    </helix-headless-tabs>`

  test('draw an anchor carrying the tab role', async () => {
    const host = await mount(links)
    const anchor = part(tabs(host)[1] as HTMLElement, 'tab')
    expect(anchor?.tagName).toBe('A')
    expect(anchor?.getAttribute('role')).toBe('tab')
    expect(anchor?.getAttribute('href')).toBe('/docs')
  })

  /* Arriving chose the tab, which for a link would have moved the mark to a
     page the reader never went to. */
  test('the arrow keys move focus and choose nothing', async () => {
    const host = (await mount(links)) as Updatable & { active: string }
    const [home, docs] = tabs(host)
    home?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }))
    await turn(host)
    expect(document.activeElement).toBe(docs ?? null)
    expect(hasState(docs as Element, 'selected')).toBe(false)
  })

  test('a refused choice keeps the browser from following the link', async () => {
    const host = await mount(links)
    const docs = tabs(host)[1] as Updatable
    docs.addEventListener('helix-before-select', (event) => event.preventDefault())
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true })
    part(docs, 'tab')?.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
  })
})

describe('removing the selected tab', () => {
  type Tabs = Updatable & { active: string }
  const removed = async (): Promise<{ host: Tabs; heard: string[] }> => {
    const host = (await mount(markup)) as Tabs
    const second = tabs(host)[1] as Updatable & { select(): void; focus(): void }
    second.select()
    await turn(host)
    second.focus()
    const heard: string[] = []
    host.addEventListener('helix-activate', (event) =>
      heard.push((event as CustomEvent<{ value: string }>).detail.value),
    )
    second.remove()
    panels(host)[1]?.remove()
    await turn(host)
    await new Promise((done) => setTimeout(done, 0))
    await turn(host)
    return { heard, host }
  }

  test('selects a tab that is left, and active says which', async () => {
    const { heard, host } = await removed()
    const left = tabs(host)
    expect(left.map((one) => hasState(one, 'selected'))).toEqual([true, false])
    expect(host.active).toBe('one')
    expect(heard).toEqual(['one'])
  })

  test('hands focus to the tab now selected where the removed one had it', async () => {
    const { host } = await removed()
    const first = tabs(host)[0] as Element
    const active = document.activeElement
    expect(
      active === first || first.contains(active) || first.shadowRoot?.activeElement != null,
    ).toBe(true)
  })
})

describe('dismissing the selected tab with the key', () => {
  /* A dismissed tab hands focus to the tab after it, and the strip chose its
     first tab, so in automatic mode focus sat on one tab while another was
     selected. */
  const dismissible = `
    <helix-headless-tabs active="c">
      <helix-headless-tab dismissible value="a">Alpha</helix-headless-tab>
      <helix-headless-tab dismissible value="b">Beta</helix-headless-tab>
      <helix-headless-tab dismissible value="c">Gamma</helix-headless-tab>
      <helix-headless-tab dismissible value="d">Delta</helix-headless-tab>
      <helix-headless-tab-panel slot="panels" value="a">A</helix-headless-tab-panel>
      <helix-headless-tab-panel slot="panels" value="b">B</helix-headless-tab-panel>
      <helix-headless-tab-panel slot="panels" value="c">C</helix-headless-tab-panel>
      <helix-headless-tab-panel slot="panels" value="d">D</helix-headless-tab-panel>
    </helix-headless-tabs>`

  const dismiss = async (value: string): Promise<Updatable & { active: string }> => {
    const host = (await mount(
      dismissible.replace('active="c"', `active="${value}"`),
    )) as Updatable & { active: string }
    host.addEventListener('helix-dismiss', (event) => {
      const tab = event.target as HTMLElement
      host.querySelector(`helix-headless-tab-panel[value="${tab.getAttribute('value')}"]`)?.remove()
      tab.remove()
    })
    const tab = host.querySelector(`helix-headless-tab[value="${value}"]`) as Updatable
    const control = part(tab, 'tab') as HTMLElement
    control.focus()
    control.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'Delete',
      }),
    )
    await turn(host)
    await new Promise((done) => setTimeout(done, 0))
    await turn(host)
    return host
  }

  /* The document reports the tab's host, the control being inside its shadow root. */
  const focused = (host: HTMLElement): string | null => {
    const active = document.activeElement
    return active && host.contains(active) ? active.getAttribute('value') : null
  }

  test('selects the tab after it, which is the tab that takes focus', async () => {
    const host = await dismiss('c')
    expect(host.active).toBe('d')
    expect(focused(host)).toBe('d')
    expect(hasState(tabs(host)[2] as Element, 'selected')).toBe(true)
  })

  test('selects the tab before it where it was the last', async () => {
    const host = await dismiss('d')
    expect(host.active).toBe('c')
    expect(focused(host)).toBe('c')
  })
})

describe('a strip with more tabs than fit', () => {
  /* Web Awesome's scroll buttons. happy-dom lays nothing out, so the strip's
     lengths are given to it. */
  const overflowing = async (): Promise<{
    host: Updatable
    strip: HTMLElement
    scrolled: number[]
  }> => {
    const host = (await mount(
      markup.replace('<helix-headless-tabs', '<helix-headless-tabs scroll-controls'),
    )) as Updatable
    await turn(host)
    const strip = part(host, 'tabs') as HTMLElement
    const scrolled: number[] = []
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 200 })
    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 500 })
    strip.scrollBy = ((options: ScrollToOptions) => {
      scrolled.push(options.left ?? 0)
    }) as typeof strip.scrollBy
    strip.dispatchEvent(new Event('scroll'))
    await turn(host)
    return { host, scrolled, strip }
  }

  test('shows a button at each end it can scroll toward, hidden from screen readers', async () => {
    const { host, strip } = await overflowing()
    const start = part(host, 'scroll-start') as HTMLElement
    const end = part(host, 'scroll-end') as HTMLElement
    expect(start.hidden).toBe(true)
    expect(end.hidden).toBe(false)
    expect(end.getAttribute('aria-hidden')).toBe('true')
    expect(end.getAttribute('tabindex')).toBe('-1')
    Object.defineProperty(strip, 'scrollLeft', { configurable: true, value: 300 })
    strip.dispatchEvent(new Event('scroll'))
    await turn(host)
    expect(start.hidden).toBe(false)
    expect(end.hidden).toBe(true)
  })

  test('a press scrolls most of the strip toward that end', async () => {
    const { host, scrolled } = await overflowing()
    ;(part(host, 'scroll-end') as HTMLElement).click()
    expect(scrolled).toEqual([150])
  })

  test('draws no buttons unless asked', async () => {
    const host = (await mount(markup)) as Updatable
    await turn(host)
    expect(part(host, 'scroll-start')).toBeNull()
    expect(part(host, 'scroll-end')).toBeNull()
  })
})

/* A pane's pages and shells live outside the set, so its tabs are a strip with
   no panels, and the set has to work the same without them. */
describe('tabs with no panels', () => {
  test('select, move with the keys, and say which tab is current', async () => {
    const host = (await mount(`
      <helix-headless-tabs default-active="one" label="Pages">
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
      </helix-headless-tabs>`)) as Updatable & { active: string }
    await turn(host)
    const heard: string[] = []
    host.addEventListener('helix-activate', () => heard.push(host.active))
    const first = tabs(host)[0] as HTMLElement
    first.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowRight' }),
    )
    await turn(host)
    expect(host.active).toBe('two')
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)
    expect(heard).toEqual(['two'])
    const control = part(tabs(host)[1] as HTMLElement, 'tab') as HTMLElement & {
      ariaControlsElements?: Element[] | null
    }
    expect(control.ariaControlsElements ?? []).toEqual([])
  })
})

describe('find in page', () => {
  /* A panel whose tab is not selected was plain `hidden`, so find in page
     never searched it. Accordion sections were searched and tab panels were
     not, on the same page. */
  test('an inactive panel is hidden until found, and no tab stop', async () => {
    const host = (await mount(markup)) as Updatable
    await turn(host)
    const second = part(panels(host)[1] as HTMLElement, 'panel') as HTMLElement
    expect(second.getAttribute('hidden')).toBe('until-found')
    expect(second.hasAttribute('tabindex')).toBe(false)
    expect(second.getAttribute('aria-hidden')).toBe('true')
    const first = part(panels(host)[0] as HTMLElement, 'panel')
    expect(first?.hasAttribute('hidden')).toBe(false)
    expect(first?.hasAttribute('aria-hidden')).toBe(false)
  })

  test('a match in an inactive panel selects its tab', async () => {
    const host = (await mount(markup)) as Updatable & { active: string }
    await turn(host)
    const second = part(panels(host)[1] as HTMLElement, 'panel') as HTMLElement
    second.dispatchEvent(new Event('beforematch'))
    await turn(host)
    await (panels(host)[1] as Updatable).updateComplete
    expect(host.active).toBe('two')
    expect(hasState(tabs(host)[1] as Element, 'selected')).toBe(true)
    expect(second.hasAttribute('hidden')).toBe(false)
  })

  /* In the browser's order: the event, its listeners and their microtasks, and
     only then the removal of `hidden`, as on the accordion item. */
  test('a refused change puts the panel back to hidden until found', async () => {
    const host = (await mount(markup)) as Updatable & { active: string }
    await turn(host)
    host.addEventListener('helix-before-activate', (event) => event.preventDefault())
    const second = part(panels(host)[1] as HTMLElement, 'panel') as HTMLElement
    second.dispatchEvent(new Event('beforematch'))
    await Promise.resolve()
    second.removeAttribute('hidden')
    await new Promise((resolve) => setTimeout(resolve))
    await host.updateComplete
    expect(host.active).toBe('one')
    expect(second.getAttribute('hidden')).toBe('until-found')
  })

  test('the tabs turn it off for every panel, and a panel turns it back on', async () => {
    const host = (await mount(`
      <helix-headless-tabs default-active="one" hidden-until-found="false">
        <helix-headless-tab value="one">One</helix-headless-tab>
        <helix-headless-tab value="two">Two</helix-headless-tab>
        <helix-headless-tab value="three">Three</helix-headless-tab>
        <helix-headless-tab-panel slot="panels" value="one">First</helix-headless-tab-panel>
        <helix-headless-tab-panel slot="panels" value="two">Second</helix-headless-tab-panel>
        <helix-headless-tab-panel slot="panels" value="three" hidden-until-found>Third</helix-headless-tab-panel>
      </helix-headless-tabs>`)) as Updatable
    await turn(host)
    await new Promise((resolve) => setTimeout(resolve))
    for (const panel of panels(host)) {
      await panel.updateComplete
    }
    expect(part(panels(host)[1] as HTMLElement, 'panel')?.getAttribute('hidden')).toBe('')
    expect(part(panels(host)[2] as HTMLElement, 'panel')?.getAttribute('hidden')).toBe(
      'until-found',
    )
  })
})

describe('a panel whose only control is a component', () => {
  test('is no tab stop of its own, once the component has rendered', async () => {
    const host = (await mount(`<helix-headless-tabs label="Settings">
      <helix-headless-tab value="a">A</helix-headless-tab>
      <helix-headless-tab-panel value="a"><helix-headless-switch id="sw">On</helix-headless-switch></helix-headless-tab-panel>
    </helix-headless-tabs>`)) as HTMLElement
    await new Promise((resolve) => setTimeout(resolve, 60))
    const panel = host.querySelector('helix-headless-tab-panel') as HTMLElement
    const stop = panel.shadowRoot?.querySelector('[role="tabpanel"], [part="panel"]')
    expect(stop?.getAttribute('tabindex') ?? null).not.toBe('0')
  })
})
