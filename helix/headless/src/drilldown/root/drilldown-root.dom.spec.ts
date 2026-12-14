import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import {
  hasLayout,
  hasState,
  internalsOf,
  mount,
  part,
  registerDom,
  role,
} from '@fusion.dev/helix-testing/dom'

/* happy-dom before the element, and the import dynamic for that reason: an
   element registered against the `customElements` happy-dom then replaces never
   upgrades, and every read comes back undefined. */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Item = HTMLElement & { onPage: boolean; showingPage: boolean; value: string }
type Stack = HTMLElement & { back(): boolean; updateComplete: Promise<boolean> }

const stack = async (): Promise<Stack> =>
  (await mount(
    `<helix-headless-drilldown label="Settings">
      <helix-headless-drilldown-item value="appearance">Appearance
        <helix-headless-drilldown-item slot="page" value="theme">Theme</helix-headless-drilldown-item>
      </helix-headless-drilldown-item>
      <helix-headless-drilldown-item value="about">About</helix-headless-drilldown-item>
    </helix-headless-drilldown>`,
  )) as Stack

/** The rows a reader can see, which is the whole of what a page is. */
const showing = (host: HTMLElement): string[] =>
  [...host.querySelectorAll('helix-headless-drilldown-item')]
    .filter((item) => (item as Item).onPage)
    .map((item) => (item as Item).value)

const press = async (host: Stack, target: Element): Promise<void> => {
  target.shadowRoot?.querySelector<HTMLElement>('[part="item"]')?.click()
  await host.updateComplete
}

describe('drilldown', () => {
  /* The rows are the menu, and the back button and the title sit above it: a
     menu may hold only rows, groups and separators, and the host held both. */
  test('the page of rows is the menu, and the way back is outside it', async () => {
    const host = await stack()
    expect(role(host)).toBeNull()
    expect(host.hasAttribute('role')).toBe(false)
    const page = part(host, 'page')
    expect(page?.getAttribute('role')).toBe('menu')
    expect(page?.getAttribute('aria-label')).toBe('Settings')
    await press(host, host.querySelector('[value="appearance"]') as Element)
    await host.updateComplete
    expect(page?.contains(part(host, 'back'))).toBe(false)
    expect(page?.getAttribute('aria-labelledby')).toBe(part(host, 'title')?.id)
  })

  test('only the top page shows to begin with', async () => {
    expect(showing(await stack())).toEqual(['appearance', 'about'])
  })

  test('a row with a page drills instead of announcing', async () => {
    /* Going somewhere and choosing something are different acts. A consumer
       listening for a choice should not hear navigation as one, so the row that
       drills stops its own event. */
    const host = await stack()
    let heard = ''
    host.addEventListener('helix-before-select', (event) => {
      heard = (event as CustomEvent<{ value: string }>).detail.value
    })
    await press(host, host.querySelector('helix-headless-drilldown-item') as Element)
    expect(showing(host)).toEqual(['theme'])
    expect(heard).toBe('')
  })

  test('and refusing that choice leaves the stack on its page', async () => {
    /* `helix-before-select` is cancelable and the row documents it as refusable. The
       drill is the one thing in the library that acts on it, so a refusal
       nothing read left the stack moving anyway: valid code, no error, and the
       navigation happening regardless.

       Refused from above and in capture, which is the only position there is.
       This element stops the event in capture so a consumer does not hear
       navigation as a choice, and that stop is ahead of the row and of the host
       alike, so a listener nearer the event never runs at all. */
    const host = await stack()
    const refuse = (event: Event): void => event.preventDefault()
    document.addEventListener('helix-before-select', refuse, true)
    await press(host, host.querySelector('helix-headless-drilldown-item') as Element)
    document.removeEventListener('helix-before-select', refuse, true)
    expect(showing(host)).toEqual(['appearance', 'about'])
  })

  test('a row with no page announces instead of drilling', async () => {
    const host = await stack()
    let heard = ''
    host.addEventListener('helix-before-select', (event) => {
      heard = (event as CustomEvent<{ value: string }>).detail.value
    })
    /* By value, not by index. `querySelectorAll` finds nested rows too, so
       index 1 is the page's own row rather than the second row of this page. */
    await press(host, host.querySelector('[value="about"]') as Element)
    expect(heard).toBe('about')
    expect(showing(host)).toEqual(['appearance', 'about'])
  })

  test('back returns one page and says which way it went', async () => {
    // The direction is the stack's to know: both moves replace one page with
    // another, and nothing downstream can tell them apart without being told.
    const host = await stack()
    await press(host, host.querySelector('helix-headless-drilldown-item') as Element)
    expect(host.getAttribute('data-direction')).toBe('forward')
    expect(hasState(host, 'drilled')).toBe(true)

    host.back()
    await host.updateComplete
    expect(host.getAttribute('data-direction')).toBe('back')
    expect(hasState(host, 'drilled')).toBe(false)
    expect(showing(host)).toEqual(['appearance', 'about'])
  })

  test('records the way it went as a state, and writes it again for every move', async () => {
    /* Two moves the same way left the same rule in force, so the second page
       arrived still. The mark comes off and goes back on for each move. */
    const host = (await mount(
      `<helix-headless-drilldown label="Settings">
        <helix-headless-drilldown-item value="a">A
          <helix-headless-drilldown-item slot="page" value="b">B
            <helix-headless-drilldown-item slot="page" value="c">C</helix-headless-drilldown-item>
          </helix-headless-drilldown-item>
        </helix-headless-drilldown-item>
      </helix-headless-drilldown>`,
    )) as Stack
    await press(host, host.querySelector('[value="a"]') as Element)
    expect(hasState(host, 'forward')).toBe(true)
    expect(hasState(host, 'back')).toBe(false)
    /* What the attribute held before each write: absent once, on the way. */
    const before: (string | null)[] = []
    const watcher = new MutationObserver((records) => {
      for (const record of records) {
        before.push(record.oldValue)
      }
    })
    watcher.observe(host, {
      attributeFilter: ['data-direction'],
      attributeOldValue: true,
      attributes: true,
    })
    await new Promise((resolve) => setTimeout(resolve))
    await press(host, host.querySelector('[value="b"]') as Element)
    await new Promise((resolve) => setTimeout(resolve))
    watcher.disconnect()
    expect(before).toContain(null)
    expect(host.getAttribute('data-direction')).toBe('forward')
    host.back()
    await host.updateComplete
    expect(hasState(host, 'back')).toBe(true)
    expect(hasState(host, 'forward')).toBe(false)
  })

  test('back at the top does nothing and says so', async () => {
    const host = await stack()
    expect(host.back()).toBe(false)
  })

  test('the header arrives with the page, not before it', async () => {
    // Nothing to go back to at the top, so no bar and no empty title.
    const host = await stack()
    expect(host.shadowRoot?.querySelector('[part="header"]')).toBeNull()
    await press(host, host.querySelector('helix-headless-drilldown-item') as Element)
    expect(host.shadowRoot?.querySelector('[part="title"]')?.textContent?.trim()).toBe('Appearance')
  })

  /* The row renders its page's slot in two places, beside the row and as the
     page, and going in and out swaps one for the other. The slot thrown away
     fires on its way out with nothing assigned, which is what cleared every
     caret in `Menu` after one drill-in until it read the live slot instead. */
  test('the row that opened a page still says so after coming back from it', async () => {
    const host = await stack()
    const appearance = host.querySelector('[value="appearance"]') as HTMLElement
    const mark = () => appearance.shadowRoot?.querySelector('[part="mark"]') ?? null
    expect(mark()).not.toBeNull()
    expect(
      host.querySelector('[value="about"]')?.shadowRoot?.querySelector('[part="mark"]'),
    ).toBeNull()

    await press(host, appearance)
    host.back()
    await host.updateComplete
    await (appearance as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mark()).not.toBeNull()
  })
})

/* In is where a row's caret points, along the line, and back is the other way.
   On a right-to-left page the caret points left, and the right arrow had gone
   in past it.

   A browser's, because the stack finds the row a press came from by
   `:focus-within`, and happy-dom does not match it on a row whose focus is
   inside its own shadow root: there, no press comes from any row. */
const browser = hasLayout() ? test : (): void => {}

const key = async (host: Stack, name: string): Promise<void> => {
  host.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: name }))
  await host.updateComplete
}

const onAppearance = async (): Promise<Stack> => {
  const host = await stack()
  ;(host.querySelector('[value="appearance"]') as HTMLElement & { focusItem(): void }).focusItem()
  return host
}

describe('the horizontal arrows', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('dir')
  })

  browser('go in with the right arrow and back with the left', async () => {
    const host = await onAppearance()
    await key(host, 'ArrowRight')
    expect(showing(host)).toEqual(['theme'])
    await key(host, 'ArrowLeft')
    expect(showing(host)).toEqual(['appearance', 'about'])
  })

  browser('and the other way round on a right-to-left page', async () => {
    document.documentElement.dir = 'rtl'
    const host = await onAppearance()
    await key(host, 'ArrowRight')
    expect(showing(host)).toEqual(['appearance', 'about'])
    await key(host, 'ArrowLeft')
    expect(showing(host)).toEqual(['theme'])
    await key(host, 'ArrowRight')
    expect(showing(host)).toEqual(['appearance', 'about'])
  })
})

/**
 * Moving within a page is `KeyboardNavigationController`'s, reached by reserving
 * the horizontal pair the drill uses.
 *
 * Asserted here rather than taken on trust, because reserving is a claim about
 * the keys this component binds and nothing else holds the two halves together:
 * the vertical pair and Home and End have to still move, and the horizontal
 * pair has to still drill.
 */
describe('moving within a page', () => {
  const current = (): string => (document.activeElement as Item | null)?.value ?? ''

  browser('down and up walk the rows, and the ends join up', async () => {
    const host = await onAppearance()
    await key(host, 'ArrowDown')
    expect(current()).toBe('about')
    await key(host, 'ArrowDown')
    expect(current()).toBe('appearance')
    await key(host, 'ArrowUp')
    expect(current()).toBe('about')
  })

  /* Backward from nothing is the last row, which is the controller's reading
     and `Menu`'s: a reader arrowing up into a page they have not entered wants
     the end of it. */
  browser('up from nothing lands on the last row', async () => {
    const host = await stack()
    await key(host, 'ArrowUp')
    expect(current()).toBe('about')
  })

  browser('Home and End go to the ends', async () => {
    const host = await onAppearance()
    await key(host, 'End')
    expect(current()).toBe('about')
    await key(host, 'Home')
    expect(current()).toBe('appearance')
  })

  /* Arriving is not choosing here, which is why the controller is given
     `selects: false`: a row that followed itself on the way past would take the
     reader somewhere they were only passing through. */
  browser('arriving at a row does not follow it', async () => {
    const host = await onAppearance()
    let heard = ''
    host.addEventListener('helix-before-select', (event: Event) => {
      heard = (event as CustomEvent<{ value: string }>).detail.value
    })
    await key(host, 'ArrowDown')
    expect(heard).toBe('')
    expect(showing(host)).toEqual(['appearance', 'about'])
  })
})

describe('the way back out of a page', () => {
  /* The header's control is a caret and nothing else, so `backLabel` is its
     whole accessible name: unnamed, a reader two pages in hears "button" and
     has to press it to find out what it does.

     It cannot be asserted on the server. Whether there is anywhere to go back
     to is a fact about children, and Lit SSR gives this element no tree to read
     them from, so a served drilldown is always at its root.

     A phrase the component does not default to, `backLabel` holding "Back", so
     a template writing the literal would not satisfy this. */
  test('is named, and exists only once there is somewhere to go back to', async () => {
    const host = await stack()
    host.setAttribute('back-label', 'Up one')
    await host.updateComplete
    expect(part(host, 'back')).toBeNull()

    await press(host, host.querySelector('[value="appearance"]') as Element)
    expect(part(host, 'back')?.getAttribute('aria-label')).toBe('Up one')
  })

  test('an arrow in a field on the page moves its caret, and Escape still goes back', async () => {
    /* A filter above the rows is the case: ArrowLeft there went back a page,
       out from under a reader who was only editing what they had typed. */
    const host = await stack()
    await press(host, host.querySelector('[value="appearance"]') as Element)
    const field = document.createElement('input')
    host.append(field)
    field.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowLeft' }),
    )
    await host.updateComplete
    expect(showing(host)).toContain('theme')

    field.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }),
    )
    await host.updateComplete
    expect(showing(host)).not.toContain('theme')
  })
})

describe('a page inside a page', () => {
  /* Three levels: the top row's page holds a row whose own page holds Dark. The
     top row drew nothing once its page was no longer the one showing, so its
     `page` slot went with it, and the middle row and every row below it fell
     out of the flat tree: a titled menu with no rows in it, and focus on the
     body. */
  const deep = async (): Promise<Stack> =>
    (await mount(
      `<helix-headless-drilldown label="Settings">
        <helix-headless-drilldown-item value="appearance">Appearance
          <helix-headless-drilldown-item slot="page" value="theme">Theme
            <helix-headless-drilldown-item slot="page" value="dark">Dark</helix-headless-drilldown-item>
          </helix-headless-drilldown-item>
        </helix-headless-drilldown-item>
      </helix-headless-drilldown>`,
    )) as Stack

  /** Waits for the stack and for every row it rewrote. */
  const settle = async (host: Stack): Promise<void> => {
    await host.updateComplete
    for (const item of host.querySelectorAll('helix-headless-drilldown-item')) {
      await (item as unknown as Stack).updateComplete
    }
  }

  test('shows its rows, reached through the pages above it', async () => {
    const host = await deep()
    await press(host, host.querySelector('[value="appearance"]') as Element)
    await settle(host)
    const theme = host.querySelector('[value="theme"]') as HTMLElement
    await press(host, theme)
    await settle(host)
    expect(showing(host)).toEqual(['dark'])
    const dark = host.querySelector('[value="dark"]') as HTMLElement
    const passed = (row: Element | null): Element[] =>
      row?.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="page"]')?.assignedElements() ?? []
    expect(passed(host.querySelector('[value="appearance"]'))).toContain(theme)
    expect(passed(theme)).toContain(dark)
    expect(part(dark, 'item')).not.toBeNull()
  })

  test('and the way back returns through each of them', async () => {
    const host = await deep()
    await press(host, host.querySelector('[value="appearance"]') as Element)
    await settle(host)
    await press(host, host.querySelector('[value="theme"]') as Element)
    await settle(host)
    expect(host.back()).toBe(true)
    await host.updateComplete
    expect(showing(host)).toEqual(['theme'])
    expect(host.back()).toBe(true)
    await host.updateComplete
    expect(showing(host)).toEqual(['appearance'])
  })
})

/* What this family says where there is nothing in it, and while it is fetching.
 *
 * **The words, the moment they appear and which of the two beats the other
 * belong to `MixinCollection`**, which has its own spec beside it in
 * `helix/core`. What belongs here is the one thing the mixin cannot decide,
 * which is what *this* family counts as having rows: every host passes a
 * different expression, so one that got it wrong says "Nothing to show" over a
 * full set, or says nothing at all over an empty one, with the mixin behaving
 * perfectly either way.
 *
 * Words the mixin does not default to, since it holds "Nothing to show" and
 * "Loading": read against those, the assertion is satisfied by the mixin alone
 * and says nothing about the string reaching it from here. */
describe('an empty page of a drilldown', () => {
  test('says the consumer’s words where there is nothing in it', async () => {
    const host = await mount(
      '<helix-headless-drilldown label="Settings" empty-text="Nothing here yet"></helix-headless-drilldown>',
    )
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    expect(part(host, 'empty')?.textContent?.trim()).toBe('Nothing here yet')
  })

  test('and says it is fetching instead, which beats being empty', async () => {
    /* A set that has not arrived is not a set that is empty, so a reader is
       never told there is nothing while a request is still in flight. */
    const host = await mount(
      '<helix-headless-drilldown label="Settings" loading loading-text="Still fetching"></helix-headless-drilldown>',
    )
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    expect(part(host, 'loading')?.textContent?.trim()).toBe('Still fetching')
    expect(part(host, 'empty')).toBeNull()
  })
})

describe('moving through a page by key', () => {
  const rows = async (): Promise<{ host: Stack; items: HTMLElement[] }> => {
    const host = (await mount(
      `<helix-headless-drilldown label="Settings">
        <helix-headless-drilldown-item value="appearance">Appearance</helix-headless-drilldown-item>
        <helix-headless-drilldown-item disabled value="locked">Locked</helix-headless-drilldown-item>
        <helix-headless-drilldown-item value="about">About</helix-headless-drilldown-item>
      </helix-headless-drilldown>`,
    )) as Stack
    const items = [...host.querySelectorAll('helix-headless-drilldown-item')] as HTMLElement[]
    for (const item of items) {
      await (item as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    }
    await host.updateComplete
    return { host, items }
  }

  const key = (from: Element, name: string): void => {
    from.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: name }),
    )
  }

  /* The row renders `aria-disabled` so it can be reached and say why it cannot
     be chosen, and the stack had filtered it out of the keys. */
  test('a disabled row is reached by the arrows, and choosing it does nothing', async () => {
    const { items } = await rows()
    const [appearance, locked] = items as [HTMLElement, HTMLElement]
    ;(appearance as HTMLElement & { focusItem(): void }).focusItem()
    key(appearance, 'ArrowDown')
    expect(locked.ownerDocument.activeElement).toBe(locked)
    let chosen = false
    locked.addEventListener('helix-before-select', () => {
      chosen = true
    })
    ;(locked as HTMLElement & { select(): void }).select()
    expect(chosen).toBe(false)
  })

  test('a typed letter moves to the next row whose name starts with it', async () => {
    const { items } = await rows()
    const [appearance, , about] = items as [HTMLElement, HTMLElement, HTMLElement]
    ;(appearance as HTMLElement & { focusItem(): void }).focusItem()
    key(appearance, 'a')
    expect(about.ownerDocument.activeElement).toBe(about)
  })
})

describe('the icons a drilldown draws', () => {
  /* The back arrow and a row's caret were drawn glyphs a page could only
     restyle, never replace. */
  test('are the fallbacks of slots your own icons replace', async () => {
    const host = await stack()
    const row = host.querySelector('helix-headless-drilldown-item') as Item & {
      updateComplete: Promise<boolean>
    }
    await row.updateComplete
    expect(row.shadowRoot?.querySelector('slot[name="chevron"] [part="mark"]')).not.toBeNull()
    await press(host, row)
    expect(
      host.shadowRoot?.querySelector('slot[name="back-icon"] [part="back-mark"]'),
    ).not.toBeNull()
  })
})

/* The APG's disclosure navigation, and Radix's NavigationMenu, keep places to
   go in a list of links. Menu roles are for commands. */
describe('a drilldown with navigation', () => {
  const site = async (): Promise<Stack> =>
    (await mount(
      `<helix-headless-drilldown label="Site" navigation>
        <helix-headless-drilldown-item value="docs">Docs
          <helix-headless-drilldown-item slot="page" value="intro" href="/docs/intro">Introduction</helix-headless-drilldown-item>
        </helix-headless-drilldown-item>
        <helix-headless-drilldown-item value="blog" href="/blog">Blog</helix-headless-drilldown-item>
      </helix-headless-drilldown>`,
    )) as Stack
  const internalRole = (element: Element): string | null => internalsOf(element).role ?? null

  test('is a navigation landmark named by its label, whose page is a list of items', async () => {
    const host = await site()
    expect(internalRole(host)).toBe('navigation')
    expect(internalsOf(host).ariaLabel).toBe('Site')
    const page = part(host, 'page')
    expect(page?.getAttribute('role')).toBe('list')
    const [docs, blog] = [...host.children] as HTMLElement[]
    await (blog as unknown as Stack).updateComplete
    expect(internalRole(docs as HTMLElement)).toBe('listitem')
    expect(internalRole(blog as HTMLElement)).toBe('listitem')
    const link = part(blog as HTMLElement, 'item')
    expect(link?.tagName).toBe('A')
    expect(link?.hasAttribute('role')).toBe(false)
    const opener = part(docs as HTMLElement, 'item')
    expect(opener?.hasAttribute('role')).toBe(false)
    expect(opener?.hasAttribute('aria-haspopup')).toBe(false)
  })

  /* The APG's landmark guidance: a screen reader says the role after the name,
     so a landmark named "Navigation" is read "Navigation navigation". */
  test('is an unnamed landmark without a label, never one named for its role', async () => {
    const host = (await mount(
      `<helix-headless-drilldown navigation>
        <helix-headless-drilldown-item value="blog" href="/blog">Blog</helix-headless-drilldown-item>
      </helix-headless-drilldown>`,
    )) as Stack
    expect(internalRole(host)).toBe('navigation')
    expect(internalsOf(host).ariaLabel).toBeNull()
    expect(part(host, 'page')?.hasAttribute('aria-label')).toBe(false)
  })

  test('the rows of a page below are the list, and the rows above take no place in it', async () => {
    const host = await site()
    await press(host, host.querySelector('[value="docs"]') as Element)
    await host.updateComplete
    const docs = host.querySelector('[value="docs"]') as Stack
    const intro = host.querySelector('[value="intro"]') as Stack
    const blog = host.querySelector('[value="blog"]') as Stack
    await Promise.all([docs.updateComplete, intro.updateComplete, blog.updateComplete])
    expect(internalRole(docs)).toBeNull()
    expect(internalRole(blog)).toBeNull()
    expect(internalRole(intro)).toBe('listitem')
  })

  test('without it, the host is no landmark and the rows are menu items', async () => {
    const host = await stack()
    expect(internalRole(host)).toBeNull()
    const row = host.querySelector('[value="about"]') as Stack
    await row.updateComplete
    expect(internalRole(row)).toBeNull()
    expect(part(row, 'item')?.getAttribute('role')).toBe('menuitem')
  })
})

describe('the page showing', () => {
  type Paged = Stack & { page: string }

  test('`page` follows a reader, and helix-before-navigate comes first with where they go', async () => {
    const host = (await stack()) as Paged
    const heard: string[] = []
    host.addEventListener('helix-before-navigate', (event) => {
      heard.push((event as CustomEvent<{ value: string }>).detail.value)
    })
    expect(host.page).toBe('')
    await press(host, host.querySelector('[value="appearance"]') as Element)
    await host.updateComplete
    expect(host.page).toBe('appearance')
    expect(showing(host)).toEqual(['theme'])
    host.back()
    await host.updateComplete
    expect(host.page).toBe('')
    expect(heard).toEqual(['appearance', ''])
  })

  test('helix-navigate follows a move that stood, with the page now showing', async () => {
    const host = (await stack()) as Paged
    const heard: string[] = []
    host.addEventListener('helix-navigate', (event) => {
      heard.push(`${(event as CustomEvent<{ value: string }>).detail.value}@${host.page}`)
      expect(event.cancelable).toBe(false)
    })
    await press(host, host.querySelector('[value="appearance"]') as Element)
    await host.updateComplete
    host.back()
    await host.updateComplete
    expect(heard).toEqual(['appearance@appearance', '@'])
  })

  /* A row that opens a page chooses nothing, as the drilldown's
     `helix-select` says: the move is said by `helix-navigate`, and a row with
     no page says `helix-select` once its request stands. */
  test('a row that opens a page sends no helix-select, and a row with none does', async () => {
    const host = (await stack()) as Paged
    const heard: string[] = []
    for (const name of ['helix-select', 'helix-navigate']) {
      host.addEventListener(name, (event) => {
        heard.push(`${name} ${(event as CustomEvent<{ value: string }>).detail.value}`)
      })
    }
    await press(host, host.querySelector('[value="appearance"]') as Element)
    await host.updateComplete
    host.back()
    await host.updateComplete
    await press(host, host.querySelector('[value="about"]') as Element)
    expect(heard).toEqual(['helix-navigate appearance', 'helix-navigate ', 'helix-select about'])
  })

  test('a refused helix-before-navigate keeps the page showing, and sends no helix-navigate', async () => {
    const host = (await stack()) as Paged
    host.addEventListener('helix-before-navigate', (event) => event.preventDefault())
    let told = false
    host.addEventListener('helix-navigate', () => {
      told = true
    })
    await press(host, host.querySelector('[value="appearance"]') as Element)
    await host.updateComplete
    expect(told).toBe(false)
    expect(host.page).toBe('')
    expect(showing(host)).toEqual(['appearance', 'about'])
  })

  /* A row that opens a page chooses nothing, as the drilldown's `helix-select`
     says: the move is said by `helix-navigate`, and a row with no page says
     `helix-select` once its request stands. */
  test('a row that opens a page sends no helix-select, and a row with none does', async () => {
    const host = (await stack()) as Paged
    const heard: string[] = []
    for (const name of ['helix-select', 'helix-navigate']) {
      host.addEventListener(name, (event) => {
        heard.push(`${name} ${(event as CustomEvent<{ value: string }>).detail.value}`)
      })
    }
    await press(host, host.querySelector('[value="appearance"]') as Element)
    await host.updateComplete
    host.back()
    await host.updateComplete
    await press(host, host.querySelector('[value="about"]') as Element)
    expect(heard).toEqual(['helix-navigate appearance', 'helix-navigate ', 'helix-select about'])
  })

  test('setting `page` shows that row’s page, and a value no page has shows the top', async () => {
    const host = (await stack()) as Paged
    host.page = 'appearance'
    await host.updateComplete
    expect(showing(host)).toEqual(['theme'])
    host.page = 'about'
    await host.updateComplete
    expect(showing(host)).toEqual(['appearance', 'about'])
    expect(host.page).toBe('')
  })

  /* A row had focus, `page` changed under it, and focus fell to the body,
     where the arrow keys reach nothing. */
  test('setting `page` while a row has focus takes focus into the new page', async () => {
    const host = (await stack()) as Paged
    const appearance = host.querySelector('[value="appearance"]') as Item & { focusItem(): void }
    appearance.focusItem()
    expect(document.activeElement).toBe(appearance)
    host.page = 'appearance'
    await host.updateComplete
    await host.updateComplete
    expect((document.activeElement as Item | null)?.value).toBe('theme')
    host.page = ''
    await host.updateComplete
    await host.updateComplete
    expect(document.activeElement).toBe(appearance)
  })

  test('and leaves focus elsewhere where it is', async () => {
    const host = (await stack()) as Paged
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    host.page = 'appearance'
    await host.updateComplete
    await host.updateComplete
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })
})
