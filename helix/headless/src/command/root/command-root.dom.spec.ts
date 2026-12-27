import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../option/index.js')
})

const markup = `<helix-headless-command hotkey="mod+k" label="Commands">
  <helix-headless-option value="new">New file</helix-headless-option>
  <helix-headless-option value="open">Open recent</helix-headless-option>
  <helix-headless-option value="theme">Switch color mode</helix-headless-option>
</helix-headless-command>`

type Palette = HTMLElement & { open: boolean; updateComplete: Promise<boolean> }

/**
 * One update, then a turn of the loop for anything the listbox scheduled.
 *
 * Not a `while` on `updateComplete`. This element renders a dialog which
 * renders a listbox, and the promise resolving `false` means only that another
 * update was queued somewhere in that chain, not that this one is unsettled.
 * Looping on it waits for a chain that has no reason to end, and the wait is
 * inside the `await`, so a bound around the loop never gets a turn: the run
 * stops rather than the test failing.
 */
const settle = async (host: Palette): Promise<void> => {
  await host.updateComplete
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const palette = async (source = markup): Promise<Palette> => {
  const host = (await mount(source)) as Palette
  await settle(host)
  return host
}

const listbox = (host: Palette): HTMLElement & { requestFilter: (next: string) => boolean } =>
  part(host, 'listbox') as HTMLElement & { requestFilter: (next: string) => boolean }

const press = (key: string, extra: KeyboardEventInit = {}): void => {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key,
      ...extra,
    }),
  )
}

describe('command', () => {
  test('is shut until something opens it', async () => {
    const host = await palette()
    expect(host.open).toBe(false)
  })

  test('the hotkey answers from the document, not from the element', async () => {
    /* Which is the whole point of a palette: it is summoned from wherever the
       reader is, including from inside another control's text field. An element
       that only heard keys while it had focus could never be opened. */
    const host = await palette()
    press('k', { metaKey: true })
    await settle(host)
    expect(host.open).toBe(true)
  })

  test('a hotkey the page has already canceled is left to the page', async () => {
    const host = await palette()
    const taken = (event: Event): void => event.preventDefault()
    document.body.addEventListener('keydown', taken)
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'k', metaKey: true }),
    )
    document.body.removeEventListener('keydown', taken)
    await settle(host)
    expect(host.open).toBe(false)
  })

  test('and closes it again, so one key is the whole gesture', async () => {
    const host = await palette()
    press('k', { metaKey: true })
    await settle(host)
    press('k', { metaKey: true })
    await settle(host)
    expect(host.open).toBe(false)
  })

  test('`mod` is Control where there is no Command', async () => {
    // Resolved here so a consumer writes one thing rather than detecting the
    // platform and writing two.
    const host = await palette()
    press('k', { ctrlKey: true })
    await settle(host)
    expect(host.open).toBe(true)
  })

  test('the key alone is not enough when a modifier was asked for', async () => {
    const host = await palette()
    press('k')
    await settle(host)
    expect(host.open).toBe(false)
  })

  test('nor a modifier that was not', async () => {
    const host = await palette()
    press('k', { metaKey: true, shiftKey: true })
    await settle(host)
    expect(host.open).toBe(false)
  })

  /* Core's chord: a symbol is typed with Shift, so Shift says nothing about
     it. Measured before this: `?` never opened, since it arrives shifted. */
  test('a symbol opens it however the layout types it', async () => {
    const host = await palette(markup.replace('hotkey="mod+k"', 'hotkey="?"'))
    press('?', { shiftKey: true })
    await settle(host)
    expect(host.open).toBe(true)
  })

  test('an empty hotkey leaves the keyboard alone entirely', async () => {
    // For a consumer who opens it from a button, or who owns their own
    // shortcut handling and does not want two things fighting over one key.
    const host = await palette(markup.replace('hotkey="mod+k"', 'hotkey=""'))
    press('k', { metaKey: true })
    await settle(host)
    expect(host.open).toBe(false)
  })

  test('it stops listening once it leaves the page', async () => {
    // The listener is on the document, which outlives the element.
    const host = await palette()
    host.remove()
    press('k', { metaKey: true })
    await settle(host)
    expect(host.open).toBe(false)
  })

  test('the list is filterable, which is where the search comes from', async () => {
    const host = await palette()
    expect((listbox(host) as unknown as HTMLElement & { filterable: boolean }).filterable).toBe(
      true,
    )
  })

  test('`loading` reaches the list, which says so while the commands load', async () => {
    /* A palette filled from a server had no way to say it was waiting: the
       listbox has the state and the words, and nothing passed them down. */
    const host = await palette(
      markup.replace('label="Commands"', 'label="Commands" loading loading-text="Fetching"'),
    )
    const list = listbox(host) as unknown as HTMLElement & { loading: boolean; loadingText: string }
    expect(list.loading).toBe(true)
    expect(list.loadingText).toBe('Fetching')
  })
})

/* Choosing, and anything that follows from it, needs a real engine.
 *
 * The commands are light DOM children of this element, assigned to a slot in
 * its shadow root which is itself assigned to a slot in the listbox's. happy-dom
 * does not flatten that second hop, so the list comes up holding no options at
 * all and nothing can be chosen from it. Combobox's spec is split for the same
 * reason, and so is the footer's, whose slot sits inside a slotted wrapper.
 *
 * See `hasLayout`. */
if (hasLayout()) {
  describe('command, once a list can be chosen from', () => {
    test('the footer is not drawn when nobody filled it', async () => {
      /* A wrapper holding a slot always has a child element, which is the slot,
         so asking CSS whether it is empty always answers no and an empty footer
         drew its rule and its padding over nothing. */
      const bare = await palette()
      expect((part(bare, 'footer') as HTMLElement).hidden).toBe(true)

      const withOne = await palette(
        markup.replace(
          '</helix-headless-command>',
          '<span slot="footer">Esc to close</span></helix-headless-command>',
        ),
      )
      expect((part(withOne, 'footer') as HTMLElement).hidden).toBe(false)
    })

    test('choosing says so under this element"s name, once', async () => {
      /* The listbox says `helix-before-change`, which is right for a control
         that holds a value and wrong for a palette: nothing changed, a command
         ran. */
      const host = await palette()
      /* Values and identities kept apart, and the identity compared with `toBe`.
         A deep equality against an object holding a DOM node walks the node, and
         an element in a rendered document is a graph with cycles: that does not
         fail the test, it stops the run. */
      const heard: string[] = []
      const targets: EventTarget[] = []
      host.addEventListener('helix-before-select', (event) => {
        heard.push((event as CustomEvent<{ value: string }>).detail.value)
        targets.push(event.target as EventTarget)
      })
      let changes = 0
      host.addEventListener('helix-before-change', () => {
        changes += 1
      })

      listbox(host).requestFilter('color')
      ;(
        host.querySelector('helix-headless-option[value="theme"]') as HTMLElement & {
          select: () => void
        }
      ).select()
      await settle(host)

      expect(heard).toEqual(['theme'])
      expect(targets.length).toBe(1)
      expect(targets[0]).toBe(host)
      expect(changes).toBe(0)
    })

    test('and shuts the palette, because a command has been run', async () => {
      const host = await palette()
      press('k', { metaKey: true })
      await settle(host)
      ;(
        host.querySelector('helix-headless-option[value="new"]') as HTMLElement & {
          select: () => void
        }
      ).select()
      await settle(host)
      expect(host.open).toBe(false)
    })

    test('the same command chosen twice runs twice, the list keeping no answer between', async () => {
      const host = await palette()
      const heard: string[] = []
      host.addEventListener('helix-before-select', (event) =>
        heard.push((event as CustomEvent<{ value: string }>).detail.value),
      )
      const choose = async (): Promise<void> => {
        press('k', { metaKey: true })
        await settle(host)
        ;(
          host.querySelector('helix-headless-option[value="open"]') as HTMLElement & {
            select: () => void
          }
        ).select()
        await settle(host)
      }
      await choose()
      await choose()
      expect(heard).toEqual(['open', 'open'])
      expect(host.open).toBe(false)
    })

    test('a refused choice leaves it open and runs nothing', async () => {
      const host = await palette()
      press('k', { metaKey: true })
      await settle(host)
      host.addEventListener('helix-before-select', (event) => event.preventDefault())
      ;(
        host.querySelector('helix-headless-option[value="new"]') as HTMLElement & {
          select: () => void
        }
      ).select()
      await settle(host)
      expect(host.open).toBe(true)
    })

    test('a space typed in the filter is typed, and runs nothing', async () => {
      /* Measured before this: "open f" ran the highlighted command on the space
         and shut the palette with the filter emptied. */
      const host = await palette()
      const heard: string[] = []
      host.addEventListener('helix-before-select', (event) =>
        heard.push((event as CustomEvent<{ value: string }>).detail.value),
      )
      press('k', { metaKey: true })
      await settle(host)
      listbox(host).requestFilter('open')
      await settle(host)
      const field = listbox(host).shadowRoot?.querySelector('[part="search-field"]') as HTMLElement
      const space = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: ' ',
      })
      field.dispatchEvent(space)
      await settle(host)
      expect(space.defaultPrevented).toBe(false)
      expect(heard).toEqual([])
      expect(host.open).toBe(true)
    })

    test('the filter goes when the palette does', async () => {
      /* A palette is opened far more often than any other control here, so a
         second visit starting from the first one's search would be the version of
         this fault a reader meets most. */
      const host = await palette()
      press('k', { metaKey: true })
      await settle(host)
      // The words, not the value: an option is matched on what it says.
      listbox(host).requestFilter('color')
      await settle(host)
      expect(
        [...host.querySelectorAll('helix-headless-option')].filter((one) => !one.hidden).length,
      ).toBe(1)

      press('k', { metaKey: true })
      await settle(host)
      expect(
        [...host.querySelectorAll('helix-headless-option')].filter((one) => !one.hidden).length,
      ).toBe(3)
    })
  })
}

describe('the palette says how many commands are left', () => {
  test('in its own words as typing narrows the list', async () => {
    const host = await palette()
    listbox(host).requestFilter('e')
    await settle(host)
    const live = () =>
      listbox(host).shadowRoot?.querySelector('[part="live"]')?.textContent?.trim() ?? ''
    expect(live()).toBe('3 commands')
    listbox(host).requestFilter('new')
    await settle(host)
    expect(live()).toBe('1 command')
  })

  test('and its empty line takes slotted content', async () => {
    const host = await palette(
      markup.replace(
        '</helix-headless-command>',
        '<p slot="empty">No commands. <kbd>Esc</kbd> to close</p></helix-headless-command>',
      ),
    )
    listbox(host).requestFilter('zzz')
    await settle(host)
    const empty = listbox(host).shadowRoot?.querySelector('[part="empty"] slot') as HTMLSlotElement
    const flattened = empty.assignedNodes({ flatten: true })
    expect(flattened.map((node) => node.textContent).join('')).toContain('to close')
  })
})

describe('a command that is a link', () => {
  const linked = `<helix-headless-command label="Commands">
    <helix-headless-option value="docs" href="/docs">Read the docs</helix-headless-option>
  </helix-headless-command>`
  const followed: string[] = []
  /* Caught on the way down and kept from navigating, for one test at a time:
     left on the document, it would cancel every link click in the files after
     this one. */
  const follow = (event: Event): void => {
    if (event.target instanceof HTMLAnchorElement) {
      followed.push(event.target.getAttribute('href') ?? '')
      event.preventDefault()
    }
  }
  const catchLinks = (): void => {
    followed.length = 0
    document.addEventListener('click', follow, { capture: true })
  }
  afterEach(() => document.removeEventListener('click', follow, { capture: true }))

  test('closes the palette, says its href, and the link is followed', async () => {
    catchLinks()
    const host = await palette(linked)
    host.open = true
    await settle(host)
    const said: unknown[] = []
    host.addEventListener('helix-before-select', (event) =>
      said.push((event as CustomEvent).detail),
    )
    ;(host.firstElementChild as HTMLElement & { select(): void }).select()
    await settle(host)
    expect(said).toEqual([{ href: '/docs', value: 'docs' }])
    expect(host.open).toBe(false)
    expect(followed).toEqual(['/docs'])
  })

  test('canceled, keeps the palette open and follows nothing', async () => {
    catchLinks()
    const host = await palette(linked)
    host.open = true
    await settle(host)
    host.addEventListener('helix-before-select', (event) => event.preventDefault())
    ;(host.firstElementChild as HTMLElement & { select(): void }).select()
    await settle(host)
    expect(host.open).toBe(true)
    expect(followed).toEqual([])
  })
})

describe('a palette filtered on a server', () => {
  test('hands `error-text` and `no-results-text` to its list', async () => {
    const host = await palette(
      markup.replace(
        '<helix-headless-command ',
        '<helix-headless-command error-text="Offline" no-results-text="No such command" ',
      ),
    )
    const inner = listbox(host) as unknown as { errorText: string; noResultsText?: string }
    expect(inner.errorText).toBe('Offline')
    expect(inner.noResultsText).toBe('No such command')
  })

  test('hands `filter-delay` to its list', async () => {
    const host = await palette(
      markup.replace('<helix-headless-command ', '<helix-headless-command filter-delay="250" '),
    )
    expect((listbox(host) as unknown as { filterDelay: number }).filterDelay).toBe(250)
  })
})

describe('the palette’s own states and slots', () => {
  /* The palette said `open` and nothing else, so a page could not style the
     whole palette while it loaded or when typing hid every command. */
  test('says loading, error, empty and no results on the host', async () => {
    const host = await palette(
      markup.replace(
        '<helix-headless-command ',
        '<helix-headless-command loading error-text="Offline" ',
      ),
    )
    expect(hasState(host, 'loading')).toBe(true)
    expect(hasState(host, 'error')).toBe(true)
    expect(hasState(host, 'empty')).toBe(false)
    host.removeAttribute('loading')
    host.removeAttribute('error-text')
    await settle(host)
    expect(hasState(host, 'loading')).toBe(false)
    expect(hasState(host, 'error')).toBe(false)
    const field = listbox(host).shadowRoot?.querySelector(
      '[part="search-field"]',
    ) as HTMLInputElement
    field.value = 'zzz'
    field.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    await settle(host)
    expect(hasState(host, 'no-results')).toBe(true)
    expect(hasState(host, 'empty')).toBe(true)
  })

  /* Neither had a way in: the dialog's header and the list's filter icon were
     out of reach behind the palette's shadow root. */
  test('hands a header to the dialog and a filter icon to the list, only where you give one', async () => {
    const bare = await palette()
    expect(bare.shadowRoot?.querySelector('slot[name="header"]')?.getAttribute('slot')).toBeNull()
    expect(listbox(bare).querySelector('slot[name="filter-icon"]')?.getAttribute('slot')).toBeNull()
    const host = await palette(
      markup.replace(
        '</helix-headless-command>',
        '<h2 slot="header">Go to</h2><svg slot="filter-icon"></svg></helix-headless-command>',
      ),
    )
    expect(host.shadowRoot?.querySelector('slot[name="header"]')?.getAttribute('slot')).toBe(
      'header',
    )
    expect(listbox(host).querySelector('slot[name="filter-icon"]')?.getAttribute('slot')).toBe(
      'filter-icon',
    )
  })
})

describe('a palette of commands given as data', () => {
  /* Only children could be commands, where Listbox takes `items` and draws a
     window of a long list. */
  test('hands its items to the list, and says the one chosen', async () => {
    const host = (await palette(
      '<helix-headless-command label="Commands"></helix-headless-command>',
    )) as Palette & { items: string[] }
    host.items = ['Alpha', 'Beta']
    host.open = true
    await settle(host)
    expect((listbox(host) as unknown as { items: string[] }).items).toEqual(['Alpha', 'Beta'])
    const said: string[] = []
    host.addEventListener('helix-before-select', (event) =>
      said.push((event as CustomEvent<{ value: string }>).detail.value),
    )
    const field = listbox(host).shadowRoot?.querySelector('[part="search-field"]') as HTMLElement
    for (const key of ['ArrowDown', 'Enter']) {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
      await settle(host)
    }
    expect(said).toEqual(['Alpha'])
    expect(host.open).toBe(false)
  })
})

/* The palette matched a command only where its words held the filter, and
   React Aria's Autocomplete takes a `filter` function for anything else. */
describe('a palette given a filter match', () => {
  test('keeps the commands the function keeps', async () => {
    const host = (await palette()) as Palette & {
      filterMatch: (text: string, filter: string) => boolean
    }
    const initials = (text: string): string =>
      text
        .split(' ')
        .map((word) => word[0]?.toLowerCase())
        .join('')
    host.filterMatch = (text, filter) => initials(text).startsWith(filter.toLowerCase())
    host.open = true
    await settle(host)
    listbox(host).requestFilter('sc')
    await settle(host)
    const shown = [...host.querySelectorAll('helix-headless-option')]
      .filter((option) => !(option as HTMLElement).hidden)
      .map((option) => option.getAttribute('value'))
    expect(shown).toEqual(['theme'])
  })

  /* React hydrating a page drops a function prop, and core assigns it from the
     props React holds. Assigned after the first render, it scheduled a second
     update, which Lit's development build reported as `change-in-update` in
     a desktop app's palette. `updateComplete` resolves `false` while another
     update is pending. */
  test('takes the function React holds in its first render, with no update after it', async () => {
    const filterMatch = (text: string, filter: string): boolean => text.startsWith(filter)
    const host = document.createElement('helix-headless-command') as Palette & {
      filterMatch?: unknown
    }
    host.innerHTML = '<helix-headless-option value="new">New file</helix-headless-option>'
    Object.assign(host, { __reactProps$k9x2: { filterMatch } })
    document.body.append(host)
    expect(await host.updateComplete).toBe(true)
    expect(host.filterMatch).toBe(filterMatch)
    host.remove()
  })
})

describe('a palette drawn in the page', () => {
  /* The palette could only open in a dialog, where React Aria's Autocomplete
     is a search over a list drawn where it stands. */
  test('with `inline`, draws its list with no dialog, and stays as it is after a choice', async () => {
    /* As data, because happy-dom does not flatten the second slot a child
       command passes through; see `hasLayout` above. */
    const host = (await palette(
      '<helix-headless-command inline label="Commands"></helix-headless-command>',
    )) as Palette & { items: string[] }
    host.items = ['New file', 'Open recent']
    await settle(host)
    expect(host.shadowRoot?.querySelector('[part="listbox"]')).not.toBeNull()
    expect(host.shadowRoot?.querySelector('helix-headless-dialog')).toBeNull()
    const said: string[] = []
    host.addEventListener('helix-before-select', (event) =>
      said.push((event as CustomEvent<{ value: string }>).detail.value),
    )
    const field = listbox(host).shadowRoot?.querySelector('[part="search-field"]') as HTMLElement
    for (const key of ['ArrowDown', 'Enter']) {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
      await settle(host)
    }
    expect(said).toEqual(['New file'])
    expect(host.open).toBe(false)
    expect(host.shadowRoot?.querySelector('[part="listbox"]')).not.toBeNull()
  })

  test('its hotkey puts focus in the filter field, and opens nothing', async () => {
    const host = await palette(
      markup.replace('<helix-headless-command ', '<helix-headless-command inline '),
    )
    document.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, key: 'k' }),
    )
    await settle(host)
    expect(host.open).toBe(false)
    expect(listbox(host).shadowRoot?.activeElement?.getAttribute('part')).toBe('search-field')
  })
})

describe('a palette with pages', () => {
  const paged = `<helix-headless-command label="Commands">
    <helix-headless-option value="theme" opens="theme">Change theme</helix-headless-option>
    <helix-headless-option value="new">New file</helix-headless-option>
    <helix-headless-option value="dark" slot="page:theme">Dark</helix-headless-option>
  </helix-headless-command>`

  /* A palette was one flat list, where a command such as "Change theme"
     usually opens a page of its own. */
  test('shows the commands slotted for the page, named by the command that opens it', async () => {
    const host = (await palette(paged)) as Palette & { page: string }
    const slotNames = () =>
      [...(listbox(host).querySelectorAll(':scope > slot') ?? [])].map((one) =>
        one.getAttribute('name'),
      )
    expect(slotNames()).toContain(null)
    expect(listbox(host).getAttribute('aria-label')).toBe('Commands')
    host.page = 'theme'
    await settle(host)
    expect(slotNames()).toContain('page:theme')
    expect(slotNames()).not.toContain(null)
    expect(listbox(host).getAttribute('aria-label')).toBe('Change theme')
  })

  test('Backspace in an empty filter goes back, and closing goes back to the first page', async () => {
    const host = (await palette(paged)) as Palette & { page: string }
    host.open = true
    host.page = 'theme'
    await settle(host)
    const field = listbox(host).shadowRoot?.querySelector(
      '[part="search-field"]',
    ) as HTMLInputElement
    const back = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: 'Backspace',
    })
    field.dispatchEvent(back)
    await settle(host)
    expect(back.defaultPrevented).toBe(true)
    expect(host.page).toBe('')
    /* Renaming the list says nothing, so the page is said by its name. */
    await new Promise((done) => requestAnimationFrame(done))
    expect(host.shadowRoot?.querySelector('[part="live"]')?.textContent).toBe('Commands')
    host.page = 'theme'
    await settle(host)
    host.open = false
    await settle(host)
    expect(host.page).toBe('')
  })
})

/* The first opening highlighted nothing and the second opened on the
   highlight the first one left, or on the first command where a filter was
   emptied on closing, so Down went to the second command and Enter ran one
   the reader never chose. */
describe('each opening of the palette', () => {
  const highlighted = (host: Palette): string | null =>
    [...host.querySelectorAll('helix-headless-option')].find(
      (option) => (option as HTMLElement & { active: boolean }).active,
    )?.textContent ?? null
  const field = (host: Palette): HTMLElement =>
    listbox(host).shadowRoot?.querySelector('[part="search-field"]') as HTMLElement
  const down = (host: Palette): void => {
    field(host).dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'ArrowDown',
      }),
    )
  }

  test('puts focus in the field, past a control in the header', async () => {
    const host = await palette(
      markup.replace(
        '</helix-headless-command>',
        '<button slot="header">Close</button></helix-headless-command>',
      ),
    )
    press('k', { metaKey: true })
    await settle(host)
    await settle(host)
    expect(listbox(host).shadowRoot?.activeElement).toBe(field(host))
  })

  test('starts with no command highlighted, and Down goes to the first', async () => {
    const host = await palette()
    const seen: (string | null)[] = []
    for (const filter of ['', 'o']) {
      press('k', { metaKey: true })
      await settle(host)
      seen.push(highlighted(host))
      if (filter) {
        listbox(host).requestFilter(filter)
        await settle(host)
        seen.push(highlighted(host))
      }
      down(host)
      await settle(host)
      seen.push(highlighted(host))
      press('k', { metaKey: true })
      await settle(host)
    }
    press('k', { metaKey: true })
    await settle(host)
    seen.push(highlighted(host))
    down(host)
    await settle(host)
    seen.push(highlighted(host))
    /* Typing highlights the first match, as in React Aria and cmdk. */
    expect(seen).toEqual([
      null,
      'New file',
      null,
      'Open recent',
      'Switch color mode',
      null,
      'New file',
    ])
  })

  /* After Escape cleared a query, the command the query had highlighted stayed
     highlighted, so the full list showed two ways: with no highlight on
     opening, and with one after the first Escape. */
  test('an emptied filter puts the list back as it opened, with nothing highlighted', async () => {
    const host = await palette()
    press('k', { metaKey: true })
    await settle(host)
    listbox(host).requestFilter('o')
    await settle(host)
    const typed = highlighted(host)
    const clearing = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: 'Escape',
    })
    field(host).dispatchEvent(clearing)
    await settle(host)
    await settle(host)
    expect([typed, highlighted(host), host.open]).toEqual(['Open recent', null, true])
    down(host)
    await settle(host)
    expect(highlighted(host)).toBe('New file')
  })
})

/* An app that sorts its results puts the best one first a tick after the
   keystroke, as React does when it renders the sorted list. The highlight
   stayed on the option that had been first, so Enter ran the second result.
   It follows the first option until the reader moves it. */
describe('a palette whose results are sorted after the keystroke', () => {
  const sorted = `<helix-headless-command label="Commands">
    <helix-headless-option-group label="Settings">
      <helix-headless-option value="privacy">Privacy: Send anonymous usage counts</helix-headless-option>
      <helix-headless-option value="usage">Settings: Usage</helix-headless-option>
      <helix-headless-option value="limit">Limits: Usage limit</helix-headless-option>
    </helix-headless-option-group>
  </helix-headless-command>`
  const highlighted = (host: Palette): string | undefined =>
    [...host.querySelectorAll('helix-headless-option')].find(
      (option) => (option as HTMLElement & { active: boolean }).active,
    )?.textContent ?? undefined
  const toFront = (host: Palette, value: string): void => {
    const option = host.querySelector(`helix-headless-option[value="${value}"]`) as HTMLElement
    option.parentElement?.prepend(option)
  }
  const down = (host: Palette): void => {
    listbox(host)
      .shadowRoot?.querySelector('[part="search-field"]')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key: 'ArrowDown',
        }),
      )
  }

  test('moves the highlight to the new first result', async () => {
    const host = await palette(sorted)
    host.open = true
    await settle(host)
    listbox(host).requestFilter('usage')
    await settle(host)
    expect(highlighted(host)).toBe('Privacy: Send anonymous usage counts')
    toFront(host, 'usage')
    await settle(host)
    await settle(host)
    expect(highlighted(host)).toBe('Settings: Usage')
  })

  test('keeps where an arrow put it until the next keystroke', async () => {
    const host = await palette(sorted)
    host.open = true
    await settle(host)
    listbox(host).requestFilter('usage')
    await settle(host)
    down(host)
    await settle(host)
    expect(highlighted(host)).toBe('Settings: Usage')
    toFront(host, 'limit')
    await settle(host)
    await settle(host)
    expect(highlighted(host)).toBe('Settings: Usage')
    listbox(host).requestFilter('usag')
    await settle(host)
    expect(highlighted(host)).toBe('Limits: Usage limit')
  })
})

/* Home and End moved the caret in the filter, as APG's combobox has them,
   and React Aria's Autocomplete moves the highlight with them instead. */
describe('a palette whose Home and End go to the list', () => {
  const key = (field: HTMLElement, name: string, extra: KeyboardEventInit = {}): boolean => {
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: name,
      ...extra,
    })
    field.dispatchEvent(event)
    return event.defaultPrevented
  }
  const highlighted = (host: Palette): string | undefined =>
    [...host.querySelectorAll('helix-headless-option')].find(
      (option) => (option as HTMLElement & { active: boolean }).active,
    )?.textContent ?? undefined

  test('moves the highlight to the first and the last command, and Shift keeps the text', async () => {
    const host = await palette(
      markup.replace('label="Commands"', 'label="Commands" home-end="list"'),
    )
    host.open = true
    await settle(host)
    const field = listbox(host).shadowRoot?.querySelector('[part="search-field"]') as HTMLElement
    expect(key(field, 'End')).toBe(true)
    await settle(host)
    expect(highlighted(host)).toBe('Switch color mode')
    expect(key(field, 'Home')).toBe(true)
    await settle(host)
    expect(highlighted(host)).toBe('New file')
    expect(key(field, 'End', { shiftKey: true })).toBe(false)
  })

  test('and leaves them to the caret unless asked', async () => {
    const host = await palette()
    host.open = true
    await settle(host)
    const field = listbox(host).shadowRoot?.querySelector('[part="search-field"]') as HTMLElement
    expect(key(field, 'End')).toBe(false)
  })
})

/* React Aria's Autocomplete wraps a grid as well as a list, and the palette
   held only a stack of commands. */
describe('a palette laid out in a grid', () => {
  test('hands the layout to its list, which the arrow keys then follow', async () => {
    const host = await palette(markup.replace('label="Commands"', 'label="Commands" layout="grid"'))
    expect((listbox(host) as HTMLElement & { layout?: string }).layout).toBe('grid')
    const plain = await palette()
    expect(listbox(plain).hasAttribute('layout')).toBe(false)
  })

  test('`dismissible` reaches the dialog the palette opens in', async () => {
    const host = await palette(markup.replace('label="Commands"', 'label="Commands" dismissible'))
    const dialog = host.shadowRoot?.querySelector('helix-headless-dialog')
    expect(dialog?.hasAttribute('dismissible')).toBe(true)
    const plain = await palette()
    expect(
      plain.shadowRoot?.querySelector('helix-headless-dialog')?.hasAttribute('dismissible'),
    ).toBe(false)
  })
})
