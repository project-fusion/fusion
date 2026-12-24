import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../../switch/index.js')
  await import('../index.js')
  await import('../../megamenu/index.js')
  await import('../../tooltip/index.js')
})

const bar = `<helix-headless-navigation label="Sections">
  <a aria-current="page" data-navigation-item href="/design">Design</a>
  <a data-navigation-item href="/mind">Mind</a>
</helix-headless-navigation>`

describe('nav bar', () => {
  test('wraps its links in a named landmark', async () => {
    const nav = await mount(bar)
    expect(part(nav, 'nav')?.tagName).toBe('NAV')
    expect(part(nav, 'nav')?.getAttribute('aria-label')).toBe('Sections')
  })

  test('the indicator is hidden from assistive technology', async () => {
    // It is a moving mark that repeats what `aria-current` already says.
    const nav = await mount(bar)
    expect(part(nav, 'indicator')?.getAttribute('aria-hidden')).toBe('true')
  })

  /* A marker of your own rides the indicator's geometry, and it is no
     destination: the arrow keys and the marker read only the default slot. */
  test('takes a marker of your own inside the indicator, and does not count it as a destination', async () => {
    const nav = await mount(
      bar.replace('<a aria-current', '<span slot="indicator" id="mine"></span><a aria-current'),
    )
    const slot = nav.shadowRoot?.querySelector('slot[name="indicator"]') as HTMLSlotElement
    expect(slot.parentElement).toBe(part(nav, 'indicator') as HTMLElement)
    expect(slot.assignedElements()[0]?.id).toBe('mine')
    const items = (nav as unknown as { items: HTMLElement[] }).items
    expect(items.map((item) => item.textContent)).toEqual(['Design', 'Mind'])
  })

  test("the current item is the consumer's `aria-current`, not a copy of it", async () => {
    // Marking it twice would let the two drift, and `aria-current` is what
    // navigation actually uses.
    const nav = await mount(bar)
    const current = nav.querySelectorAll('[aria-current="page"]')
    expect(current).toHaveLength(1)
    expect(current[0]?.getAttribute('href')).toBe('/design')
  })
})

describe('naming the landmark', () => {
  /* A footer navigation written the usual way was a second "Main". */
  test('takes its name from an aria-label on the host', async () => {
    const nav = await mount(
      '<helix-headless-navigation aria-label="Footer"><a href="/a">A</a></helix-headless-navigation>',
    )
    expect(part(nav, 'nav')?.getAttribute('aria-label')).toBe('Footer')
  })
})

/* Browser only: the marker is placed by measuring, and happy-dom has no layout. */
const measured = hasLayout() ? test : (): void => {}

describe('the marker on a sidebar of sections', () => {
  measured('follows aria-current="location" as it follows page', async () => {
    const nav = await mount(`<helix-headless-navigation orientation="vertical">
      <a href="#one">One</a><a aria-current="location" href="#two">Two</a>
    </helix-headless-navigation>`)
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(part(nav, 'indicator')?.hasAttribute('data-placed')).toBe(true)
  })
})

describe('a megamenu among the destinations', () => {
  const placed = (nav: HTMLElement): boolean =>
    part(nav, 'indicator')?.hasAttribute('data-placed') ?? false
  const settled = async (nav: HTMLElement): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve))
    await (nav as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
  }

  measured('takes the marker while it is `current`, with nothing marked in its panel', async () => {
    const nav = (await mount(`<helix-headless-navigation label="Sections">
      <a href="/design">Design</a>
      <helix-headless-megamenu label="Products"><a href="/a">A</a></helix-headless-megamenu>
    </helix-headless-navigation>`)) as HTMLElement
    await settled(nav)
    expect(placed(nav)).toBe(false)
    const section = nav.querySelector('helix-headless-megamenu') as HTMLElement
    section.setAttribute('current', '')
    await settled(nav)
    expect(placed(nav)).toBe(true)
    section.removeAttribute('current')
    await settled(nav)
    expect(placed(nav)).toBe(false)
  })

  measured(
    'gives the marker up when the marked link in its panel is removed, and takes it with one added',
    async () => {
      const nav = (await mount(`<helix-headless-navigation label="Sections">
      <a href="/design">Design</a>
      <helix-headless-megamenu label="Products"><a aria-current="page" href="/a">A</a></helix-headless-megamenu>
    </helix-headless-navigation>`)) as HTMLElement
      await settled(nav)
      expect(placed(nav)).toBe(true)
      const link = nav.querySelector('[aria-current]') as HTMLElement
      link.remove()
      await settled(nav)
      expect(placed(nav)).toBe(false)
      nav.querySelector('helix-headless-megamenu')?.append(link)
      await settled(nav)
      expect(placed(nav)).toBe(true)
    },
  )
})

describe('the arrow keys', () => {
  /* Radix's navigation menu: the arrows move along the bar's destinations, and
     a megamenu among them is reached at its trigger. */
  const keyed = `<helix-headless-navigation arrows label="Sections">
    <a href="/design">Design</a>
    <helix-headless-megamenu label="Products"><a href="/a">A</a></helix-headless-megamenu>
    <a href="/mind">Mind</a>
  </helix-headless-navigation>`

  const press = (from: Element, key: string): boolean => {
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key,
    })
    from.dispatchEvent(event)
    return event.defaultPrevented
  }

  test('move along the row, reach a megamenu at its trigger, and stop at the ends', async () => {
    const nav = await mount(keyed)
    const [design, mind] = [...nav.querySelectorAll(':scope > a')] as HTMLElement[]
    const mega = nav.querySelector('helix-headless-megamenu') as HTMLElement & {
      updateComplete: Promise<unknown>
    }
    await mega.updateComplete
    design?.focus()
    const trigger = (mega as unknown as { navigationControl: HTMLElement }).navigationControl
    expect(trigger.getAttribute('part')).toBe('trigger')
    expect(press(design as HTMLElement, 'ArrowRight')).toBe(true)
    expect(document.activeElement).toBe(mega)
    press(trigger, 'ArrowRight')
    expect(document.activeElement).toBe(mind ?? null)
    press(mind as HTMLElement, 'ArrowRight')
    expect(document.activeElement).toBe(mind ?? null)
    press(mind as HTMLElement, 'Home')
    expect(document.activeElement).toBe(design ?? null)
  })

  test('leave the other axis to the page, and do nothing unless asked for', async () => {
    const nav = await mount(keyed)
    const design = nav.querySelector('a') as HTMLElement
    expect(press(design, 'ArrowDown')).toBe(false)
    const plain = await mount(bar)
    expect(press(plain.querySelector('a') as HTMLElement, 'ArrowRight')).toBe(false)
  })
})

describe('destinations written as a list', () => {
  const listed = `<helix-headless-navigation arrows label="Sections">
    <ul role="list">
      <li><a href="/design">Design</a></li>
      <li><a aria-current="page" href="/mind">Mind</a></li>
      <li><a href="/work">Work</a></li>
    </ul>
  </helix-headless-navigation>`

  test('are walked by the arrow keys, item by item', async () => {
    const nav = await mount(listed)
    const design = nav.querySelector('a[href="/design"]') as HTMLElement
    const mind = nav.querySelector('a[href="/mind"]') as HTMLElement
    const work = nav.querySelector('a[href="/work"]') as HTMLElement
    const press = (from: Element, key: string): boolean => {
      const event = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key,
      })
      from.dispatchEvent(event)
      return event.defaultPrevented
    }
    design.focus()
    expect(press(design, 'ArrowRight')).toBe(true)
    expect(document.activeElement).toBe(mind)
    press(mind, 'End')
    expect(document.activeElement).toBe(work)
  })

  test('put the marker on the item whose link is current', async () => {
    const nav = await mount(listed)
    /* What the marker is placed on, read from the controller that places it. */
    const placing = (
      nav as unknown as {
        indicator: { options: { active(): Element | undefined } }
      }
    ).indicator.options
    expect(placing.active()?.textContent?.trim()).toBe('Mind')
  })
})

describe('two navigations with one name', () => {
  const warnedOn = async (markup: string): Promise<string[]> => {
    const warnings: string[] = []
    const original = console.warn
    console.warn = (message: string) => warnings.push(message)
    try {
      document.body.innerHTML = markup
      /* **Drawn first, and then a task.** The check runs a task after the first
         render. A 50ms wait set here began before the render, and in WebKit on a
         slow runner it ended first, with no warning yet. */
      await Promise.all(
        [...document.body.children].map(
          (one) => (one as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete,
        ),
      )
      await new Promise((done) => setTimeout(done))
    } finally {
      console.warn = original
    }
    return warnings
  }

  /* A screen reader lists landmarks by name, and two called "Main" cannot be
     told apart. */
  test('warn once, from the later one', async () => {
    const warnings = await warnedOn(
      '<helix-headless-navigation><a href="/">Home</a></helix-headless-navigation><helix-headless-navigation><a href="/legal">Legal</a></helix-headless-navigation>',
    )
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('has the name "Main"')
  })

  test('and two named apart do not', async () => {
    const warnings = await warnedOn(
      '<helix-headless-navigation><a href="/">Home</a></helix-headless-navigation><helix-headless-navigation aria-label="Footer"><a href="/legal">Legal</a></helix-headless-navigation>',
    )
    expect(warnings).toEqual([])
  })
})

describe('a navigation holding an open disclosure', () => {
  /* A page dims what lies under an open megamenu panel by this state. */
  test('is open while one is, and not once it closes', async () => {
    const nav = await mount(`<helix-headless-navigation label="Sections">
      <details><summary>More</summary><a href="/a">A</a></details>
    </helix-headless-navigation>`)
    const details = nav.querySelector('details') as HTMLDetailsElement
    /* As the browser sends it, which happy-dom has no class for. */
    const toggle = (newState: string): Event => Object.assign(new Event('toggle'), { newState })
    details.dispatchEvent(toggle('open'))
    expect(hasState(nav, 'open')).toBe(true)
    details.dispatchEvent(toggle('closed'))
    expect(hasState(nav, 'open')).toBe(false)
  })
})

describe('a collapsed column', () => {
  const column = `<helix-headless-navigation collapsed label="Workspace" orientation="vertical">
    <helix-headless-tooltip content="Home">
      <helix-headless-navigation-item href="/home">Home</helix-headless-navigation-item>
    </helix-headless-tooltip>
    <helix-headless-tooltip content="Inbox">
      <helix-headless-navigation-item current="page" href="/inbox">Inbox</helix-headless-navigation-item>
    </helix-headless-tooltip>
  </helix-headless-navigation>`

  test('reflects collapsed, so the sheet draws its items as tiles', async () => {
    const nav = await mount(column)
    expect(nav.hasAttribute('collapsed')).toBe(true)
    ;(nav as unknown as { collapsed: boolean }).collapsed = false
    await (nav as unknown as { updateComplete: Promise<unknown> }).updateComplete
    expect(nav.hasAttribute('collapsed')).toBe(false)
  })

  /* A Tooltip draws no box of its own, so measured in the item's place the
     marker sat at nothing. */
  test('reads the item inside each tooltip as the destination, and marks the current one', async () => {
    const nav = await mount(column)
    const items = (nav as unknown as { items: HTMLElement[] }).items
    expect(items.map((item) => item.localName)).toEqual([
      'helix-headless-navigation-item',
      'helix-headless-navigation-item',
    ])
    const placing = (
      nav as unknown as {
        indicator: { options: { active(): Element | undefined } }
      }
    ).indicator.options
    expect(placing.active()?.getAttribute('href')).toBe('/inbox')
  })

  const down = (from: Element): void => {
    from.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'ArrowDown',
      }),
    )
  }

  test('reads a link of your own inside a tooltip too, and the arrow keys walk through the tooltips', async () => {
    const nav =
      await mount(`<helix-headless-navigation arrows collapsed label="Own" orientation="vertical">
      <helix-headless-tooltip content="Home"><a href="/home">Home</a></helix-headless-tooltip>
      <helix-headless-tooltip content="Inbox"><a aria-current="page" href="/inbox">Inbox</a></helix-headless-tooltip>
    </helix-headless-navigation>`)
    const items = (nav as unknown as { items: HTMLElement[] }).items
    expect(items.map((item) => item.getAttribute('href'))).toEqual(['/home', '/inbox'])
    const [home, inbox] = items as [HTMLElement, HTMLElement]
    home.focus()
    down(home)
    expect(document.activeElement).toBe(inbox)
  })

  /* A Tooltip set beside its destination with `for` is no destination: counted,
     the arrow keys stopped on it and the fold measured it. */
  test('skips a tooltip set beside its destination with `for`', async () => {
    const nav =
      await mount(`<helix-headless-navigation arrows label="Beside" orientation="vertical">
      <a href="/home" id="home-link">Home</a>
      <helix-headless-tooltip content="Home" for="home-link"></helix-headless-tooltip>
      <a href="/inbox">Inbox</a>
    </helix-headless-navigation>`)
    const items = (nav as unknown as { items: HTMLElement[] }).items
    expect(items.map((item) => item.getAttribute('href'))).toEqual(['/home', '/inbox'])
    const [home, inbox] = items as [HTMLElement, HTMLElement]
    home.focus()
    down(home)
    expect(document.activeElement).toBe(inbox)
  })
})

describe('a destination that is a component', () => {
  test('takes the arrow keys, whatever is inside it', async () => {
    const host = (await mount(`<helix-headless-navigation label="Main" arrows>
      <a href="#one" id="one">One</a><span><helix-headless-switch id="sw">On</helix-headless-switch></span><a href="#two" id="two">Two</a>
    </helix-headless-navigation>`)) as HTMLElement
    const right = (): boolean =>
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key: 'ArrowRight',
        }),
      )
    host.querySelector<HTMLElement>('#one')?.focus()
    right()
    expect(document.activeElement?.id).toBe('sw')
    right()
    expect(document.activeElement?.id).toBe('two')
  })
})
