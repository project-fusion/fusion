import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  hasLayout,
  hasState,
  mount,
  part,
  registerDom,
  settle,
  type Updatable,
} from '@fusion.dev/helix-testing/dom'

/* Browser only: happy-dom lays nothing out. */
const inBrowser = hasLayout() ? test : (): void => {}

/**
 * The height the headless tier does not choose, and the list cannot work
 * without.
 *
 * **A block size and nothing else, which is the whole of what a headless
 * consumer owes this component.** The `overflow` used to be here too and is not
 * any more: the viewport carries `data-scroller` and `core` ships
 * `[data-scroller] { overflow: auto }` into every shadow root, so the mechanism
 * arrives with the element. The geometry block below asserts that directly
 * rather than trusting this fixture's absence to mean anything.
 *
 * Without a bounded box the family cannot run in a browser at all: measuring
 * moves what is being measured, the two settle into a 378/379 oscillation, and
 * the loop runs on microtasks so no timer can interrupt it.
 *
 * `::part()` because it is the published door into a shadow root, and a
 * document rule beats a shadow one, so nothing here is fighting the component.
 *
 * Each row is the `estimate` tall, so a browser lays the rows out where the
 * arithmetic below expects them, as happy-dom's estimate does.
 */
const VIEWPORT = `helix-headless-virtual-list::part(viewport) {
  block-size: 12rem;
}
helix-headless-virtual-list > [data-index],
helix-headless-virtual-list > [data-section] > * {
  block-size: 2rem;
}
helix-headless-virtual-list:state(horizontal) > [data-index] {
  inline-size: 2rem;
}`

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  const sheet = document.createElement('style')
  sheet.textContent = VIEWPORT
  document.head.append(sheet)
})

/** A list of `count` rows, with the data as JSON the way a consumer writes it. */
const list = async (count: number, extra = ''): Promise<Updatable> => {
  const rows = Array.from({ length: count }, (_, at) => ({ name: `Row ${at + 1}` }))
  document.body.innerHTML = `<helix-headless-virtual-list for="rows" estimate="32" label="Rows" ${extra}>
      <template><div class="row"><span data-field="name"></span></div></template>
    </helix-headless-virtual-list>
    <script id="rows" type="application/json">${JSON.stringify(rows)}</script>`
  const host = document.body.firstElementChild as Updatable
  await settle(host)
  return host
}

/** The cloned rows, which are light DOM and are not the template. */
const drawn = (host: Updatable): Element[] =>
  [...host.querySelectorAll('[data-index]')].sort(
    (a, b) => Number((a as HTMLElement).dataset.index) - Number((b as HTMLElement).dataset.index),
  )

describe('virtual list', () => {
  test('reads its rows from JSON, which is what survives hydration', async () => {
    /* The whole reason for the shape. A property cannot cross React's hydration
       and light-DOM children are the cost being avoided; text in the document
       is neither, and is one node whatever the count. */
    const host = await list(500)
    expect(drawn(host).length).toBeGreaterThan(0)
    expect(drawn(host)[0]?.textContent?.trim()).toBe('Row 1')
  })

  /* Resolved through `getRootNode()`, not `ownerDocument`. Read against the
     document, a list inside another component's shadow root looked in the page,
     found nothing, and drew the empty state this tolerates on purpose when data
     has not arrived, so the wrong tree and the ordinary miss looked the same. */
  test('finds its source in the tree it sits in, not the page', async () => {
    const holder = document.createElement('div')
    document.body.append(holder)
    const root = holder.attachShadow({ mode: 'open' })
    root.innerHTML = `<helix-headless-virtual-list for="rows" estimate="32" label="Rows">
        <template><div>Row</div></template>
      </helix-headless-virtual-list>
      <script id="rows" type="application/json">${JSON.stringify([{ name: 'Inside' }])}</script>`
    const host = root.querySelector('helix-headless-virtual-list') as HTMLElement & Updatable
    await settle(host)
    expect(drawn(host).length).toBe(1)
    holder.remove()
  })

  test('draws a window rather than the set, which is the entire claim', async () => {
    const host = await list(2000)
    expect(drawn(host).length).toBeLessThan(100)
  })

  test('a row says where it is in the set, not where it is in the window', async () => {
    /* `aria-setsize` and `aria-posinset` are what make this honest to a screen
       reader: "one of two thousand" rather than "one of twenty". */
    const host = await list(2000)
    const first = drawn(host)[0]
    expect(first?.getAttribute('aria-setsize')).toBe('2000')
    expect(first?.getAttribute('aria-posinset')).toBe('1')
    expect(first?.getAttribute('role')).toBe('listitem')
  })

  test('rows are light DOM, so a document rule can reach them', async () => {
    // Cloned into the shadow root they would be markup the consumer wrote and
    // could not style, which is the one thing a row template must not be.
    const host = await list(50)
    expect(drawn(host)[0]?.getRootNode()).toBe(document)
  })

  test('a source that is missing or malformed draws nothing rather than throwing', async () => {
    document.body.innerHTML = `<helix-headless-virtual-list for="absent" label="Rows">
        <template><div data-field="name"></div></template>
      </helix-headless-virtual-list>`
    const host = document.body.firstElementChild as Updatable
    await settle(host)
    expect(drawn(host)).toHaveLength(0)

    document.body.innerHTML = `<helix-headless-virtual-list for="bad" label="Rows">
        <template><div data-field="name"></div></template>
      </helix-headless-virtual-list>
      <script id="bad" type="application/json">{ not json</script>`
    const broken = document.body.firstElementChild as Updatable
    await settle(broken)
    expect(drawn(broken)).toHaveLength(0)
  })

  test('the list is named on the viewport, which is what a reader is in', async () => {
    const host = await list(10)
    expect(part(host, 'viewport')?.getAttribute('role')).toBe('list')
    expect(part(host, 'viewport')?.getAttribute('aria-label')).toBe('Rows')
  })

  /* A heading beside the list named a generic wrapper, and the list kept the
     name in `label`. */
  test('takes a name written on the host', async () => {
    const host = await list(10, 'aria-label="Recent files"')
    expect(part(host, 'viewport')?.getAttribute('aria-label')).toBe('Recent files')
  })

  /* Every window move cleared the rows and cloned them again, so a link a
     reader had focused was replaced while its row was still on screen. */
  test('keeps the element of a row that stays in the window', async () => {
    const host = await list(500)
    const row = host.querySelector('[data-index="6"]')
    const viewport = part(host, 'viewport') as HTMLElement
    viewport.scrollTop = 192
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    expect(host.querySelector('[data-index="0"]')).toBeNull()
    expect(host.querySelector('[data-index="6"]')).toBe(row)
    expect(row?.isConnected).toBe(true)
    expect(drawn(host).map((one) => one.getAttribute('data-index'))).toEqual(
      drawn(host).map((_, at) => String(Number(drawn(host)[0]?.getAttribute('data-index')) + at)),
    )
  })

  /* A slotted row added or taken out while the box moves ends the touch on
     iOS, so a row that leaves gives its element to a row that arrives. */
  test("gives a leaving row's element to a row that arrives", async () => {
    const host = await list(500)
    const viewport = part(host, 'viewport') as HTMLElement
    viewport.scrollTop = 192
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    const before = new Set(host.querySelectorAll('[data-index]'))
    const old = new Set([...before].map((row) => (row as HTMLElement).dataset.index))
    viewport.scrollTop = 384
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    const arrived = [...host.querySelectorAll('[data-index]')].filter(
      (row) => !old.has((row as HTMLElement).dataset.index),
    )
    expect(arrived.length).toBeGreaterThan(0)
    expect(arrived.every((row) => before.has(row))).toBe(true)
  })

  test('keeps the row holding focus drawn when it scrolls out of the window', async () => {
    const rows = Array.from({ length: 500 }, (_, at) => ({ name: `Row ${at + 1}` }))
    document.body.innerHTML = `<helix-headless-virtual-list for="rows" estimate="32" label="Rows">
        <template><div><a href="#" data-field="name"></a></div></template>
      </helix-headless-virtual-list>
      <script id="rows" type="application/json">${JSON.stringify(rows)}</script>`
    const host = document.body.firstElementChild as Updatable
    await settle(host)
    const link = host.querySelector('[data-index="1"] a') as HTMLElement
    link.focus()
    const viewport = part(host, 'viewport') as HTMLElement
    viewport.scrollTop = 3_200
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    expect(host.querySelector('[data-index="100"]')).not.toBeNull()
    expect(link.isConnected).toBe(true)
    expect(document.activeElement).toBe(link)
  })

  /* Chromium passes focus through `<body>` between `focusout` and `focusin`,
     and runs microtasks there when a key moves it. The kept row was let go in
     that gap, so Tab from a row scrolled out of the window to its own link
     removed the row and the link with it. */
  test('keeps a row scrolled out of the window while focus moves into it', async () => {
    const rows = Array.from({ length: 500 }, (_, at) => ({ name: `Row ${at + 1}` }))
    document.body.innerHTML = `<helix-headless-virtual-list for="rows" estimate="32" label="Rows">
        <template><div><a href="#" data-field="name"></a></div></template>
      </helix-headless-virtual-list>
      <script id="rows" type="application/json">${JSON.stringify(rows)}</script>`
    const host = document.body.firstElementChild as Updatable
    await settle(host)
    const row = host.querySelector('[data-index="1"]') as HTMLElement
    row.focus()
    const viewport = part(host, 'viewport') as HTMLElement
    viewport.scrollTop = 3_200
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    expect(row.isConnected).toBe(true)

    row.blur()
    await settle(host)
    const link = row.querySelector('a') as HTMLElement
    link.focus()
    await settle(host)
    expect(row.isConnected).toBe(true)
    expect(document.activeElement).toBe(link)
  })

  /* An empty list drew nothing at all, so a reader could not tell no items
     from a broken list, and there was no place for a link to add the first. */
  /* A stylesheet could tell neither an empty list nor a loading one from the
     outside, so the box around it could not change for either. */
  test('takes the empty state once it has read no items, and the loading state while loading', async () => {
    const empty = await list(0)
    expect(hasState(empty, 'empty')).toBe(true)
    expect(hasState(empty, 'loading')).toBe(false)
    const busy = await list(3, 'loading')
    expect(hasState(busy, 'empty')).toBe(false)
    expect(hasState(busy, 'loading')).toBe(true)
    ;(busy as Updatable & { loading: boolean }).loading = false
    await settle(busy)
    expect(hasState(busy, 'loading')).toBe(false)
  })

  test('is reported once when it has no name, and not when it has one', async () => {
    const warnings: string[] = []
    const original = console.warn
    console.warn = (message: string) => warnings.push(message)
    try {
      document.body.innerHTML = `<helix-headless-virtual-list for="rows"><template><div></div></template></helix-headless-virtual-list>
        <script id="rows" type="application/json">["a"]</script>`
      await settle(document.body.firstElementChild as Updatable)
      await new Promise((done) => setTimeout(done, 5))
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('<helix-headless-virtual-list> has no accessible name')
      warnings.length = 0
      await list(2)
      await list(2, 'aria-label="Recent files"')
      await new Promise((done) => setTimeout(done, 5))
      expect(warnings).toEqual([])
    } finally {
      console.warn = original
    }
  })

  test('shows the empty row where it was given words or content, and only then', async () => {
    const quiet = await list(0)
    expect(part(quiet, 'empty')).toBeNull()

    const said = await list(0, 'empty-text="No rows yet"')
    const row = part(said, 'empty') as HTMLElement
    expect(row.getAttribute('role')).toBe('listitem')
    expect(row.textContent?.trim()).toBe('No rows yet')

    const busy = await list(0, 'empty-text="No rows yet" loading')
    expect(part(busy, 'empty')).toBeNull()

    const full = await list(3, 'empty-text="No rows yet"')
    expect(part(full, 'empty')).toBeNull()
  })

  test('takes your own content for the empty row, and draws no row of it', async () => {
    document.body.innerHTML = `<helix-headless-virtual-list for="rows" label="Rows">
        <template><div data-field="name"></div></template>
        <p slot="empty">Nothing here. <a href="#add">Add a row</a></p>
      </helix-headless-virtual-list>
      <script id="rows" type="application/json">[]</script>`
    const host = document.body.firstElementChild as Updatable
    await settle(host)
    const slot = (part(host, 'empty') as HTMLElement).querySelector('slot') as HTMLSlotElement
    expect(slot.assignedElements()).toEqual([host.querySelector('[slot="empty"]') as Element])
    expect(host.querySelectorAll(':scope > [data-index]')).toHaveLength(0)
  })

  /* The source was read once per `for`, so new JSON written into the script,
     which is how a framework updates a text child, left the old rows drawn. */
  test('draws the rows again when the source is edited', async () => {
    const host = await list(500)
    const source = document.getElementById('rows') as HTMLScriptElement
    source.textContent = JSON.stringify([{ name: 'Only' }])
    await new Promise((resolve) => setTimeout(resolve, 0))
    await settle(host)
    expect(drawn(host)).toHaveLength(1)
    expect(drawn(host)[0]?.textContent?.trim()).toBe('Only')
    expect(drawn(host)[0]?.getAttribute('aria-setsize')).toBe('1')
  })
})

if (hasLayout()) {
  describe('virtual list geometry', () => {
    test('the spacers carry the room the absent rows would have taken', async () => {
      /* Without them a box that scrolls for twenty rows while claiming two
         thousand gives a thumb the size of the track, and dragging it means
         nothing. The two spacers plus the drawn rows are the real length. */
      const host = await mount(`<helix-headless-virtual-list for="tall" estimate="32" label="Rows">
          <template><div style="block-size: 32px"></div></template>
        </helix-headless-virtual-list>
        <script id="tall" type="application/json">${JSON.stringify(
          Array.from({ length: 1000 }, (_, at) => ({ name: String(at) })),
        )}</script>`)
      await settle(host as Updatable)
      const viewport = part(host, 'viewport') as HTMLElement
      expect(viewport.scrollHeight).toBeGreaterThan(1000 * 32 * 0.9)
    })

    test('the scrollport comes with the element, and not from a consumer rule', async () => {
      /* What #175 settled. `overflow` is what makes `scrollTop` exist at all,
         and this component reads `scrollTop` to decide which rows to draw, so
         it is the mechanism rather than a decision and `core` ships it into
         every shadow root against `data-scroller`. The fixture above gives a
         height and no `overflow`, so if that rule stopped arriving this is the
         test that says so.

         Asserted by assigning: a box that is not a scrollport takes a
         `scrollTop` and reports zero back, which `scrollHeight` alone would
         never distinguish, since it counts overflowing content either way. */
      const host = await mount(`<helix-headless-virtual-list for="deep" estimate="32" label="Rows">
          <template><div style="block-size: 32px"></div></template>
        </helix-headless-virtual-list>
        <script id="deep" type="application/json">${JSON.stringify(
          Array.from({ length: 1000 }, (_, at) => ({ name: String(at) })),
        )}</script>`)
      await settle(host as Updatable)
      const viewport = part(host, 'viewport') as HTMLElement
      expect(getComputedStyle(viewport).overflowY).not.toBe('visible')
      viewport.scrollTop = 400
      expect(viewport.scrollTop).toBeGreaterThan(0)
    })
  })
}

describe('placing rows by what they came to', () => {
  /* A row was measured once, so one that grew after it was drawn kept its old
     height, and the window went on drawing the rows its old height left room
     for. */
  inBrowser('measures a row again when it changes size after it is drawn', async () => {
    const host = await fed(named(200))
    host.measured = true
    await settle(host)
    const before = drawn(host).length
    const second = host.querySelector('[data-index="1"]') as HTMLElement
    second.style.blockSize = '20rem'
    await new Promise((resolve) => setTimeout(resolve, 100))
    await settle(host)
    expect(drawn(host).length).toBeLessThan(before)
    second.style.blockSize = ''
  })

  inBrowser('and still does after the list is moved in the page', async () => {
    const host = await fed(named(200))
    host.measured = true
    await settle(host)
    const before = drawn(host).length
    document.body.append(document.createElement('div'))
    document.body.lastElementChild?.append(host)
    await settle(host)
    const second = host.querySelector('[data-index="1"]') as HTMLElement
    second.style.blockSize = '20rem'
    await new Promise((resolve) => setTimeout(resolve, 100))
    await settle(host)
    expect(drawn(host).length).toBeLessThan(before)
    second.style.blockSize = ''
  })

  /* Measured rows shorter than their estimates shrink the content at the end
     of the set, and the box pulls its offset up to match. The list read that
     as the reader scrolling and moved its window up a second time, so End left
     the last item drawn below the box. */
  inBrowser('End in a measured list of mixed heights shows the last item', async () => {
    document.body.innerHTML =
      '<helix-headless-virtual-list label="Rows" measured><template><div class="mixed"><span data-field="name"></span></div></template></helix-headless-virtual-list>'
    const host = document.body.firstElementChild as HTMLElement &
      Updatable &
      Record<string, unknown>
    const style = document.createElement('style')
    style.textContent =
      'helix-headless-virtual-list > .mixed[data-index] { block-size: auto; inline-size: 20rem; }'
    document.head.append(style)
    try {
      host.items = Array.from({ length: 2000 }, (_, at) => ({
        name: `${'word '.repeat(1 + ((at * 7) % 40))}${at}`,
      }))
      await settle(host)
      ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
      ;(document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'End' }),
      )
      await new Promise((resolve) => setTimeout(resolve, 400))
      await settle(host)
      const row = document.activeElement as HTMLElement
      const box = (part(host, 'viewport') as HTMLElement).getBoundingClientRect()
      const at = row.getBoundingClientRect()
      expect(row.dataset.index).toBe('1999')
      expect(at.top).toBeGreaterThanOrEqual(box.top - 1)
      expect(at.bottom).toBeLessThanOrEqual(box.bottom + 1)
    } finally {
      style.remove()
    }
  })

  test('stamps each row with the item it drew, not its place in the window', async () => {
    /* The controller reads this rather than counting from `window.first`,
       because `hostUpdated` runs before `updated`: what is in the tree when it
       asks is what the previous pass appended. Counting would record the right
       heights against the wrong items every time the window moved. */
    const host = (await mount(
      `<helix-headless-virtual-list for="rows" measured>
         <template><div><span data-field="name"></span></div></template>
       </helix-headless-virtual-list>
       <script id="rows" type="application/json">
         [{"name":"a"},{"name":"b"},{"name":"c"}]
       </script>`,
    )) as HTMLElement

    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    const stamped = [...host.querySelectorAll('[data-index]')]
    expect(stamped.length).toBeGreaterThan(0)
    expect(stamped.map((row) => row.getAttribute('data-index'))).toEqual(
      stamped.map((_, at) => String(at)),
    )
  })
})

/** A list fed through `items`, with the template given, or none. */
const fed = async (
  items: unknown[],
  template = '<template><div><span data-field="name"></span></div></template>',
): Promise<HTMLElement & Updatable & Record<string, unknown>> => {
  document.body.innerHTML = `<helix-headless-virtual-list estimate="32" label="Rows">${template}</helix-headless-virtual-list>`
  const host = document.body.firstElementChild as HTMLElement & Updatable & Record<string, unknown>
  host.items = items
  await settle(host)
  return host
}

const named = (count: number) =>
  Array.from({ length: count }, (_, at) => ({ name: `Row ${at + 1}` }))

describe('items given as a property', () => {
  test('draws the rows from the array, with no script', async () => {
    const host = await fed(named(500))
    expect(drawn(host)[0]?.textContent?.trim()).toBe('Row 1')
    expect(drawn(host)[0]?.getAttribute('aria-setsize')).toBe('500')
  })

  test('draws a new array when it is replaced', async () => {
    const host = await fed(named(500))
    host.items = [{ name: 'Only' }]
    await settle(host)
    expect(drawn(host)).toHaveLength(1)
    expect(drawn(host)[0]?.textContent?.trim()).toBe('Only')
    expect(drawn(host)[0]?.getAttribute('aria-setsize')).toBe('1')
  })

  test('wins over a script named by for', async () => {
    document.body.innerHTML = `<helix-headless-virtual-list for="rows" label="Rows">
        <template><div data-field="name"></div></template>
      </helix-headless-virtual-list>
      <script id="rows" type="application/json">[{"name":"From the script"}]</script>`
    const host = document.body.firstElementChild as HTMLElement &
      Updatable &
      Record<string, unknown>
    host.items = [{ name: 'From the property' }]
    await settle(host)
    expect(drawn(host).map((row) => row.textContent?.trim())).toEqual(['From the property'])
  })

  test('writes attributes from fields, and follows a path of keys', async () => {
    const host = await fed(
      [
        { author: { name: 'Ada' }, open: true, url: '/a' },
        { author: { name: 'Grace' }, open: false },
      ],
      `<template><a data-field="author.name" data-field-href="url" data-field-data-open="open"></a></template>`,
    )
    const [first, second] = drawn(host)
    expect(first?.textContent).toBe('Ada')
    expect(first?.getAttribute('href')).toBe('/a')
    expect(first?.getAttribute('data-open')).toBe('')
    expect(second?.textContent).toBe('Grace')
    expect(second?.hasAttribute('href')).toBe(false)
    expect(second?.hasAttribute('data-open')).toBe(false)
  })

  /* Only a root that carried `data-field` was read, so a row whose root is a
     link kept the template's `href` on every row. */
  test("fills the holes on the template's root element", async () => {
    const host = await fed(
      [{ name: 'One', url: '#one' }],
      '<template><a href="#none" data-field-href="url"><span data-field="name"></span></a></template>',
    )
    expect(drawn(host)[0]?.getAttribute('href')).toBe('#one')
  })
})

describe('items drawn by a function', () => {
  test('draws what renderItem returns into a row of its own', async () => {
    document.body.innerHTML =
      '<helix-headless-virtual-list label="Rows"></helix-headless-virtual-list>'
    const host = document.body.firstElementChild as HTMLElement &
      Updatable &
      Record<string, unknown>
    host.renderItem = (item: { name: string }, index: number) => `${index + 1}. ${item.name}`
    host.items = named(300)
    await settle(host)
    const first = drawn(host)[0]
    expect(first?.tagName).toBe('DIV')
    expect(first?.textContent).toContain('1. Row 1')
    expect(first?.getAttribute('role')).toBe('listitem')
    expect(first?.getAttribute('aria-posinset')).toBe('1')
    expect(first?.getAttribute('aria-setsize')).toBe('300')
  })

  test('draws again with a new function, and takes a DOM node', async () => {
    document.body.innerHTML =
      '<helix-headless-virtual-list label="Rows"></helix-headless-virtual-list>'
    const host = document.body.firstElementChild as HTMLElement &
      Updatable &
      Record<string, unknown>
    host.items = named(3)
    host.renderItem = (item: { name: string }) => item.name
    await settle(host)
    host.renderItem = (item: { name: string }) => {
      const strong = document.createElement('strong')
      strong.textContent = item.name.toUpperCase()
      return strong
    }
    await settle(host)
    expect(drawn(host)[0]?.querySelector('strong')?.textContent).toBe('ROW 1')
    expect(drawn(host)).toHaveLength(3)
  })

  test('wins over a row template', async () => {
    const host = await fed(named(2))
    expect(drawn(host).map((row) => row.textContent?.trim())).toEqual(['Row 1', 'Row 2'])
    host.renderItem = () => 'drawn'
    await settle(host)
    expect(drawn(host).map((row) => row.textContent?.trim())).toEqual(['drawn', 'drawn'])
  })
})

describe('the keyboard', () => {
  const press = async (host: Updatable, key: string): Promise<void> => {
    ;(document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key }),
    )
    await settle(host)
  }

  test('one row holds the tab stop', async () => {
    const host = await fed(named(50))
    const stops = drawn(host).map((row) => row.getAttribute('tabindex'))
    expect(stops[0]).toBe('0')
    expect(stops.slice(1).every((stop) => stop === '-1')).toBe(true)
  })

  test('reaches an item that is not drawn, and focuses it', async () => {
    const host = await fed(named(5000))
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    expect(host.querySelector('[data-index="4999"]')).toBeNull()
    await press(host, 'End')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('4999')
    expect(document.activeElement?.getAttribute('tabindex')).toBe('0')
    await press(host, 'ArrowUp')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('4998')
    await press(host, 'Home')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('0')
    await press(host, 'ArrowDown')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('1')
  })

  test('keeps focus on its item when items arrive before it', async () => {
    const host = await fed(named(50))
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'ArrowDown')
    await press(host, 'ArrowDown')
    const focused = document.activeElement as HTMLElement
    expect(focused.textContent?.trim()).toBe('Row 3')
    const older = host.items as unknown[]
    host.items = [{ name: 'New 1' }, { name: 'New 2' }, ...older]
    await settle(host)
    expect(document.activeElement).toBe(focused)
    expect(focused.dataset.index).toBe('4')
    expect(focused.textContent?.trim()).toBe('Row 3')
    expect(focused.getAttribute('tabindex')).toBe('0')
    await press(host, 'ArrowUp')
    expect((document.activeElement as HTMLElement).textContent?.trim()).toBe('Row 2')
  })

  /* The row went with its item, and focus went to `<body>`, where the arrow
     keys do nothing. */
  test('moves focus to the last item when the set ends before the focused one', async () => {
    const host = await fed(named(100))
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'ArrowDown')
    await press(host, 'ArrowDown')
    await press(host, 'ArrowDown')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('3')
    host.items = named(2)
    await settle(host)
    await new Promise((resolve) => setTimeout(resolve, 0))
    await settle(host)
    expect((document.activeElement as HTMLElement).dataset.index).toBe('1')
    await press(host, 'ArrowUp')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('0')
  })

  test("leaves keys pressed in a row's own controls alone", async () => {
    const host = await fed(
      named(50),
      '<template><div><input data-field-value="name"></div></template>',
    )
    const field = host.querySelector('[data-index="3"] input') as HTMLInputElement
    field.focus()
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Home' })
    field.dispatchEvent(event)
    await settle(host)
    expect(event.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(field)
    // Focus inside the row moved the tab stop to it.
    expect(host.querySelector('[data-index="3"]')?.getAttribute('tabindex')).toBe('0')
  })

  test("takes the other rows' links out of the tab order, and gives them back", async () => {
    const host = await fed(
      named(50),
      '<template><div><a href="#" data-field="name"></a></div></template>',
    )
    const link = (at: number) => host.querySelector(`[data-index="${at}"] a`) as HTMLElement
    expect(link(0).hasAttribute('tabindex')).toBe(false)
    expect(link(1).getAttribute('tabindex')).toBe('-1')
    link(1).focus()
    await settle(host)
    expect(link(1).hasAttribute('tabindex')).toBe(false)
    expect(link(0).getAttribute('tabindex')).toBe('-1')
    expect(host.querySelector('[data-index="1"]')?.getAttribute('tabindex')).toBe('0')
  })

  test('moves to the item whose text starts with the letters typed', async () => {
    const host = await fed(
      ['Apple', 'Banana', 'Blueberry', 'Cherry', 'Bilberry'].map((name) => ({ name })),
    )
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'b')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('1')
    // "bi" is a word, which starts the search on the item it is on.
    await press(host, 'i')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('4')
    const again = await fed(['Banana', 'Blueberry'].map((name) => ({ name })))
    ;(again.querySelector('[data-index="0"]') as HTMLElement).focus()
    // The same letter again moves on to the next item that starts with it.
    await press(again, 'b')
    await press(again, 'b')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('0')
  })

  test('types against text-field, or a string item itself, and reaches an undrawn item', async () => {
    const host = await fed(
      [...named(4000), { name: 'Zed' }].map((item) => ({ person: item })),
      '<template><div><span data-field="person.name"></span></div></template>',
    )
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'z')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('4000')
    const drawnBy = await fed([{ person: { name: 'Ada' } }, { person: { name: 'Grace' } }], '')
    drawnBy.textField = 'person.name'
    drawnBy.renderItem = (item: { person: { name: string } }) => item.person.name
    await settle(drawnBy)
    ;(drawnBy.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(drawnBy, 'g')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('1')
    const plain = await fed(['one', 'two', 'three'], '')
    plain.renderItem = (item: string) => item
    await settle(plain)
    ;(plain.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(plain, 't')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('1')
  })

  test('moves the tab stop to the first row on screen when its row scrolls away', async () => {
    const host = await fed(named(500))
    const viewport = part(host, 'viewport') as HTMLElement
    viewport.scrollTop = 3_200
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    expect(host.querySelector('[tabindex="0"]')?.getAttribute('data-index')).toBe('100')
  })

  /* Shift+Tab back into a list landed on the first row on screen, and the
     reader's place in it was lost. */
  test('keeps the row a reader left as the tab stop, drawn, when it scrolls away', async () => {
    const host = await fed(named(500))
    const outside = document.createElement('button')
    document.body.append(outside)
    ;(host.querySelector('[data-index="3"]') as HTMLElement).focus()
    await settle(host)
    outside.focus()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await settle(host)
    const viewport = part(host, 'viewport') as HTMLElement
    viewport.scrollTop = 3_200
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    expect(host.querySelector('[tabindex="0"]')?.getAttribute('data-index')).toBe('3')
    expect(host.querySelector('[data-index="100"]')?.getAttribute('tabindex')).toBe('-1')
    outside.remove()
  })
})

describe('taking a reader to an item', () => {
  test('scrollToIndex scrolls the item into view and draws it', async () => {
    const host = await fed(named(5000))
    ;(host as unknown as { scrollToIndex: (at: number, options?: object) => void }).scrollToIndex(
      300,
      { align: 'start' },
    )
    await settle(host)
    expect((part(host, 'viewport') as HTMLElement).scrollTop).toBe(300 * 32)
    expect(host.querySelector('[data-index="300"]')).not.toBeNull()
  })
})

describe('what is on screen, and the end of the set', () => {
  /* happy-dom lays nothing out, so the box is given the height a stylesheet
     would give it. */
  const tall = (host: HTMLElement): HTMLElement => {
    const viewport = part(host, 'viewport') as HTMLElement
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 192 })
    return viewport
  }

  const scrollTo = async (host: Updatable, viewport: HTMLElement, top: number): Promise<void> => {
    viewport.scrollTop = top
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
  }

  /* Chromium's scroll anchoring moved the offset to 138, 522 and back to 330
     on one scroll, as the window swapped the rows above what was on screen. */
  test('takes its box out of the browser’s scroll anchoring', async () => {
    const host = await fed(named(500))
    expect(part(host, 'viewport')?.hasAttribute('data-virtual')).toBe(true)
    if (hasLayout()) {
      expect(getComputedStyle(part(host, 'viewport') as HTMLElement).overflowAnchor).toBe('none')
    }
  })

  test('reports the items on screen as they change', async () => {
    const host = await fed(named(500))
    const viewport = tall(host)
    let heard = 0
    let said: unknown
    host.addEventListener('helix-range-change', (event) => {
      heard += 1
      said = (event as CustomEvent).detail
    })
    await scrollTo(host, viewport, 330)
    expect(heard).toBe(1)
    expect(said).toEqual({ first: 10, last: 17 })
    // Row 10 at the top, and row 16 cut by the bottom edge.
    expect((host as unknown as { range: unknown }).range).toEqual({ first: 10, last: 17 })
    // The same rows at either edge: nothing moved.
    await scrollTo(host, viewport, 340)
    expect(heard).toBe(1)
  })

  test('asks for more within a screen of the end, once for each length', async () => {
    const host = await fed(named(20))
    const viewport = tall(host)
    let asked = 0
    host.addEventListener('helix-load-more', () => {
      asked += 1
    })
    await scrollTo(host, viewport, 0)
    expect(asked).toBe(0)
    // 640 of rows, 192 on screen: from 256 down, less than a screen is left.
    await scrollTo(host, viewport, 300)
    expect(asked).toBe(1)
    await scrollTo(host, viewport, 400)
    expect(asked).toBe(1)
    host.items = named(40)
    await settle(host)
    await scrollTo(host, viewport, 1_000)
    expect(asked).toBe(2)
  })
})

describe('loading more', () => {
  test('marks the list busy and draws a row after the last item while loading', async () => {
    const host = await fed(named(3))
    expect(part(host, 'loading')).toBeNull()
    expect(part(host, 'viewport')?.hasAttribute('aria-busy')).toBe(false)
    host.loading = true
    await settle(host)
    const row = part(host, 'loading') as HTMLElement
    expect(row.getAttribute('role')).toBe('listitem')
    expect(row.hasAttribute('aria-posinset')).toBe(false)
    expect(row.textContent?.trim()).toBe('Loading')
    expect(part(host, 'viewport')?.getAttribute('aria-busy')).toBe('true')
    // After the room the undrawn rows stand for, so it closes the list.
    expect(row.previousElementSibling?.getAttribute('part')).toBe('after')
    host.loadingText = 'Fetching files'
    await settle(host)
    expect(row.textContent?.trim()).toBe('Fetching files')
  })

  test('keeps a slotted loading row of your own out of the rows it draws', async () => {
    const host = await fed(named(3))
    const own = document.createElement('span')
    own.slot = 'loading'
    own.textContent = 'One moment'
    host.append(own)
    host.loading = true
    await settle(host)
    expect(own.isConnected).toBe(true)
    expect(own.hasAttribute('data-index')).toBe(false)
    expect(drawn(host).filter((row) => row !== own)).toHaveLength(3)
  })

  test('asks for nothing while loading', async () => {
    const host = await fed(named(20))
    const viewport = part(host, 'viewport') as HTMLElement
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 192 })
    let asked = 0
    host.addEventListener('helix-load-more', () => {
      asked += 1
    })
    host.loading = true
    await settle(host)
    viewport.scrollTop = 400
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    expect(asked).toBe(0)
    host.loading = false
    await settle(host)
    expect(asked).toBe(1)
  })
})

describe('rows shorter than the estimate', () => {
  /* Chromium only: the height is read from what was laid out. Rows of 21
     pixels against the estimate's 32 left the last rows undrawn at the end of
     the scroll, with a blank spacer under the window. */
  inBrowser('reaches the last row by scrollToIndex', async () => {
    document.body.innerHTML = `<helix-headless-virtual-list class="short" label="Rows"></helix-headless-virtual-list>`
    const host = document.body.firstElementChild as HTMLElement &
      Updatable &
      Record<string, unknown>
    const sheet = document.createElement('style')
    sheet.textContent = 'helix-headless-virtual-list.short > [data-index] { block-size: 21px }'
    document.head.append(sheet)
    try {
      host.renderItem = (item: { name: string }) => item.name
      host.items = named(5000)
      await settle(host)
      ;(host as unknown as { scrollToIndex: (at: number) => void }).scrollToIndex(4999)
      await settle(host)
      await new Promise((resolve) => requestAnimationFrame(resolve))
      await settle(host)
      const last = host.querySelector('[data-index="4999"]') as HTMLElement | null
      expect(last).not.toBeNull()
      const viewport = part(host, 'viewport') as HTMLElement
      expect(
        Math.abs(
          (last as HTMLElement).getBoundingClientRect().bottom -
            viewport.getBoundingClientRect().bottom,
        ),
      ).toBeLessThan(2)
    } finally {
      sheet.remove()
    }
  })
})

describe('choosing items', () => {
  const press = async (host: Updatable, key: string, init: KeyboardEventInit = {}) => {
    ;(document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...init }),
    )
    await settle(host)
  }
  const row = (host: HTMLElement, at: number) =>
    host.querySelector(`[data-index="${at}"]`) as HTMLElement

  test('is a list box of options, each saying whether it is chosen', async () => {
    const host = await fed(named(50))
    host.selectionMode = 'multiple'
    host.keyField = 'name'
    host.value = 'Row 2'
    await settle(host)
    const viewport = part(host, 'viewport') as HTMLElement
    expect(viewport.getAttribute('role')).toBe('listbox')
    expect(viewport.getAttribute('aria-multiselectable')).toBe('true')
    expect(row(host, 0).getAttribute('role')).toBe('option')
    expect([0, 1].map((at) => row(host, at).getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
    ])
    host.selectionMode = undefined
    await settle(host)
    expect(viewport.getAttribute('role')).toBe('list')
    expect(row(host, 0).getAttribute('role')).toBe('listitem')
    expect(row(host, 1).hasAttribute('aria-selected')).toBe(false)
  })

  /* React Aria's rows carry `data-selected` and `data-disabled` for a
     stylesheet, and the row the keys are on was told apart from the others
     only while it held focus. */
  test('marks each row for a stylesheet: chosen, disabled, and the one the keys are on', async () => {
    const host = await fed(named(10))
    host.selectionMode = 'multiple'
    host.keyField = 'name'
    host.value = 'Row 2'
    host.disabledKeys = 'Row 3'
    await settle(host)
    const marks = (attribute: string) =>
      [0, 1, 2, 3].map((at) => row(host, at).hasAttribute(attribute))
    expect(marks('data-selected')).toEqual([false, true, false, false])
    expect(marks('data-disabled')).toEqual([false, false, true, false])
    expect(marks('data-active')).toEqual([true, false, false, false])
    row(host, 0).focus()
    await press(host, 'ArrowDown')
    expect(marks('data-active')).toEqual([false, true, false, false])
    host.selectionMode = undefined
    await settle(host)
    expect(marks('data-selected')).toEqual([false, false, false, false])
  })

  test('selects with Space or a press, asking first, and keeps the keys in order', async () => {
    const host = await fed(named(50))
    host.selectionMode = 'multiple'
    host.keyField = 'name'
    await settle(host)
    const asked: string[] = []
    let changed = 0
    host.addEventListener('helix-before-change', (event) =>
      asked.push((event as CustomEvent<{ value: string }>).detail.value),
    )
    host.addEventListener('change', () => {
      changed += 1
    })
    row(host, 2).click()
    await settle(host)
    row(host, 0).focus()
    await press(host, ' ')
    expect(host.value).toBe('Row 1,Row 3')
    expect(asked).toEqual(['Row 3', 'Row 1,Row 3'])
    expect(changed).toBe(2)
    host.addEventListener('helix-before-change', (event) => event.preventDefault(), { once: true })
    await press(host, ' ')
    expect(host.value).toBe('Row 1,Row 3')
  })

  test('passes over disabled items, marks them, and never chooses them', async () => {
    const host = await fed(named(10))
    host.selectionMode = 'multiple'
    host.keyField = 'name'
    host.disabledKeys = 'Row 2,Row 3'
    await settle(host)
    expect(row(host, 1).getAttribute('aria-disabled')).toBe('true')
    expect(row(host, 0).hasAttribute('aria-disabled')).toBe(false)
    row(host, 0).focus()
    await press(host, 'ArrowDown')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('3')
    await press(host, 'a', { ctrlKey: true })
    expect(String(host.value).split(',')).not.toContain('Row 2')
    expect(String(host.value).split(',')).toHaveLength(8)
    row(host, 1).click()
    await settle(host)
    expect(String(host.value).split(',')).not.toContain('Row 2')
    // Typing passes over a disabled item too.
    host.value = ''
    host.disabledKeys = 'Row 1'
    await settle(host)
    row(host, 4).focus()
    await press(host, 'r')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('5')
  })

  test('Escape lets go of every chosen item, and keeps the key from what holds the list', async () => {
    const host = await fed(named(10))
    host.selectionMode = 'multiple'
    host.keyField = 'name'
    host.value = 'Row 1,Row 4'
    await settle(host)
    let outside = 0
    const hear = (): void => {
      outside += 1
    }
    document.body.addEventListener('keydown', hear)
    try {
      row(host, 0).focus()
      await press(host, 'Escape')
      expect(host.value).toBe('')
      expect(outside).toBe(0)
      // With nothing to let go of, the key goes on.
      await press(host, 'Escape')
      expect(outside).toBe(1)
    } finally {
      document.body.removeEventListener('keydown', hear)
    }
  })

  test('selection-behavior replace selects the item alone, and the arrows carry it', async () => {
    const host = await fed(named(10))
    host.selectionMode = 'multiple'
    host.selectionBehavior = 'replace'
    host.keyField = 'name'
    await settle(host)
    row(host, 2).click()
    await settle(host)
    expect(host.value).toBe('Row 3')
    row(host, 4).click()
    await settle(host)
    expect(host.value).toBe('Row 5')
    row(host, 1).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    await settle(host)
    expect(host.value).toBe('Row 2,Row 5')
    row(host, 4).focus()
    await press(host, 'ArrowDown')
    expect(host.value).toBe('Row 6')
    await press(host, 'ArrowDown', { ctrlKey: true })
    expect((document.activeElement as HTMLElement).dataset.index).toBe('6')
    expect(host.value).toBe('Row 6')
    await press(host, ' ', { ctrlKey: true })
    expect(host.value).toBe('Row 6,Row 7')
  })

  test('takes in a range with Shift, and every item with Control or Command and A', async () => {
    const host = await fed(named(5000))
    host.selectionMode = 'multiple'
    host.keyField = 'name'
    await settle(host)
    row(host, 0).focus()
    await press(host, ' ')
    await press(host, 'ArrowDown', { shiftKey: true })
    await press(host, 'ArrowDown', { shiftKey: true })
    expect(host.value).toBe('Row 1,Row 2,Row 3')
    expect((document.activeElement as HTMLElement).dataset.index).toBe('2')
    await press(host, 'a', { ctrlKey: true })
    expect(String(host.value).split(',')).toHaveLength(5000)
  })

  test('chooses one item at a time in single, and lets it go on a second press', async () => {
    const host = await fed(['alpha', 'bravo', 'charlie'], '')
    host.renderItem = (item: string) => item
    host.selectionMode = 'single'
    await settle(host)
    row(host, 1).click()
    await settle(host)
    expect(host.value).toBe('bravo')
    row(host, 2).click()
    await settle(host)
    expect(host.value).toBe('charlie')
    row(host, 2).click()
    await settle(host)
    expect(host.value).toBe('')
    expect(part(host, 'viewport')?.hasAttribute('aria-multiselectable')).toBe(false)
  })
})

describe('a gap', () => {
  test('spaces the rows, and the columns of a grid, from the slot', async () => {
    const host = await fed(named(20))
    host.gap = 8
    await settle(host)
    const slot = host.shadowRoot?.querySelector('slot:not([name])') as HTMLElement
    expect(slot.getAttribute('style')).toContain('row-gap: 8px')
    host.columns = 3
    await settle(host)
    expect(slot.getAttribute('style')).toContain('gap: 8px')
  })

  /* The list counts the gap in each row's place, so the rows do not walk away
     from the scroll position, and End reaches the last row. */
  inBrowser('places each row a gap from the last, and End shows the last row', async () => {
    const host = await fed(named(1000))
    host.gap = 12
    await settle(host)
    const top = (at: number) =>
      (host.querySelector(`[data-index="${at}"]`) as HTMLElement).getBoundingClientRect().top
    expect(Math.round(top(1) - top(0))).toBe(32 + 12)
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    ;(document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'End' }),
    )
    await new Promise((resolve) => setTimeout(resolve, 300))
    await settle(host)
    const row = document.activeElement as HTMLElement
    const box = (part(host, 'viewport') as HTMLElement).getBoundingClientRect()
    expect(row.dataset.index).toBe('999')
    expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom + 1)
    expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(box.top - 1)
  })
})

describe('a grid of columns that fit', () => {
  /* The column count was fixed, so a grid of tiles had the same count on a
     phone as on a wide screen. */
  inBrowser('min-column-width lays out as many columns as fit, and follows the box', async () => {
    const host = await fed(named(100))
    host.minColumnWidth = 100
    host.style.display = 'block'
    host.style.inlineSize = '420px'
    await settle(host)
    await new Promise((resolve) => setTimeout(resolve, 50))
    await settle(host)
    // The element around the rows of the grid, which lays out its columns.
    const grid = (): HTMLElement | null | undefined =>
      host.shadowRoot?.querySelector('[role="row"]')?.parentElement
    expect(grid()?.getAttribute('style')).toContain('repeat(4,')
    expect(part(host, 'viewport')?.getAttribute('aria-colcount')).toBe('4')
    host.style.inlineSize = '220px'
    await new Promise((resolve) => setTimeout(resolve, 50))
    await settle(host)
    expect(grid()?.getAttribute('style')).toContain('repeat(2,')
    expect(part(host, 'viewport')?.getAttribute('aria-colcount')).toBe('2')
  })
})

describe('a grid', () => {
  const press = async (host: Updatable, key: string, init: KeyboardEventInit = {}) => {
    ;(document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...init }),
    )
    await settle(host)
  }
  const focusedAt = (): string | undefined => (document.activeElement as HTMLElement).dataset.index

  test('lays the items out in equal columns, and a list in none', async () => {
    const host = await fed(named(10))
    const slot = (): HTMLSlotElement =>
      part(host, 'viewport')?.querySelector('slot:not([name])') as HTMLSlotElement
    expect(slot().getAttribute('style')).toBe(null)
    host.columns = 4
    host.selectionMode = 'single'
    await settle(host)
    expect(slot().style.display).toBe('grid')
    /* A browser writes the zero back with its unit. */
    expect(slot().style.gridTemplateColumns.replace('0px', '0')).toBe('repeat(4, minmax(0, 1fr))')
    // A list box in a grid still says each item's place in the whole set.
    expect(part(host, 'viewport')?.getAttribute('role')).toBe('listbox')
    expect(drawn(host).map((row) => row.getAttribute('aria-posinset'))).toEqual(
      Array.from({ length: 10 }, (_, at) => String(at + 1)),
    )
  })

  /* A grid of items said it was a list of list items, so a reader heard no
     lines or columns and the arrows moved where nothing said they could. */
  test('is a grid of rows and cells to a reader, without `selection-mode`', async () => {
    const host = await fed(named(10))
    host.columns = 4
    await settle(host)
    const viewport = part(host, 'viewport') as HTMLElement
    expect(viewport.getAttribute('role')).toBe('grid')
    expect(viewport.getAttribute('aria-rowcount')).toBe('3')
    expect(viewport.getAttribute('aria-colcount')).toBe('4')
    const rows = [...viewport.querySelectorAll('[role="row"]')]
    expect(rows.map((row) => row.getAttribute('aria-rowindex'))).toEqual(['1', '2', '3'])
    // Each line's cells are drawn in that line's row, and stay the list's children.
    const slots = rows.map((row) => row.querySelector('slot')?.getAttribute('name') ?? null)
    const cells = drawn(host)
    expect(cells.map((cell) => cell.getAttribute('role'))).toEqual(Array(10).fill('gridcell'))
    expect(cells.map((cell) => cell.getAttribute('slot'))).toEqual(
      [0, 0, 0, 0, 1, 1, 1, 1, 2, 2].map((line) => slots[line] ?? null),
    )
    expect(cells.map((cell) => cell.getAttribute('aria-colindex'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '1',
      '2',
      '3',
      '4',
      '1',
      '2',
    ])
    // A cell is no list item, so it says no place in a set.
    expect(cells.some((cell) => cell.hasAttribute('aria-posinset'))).toBe(false)
    // The rows lay the cells out in the columns of the grid around them.
    const grid = rows[0]?.parentElement as HTMLElement
    expect(grid.style.display).toBe('grid')
    expect((rows[0] as HTMLElement).style.gridTemplateColumns).toBe('subgrid')
    // A list again once a line holds one item.
    host.columns = 1
    await settle(host)
    expect(viewport.getAttribute('role')).toBe('list')
    expect(viewport.querySelector('[role="row"]')).toBeNull()
    expect(drawn(host).every((cell) => cell.getAttribute('role') === 'listitem')).toBe(true)
    expect(drawn(host).some((cell) => cell.hasAttribute('slot'))).toBe(false)
    expect(drawn(host)[3]?.getAttribute('aria-posinset')).toBe('4')
  })

  test('draws the rows that are not items as a row of one cell', async () => {
    const host = await fed(named(10))
    host.columns = 4
    host.loading = true
    await settle(host)
    const loading = part(host, 'loading') as HTMLElement
    expect(loading.getAttribute('role')).toBe('row')
    expect(loading.firstElementChild?.getAttribute('role')).toBe('gridcell')
  })

  test('windows the set a line at a time, and reports the items on screen', async () => {
    const host = await fed(named(4000))
    host.columns = 4
    await settle(host)
    const viewport = part(host, 'viewport') as HTMLElement
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 192 })
    viewport.scrollTop = 320
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    // Line 10 at the top, six lines on screen at 32 pixels a line.
    expect((host as unknown as { range: unknown }).range).toEqual({ first: 40, last: 64 })
    const indices = drawn(host).map((row) => Number((row as HTMLElement).dataset.index))
    expect(indices[0]).toBe((indices[0] as number) - ((indices[0] as number) % 4))
    expect(indices.length % 4).toBe(0)
    expect(indices.length).toBeLessThan(4000)
  })

  test('moves along a line with Left and Right, and down a column with Down', async () => {
    const host = await fed(named(4000))
    host.columns = 4
    await settle(host)
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'ArrowRight')
    expect(focusedAt()).toBe('1')
    await press(host, 'ArrowDown')
    expect(focusedAt()).toBe('5')
    await press(host, 'ArrowLeft')
    expect(focusedAt()).toBe('4')
    // Home and End keep to the line, as the APG's grid has them.
    await press(host, 'End')
    expect(focusedAt()).toBe('7')
    await press(host, 'Home')
    expect(focusedAt()).toBe('4')
    // Control with them goes to either end of the set.
    await press(host, 'End', { ctrlKey: true })
    expect(focusedAt()).toBe('3999')
    await press(host, 'ArrowUp')
    expect(focusedAt()).toBe('3995')
    await press(host, 'Home', { metaKey: true })
    expect(focusedAt()).toBe('0')
  })

  test('goes to either end of the set with Home and End, in a list box', async () => {
    const host = await fed(named(4000))
    host.columns = 4
    host.selectionMode = 'single'
    await settle(host)
    ;(host.querySelector('[data-index="5"]') as HTMLElement).focus()
    await press(host, 'End')
    expect(focusedAt()).toBe('3999')
    await press(host, 'Home')
    expect(focusedAt()).toBe('0')
  })

  test('takes in a range along the line with Shift, in a list that selects', async () => {
    const host = await fed(named(40))
    host.columns = 4
    host.selectionMode = 'multiple'
    host.keyField = 'name'
    await settle(host)
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, ' ')
    await press(host, 'ArrowRight', { shiftKey: true })
    await press(host, 'ArrowDown', { shiftKey: true })
    expect(host.value).toBe('Row 1,Row 2,Row 3,Row 4,Row 5,Row 6')
  })
})

/* A set of items of different heights in a grid left a hole under each
   short one, as tall as the tallest of its line. A waterfall puts each item
   under the column that ends highest. */
describe('a waterfall', () => {
  const press = async (host: Updatable, key: string, init: KeyboardEventInit = {}) => {
    ;(document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...init }),
    )
    await settle(host)
  }
  const focusedAt = (): string | undefined => (document.activeElement as HTMLElement).dataset.index
  /* No gap here: happy-dom lays nothing out, so every item measures the gap
     alone, which would place it at that height. */
  const laid = async (count: number) => {
    const host = await fed(named(count))
    host.layout = 'waterfall'
    host.columns = 3
    await settle(host)
    return host
  }

  test('stands each item in its column, down the set, and is a list to a reader', async () => {
    const host = await laid(10)
    const viewport = part(host, 'viewport') as HTMLElement
    expect(viewport.getAttribute('role')).toBe('list')
    const items = drawn(host) as HTMLElement[]
    expect(items.map((item) => item.getAttribute('role'))).toEqual(Array(10).fill('listitem'))
    expect(items[4]?.getAttribute('aria-posinset')).toBe('5')
    // Each 32 tall, so a line of three every 32 pixels.
    expect(
      items.slice(0, 4).map((item) => item.style.getPropertyValue('inset-block-start')),
    ).toEqual(['0px', '0px', '0px', '32px'])
    // Item 3 in the first column again, and item 1 in the next.
    const across = items.map((item) => item.style.getPropertyValue('inset-inline-start'))
    expect(across[3]).toBe(across[0] as string)
    expect(across[1]).not.toBe(across[0] as string)
    expect(items[0]?.style.getPropertyValue('inline-size')).not.toBe('')
    expect(items[0]?.style.position).toBe('absolute')
    // The box the items stand in is as long as the longest column.
    const slot = viewport.querySelector('slot:not([name])') as HTMLElement
    expect(slot.style.blockSize).toBe('128px')
  })

  test('moves down a column, across to the next, and to either end', async () => {
    const host = await laid(40)
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'ArrowDown')
    expect(focusedAt()).toBe('3')
    await press(host, 'ArrowRight')
    expect(focusedAt()).toBe('4')
    await press(host, 'ArrowRight')
    expect(focusedAt()).toBe('5')
    // No column past the last.
    await press(host, 'ArrowRight')
    expect(focusedAt()).toBe('5')
    await press(host, 'ArrowUp')
    expect(focusedAt()).toBe('2')
    await press(host, 'End')
    expect(focusedAt()).toBe('39')
    await press(host, 'Home')
    expect(focusedAt()).toBe('0')
  })

  test('turns the keys along the line on a right-to-left page', async () => {
    const host = await laid(10)
    host.setAttribute('dir', 'rtl')
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'ArrowLeft')
    expect(focusedAt()).toBe('1')
    await press(host, 'ArrowRight')
    expect(focusedAt()).toBe('0')
  })

  test('passes over a disabled item down the column', async () => {
    const host = await laid(20)
    host.keyField = 'name'
    host.disabledKeys = 'Row 4'
    await settle(host)
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'ArrowDown')
    expect(focusedAt()).toBe('6')
  })

  test('is a grid layout again without the attribute, its items out of their places', async () => {
    const host = await laid(10)
    host.layout = 'grid'
    await settle(host)
    const items = drawn(host) as HTMLElement[]
    expect(items.some((item) => item.style.position === 'absolute')).toBe(false)
    expect(part(host, 'viewport')?.getAttribute('role')).toBe('grid')
  })

  inBrowser('places items of different heights with no hole under any of them', async () => {
    const heights = [120, 40, 80, 60, 30, 100, 50, 70, 90, 20, 60, 40]
    const host = await fed(
      heights.map((height, at) => ({ height, name: `Row ${at + 1}` })),
      '<template><div><span data-field="name"></span></div></template>',
    )
    host.renderItem = (item: { height: number; name: string }) => {
      const tile = document.createElement('div')
      tile.style.blockSize = `${item.height}px`
      tile.textContent = item.name
      return tile
    }
    host.layout = 'waterfall'
    host.columns = 3
    host.gap = 8
    await settle(host)
    await new Promise((done) => setTimeout(done, 50))
    await settle(host)
    const boxes = (drawn(host) as HTMLElement[])
      .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index))
      .map((item) => item.getBoundingClientRect())
    const lefts = [...new Set(boxes.map((box) => Math.round(box.left)))].sort((a, b) => a - b)
    expect(lefts).toHaveLength(3)
    // Each item stands under the column that ended highest when it came.
    const ends = [0, 0, 0]
    const top = Math.min(...boxes.map((box) => box.top))
    for (const box of boxes) {
      const column = ends.indexOf(Math.min(...ends))
      expect(Math.round(box.left)).toBe(lefts[column] as number)
      expect(Math.round(box.top - top)).toBe(Math.round(ends[column] as number))
      ends[column] = (ends[column] as number) + box.height + 8
    }
    // Eight pixels between two columns, as between two items of one.
    expect(
      Math.round((lefts[1] as number) - (lefts[0] as number) - (boxes[0] as DOMRect).width),
    ).toBe(8)
    // Down from the first goes to the next item under it in its column.
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'ArrowDown')
    const below = (document.activeElement as HTMLElement).getBoundingClientRect()
    expect(Math.round(below.left)).toBe(lefts[0] as number)
    expect(Math.round(below.top)).toBe(Math.round((boxes[0] as DOMRect).bottom + 8))
  })
})

/* A strip of cards could only scroll down: the list had no way across. */
describe('a list that runs across', () => {
  const press = async (host: Updatable, key: string) => {
    ;(document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key }),
    )
    await settle(host)
  }
  const focusedAt = (): string | undefined => (document.activeElement as HTMLElement).dataset.index

  test('lays the rows along a line and windows them by the scroll across', async () => {
    const host = await fed(named(4000))
    host.orientation = 'horizontal'
    await settle(host)
    const viewport = part(host, 'viewport') as HTMLElement
    expect(viewport.style.display).toBe('flex')
    expect((part(host, 'before') as HTMLElement).style.inlineSize).toBe('0px')
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 192 })
    viewport.scrollLeft = 320
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    expect((host as unknown as { range: unknown }).range).toEqual({ first: 10, last: 16 })
  })

  test('moves with Left and Right, and leaves Up and Down to the row', async () => {
    const host = await fed(named(40))
    host.orientation = 'horizontal'
    await settle(host)
    ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
    await press(host, 'ArrowRight')
    expect(focusedAt()).toBe('1')
    await press(host, 'ArrowDown')
    expect(focusedAt()).toBe('1')
    await press(host, 'ArrowLeft')
    expect(focusedAt()).toBe('0')
    await press(host, 'End')
    expect(focusedAt()).toBe('39')
  })

  test('takes Left as the way on, on a right-to-left page', async () => {
    document.documentElement.dir = 'rtl'
    try {
      const host = await fed(named(40))
      host.orientation = 'horizontal'
      await settle(host)
      ;(host.querySelector('[data-index="0"]') as HTMLElement).focus()
      await press(host, 'ArrowLeft')
      expect(focusedAt()).toBe('1')
      await press(host, 'ArrowRight')
      expect(focusedAt()).toBe('0')
    } finally {
      document.documentElement.dir = ''
    }
  })

  test('says it runs across, in a list box', async () => {
    const host = await fed(named(10))
    host.orientation = 'horizontal'
    host.selectionMode = 'single'
    await settle(host)
    expect(part(host, 'viewport')?.getAttribute('aria-orientation')).toBe('horizontal')
  })
})

/* A long list grouped by a field read as one run of rows, with no way to say
   where one group ended. */
describe('sections', () => {
  const teams = (count: number) =>
    Array.from({ length: count }, (_, at) => ({
      name: `Person ${at + 1}`,
      team: `Team ${Math.floor(at / 10) + 1}`,
    }))
  const groups = (host: Element): HTMLElement[] => [
    ...host.querySelectorAll<HTMLElement>(':scope > [data-section]'),
  ]
  /** A box tall enough for the whole of a short list. */
  const tall = async (host: Updatable): Promise<void> => {
    const viewport = part(host, 'viewport') as HTMLElement
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 1000 })
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
  }

  test('draws each section as a group named by its header, its rows inside it', async () => {
    const host = await fed(teams(25))
    host.sectionField = 'team'
    await settle(host)
    await tall(host)
    const drawnGroups = groups(host)
    expect(drawnGroups.map((group) => group.getAttribute('role'))).toEqual([
      'group',
      'group',
      'group',
    ])
    const [first] = drawnGroups
    const header = first?.firstElementChild as HTMLElement
    expect(header.textContent).toBe('Team 1')
    expect(first?.getAttribute('aria-labelledby')).toBe(header.id)
    expect(first?.querySelectorAll('[data-index]')).toHaveLength(10)
    // Each row still says its place in the whole set.
    expect(drawnGroups[1]?.querySelector('[data-index]')?.getAttribute('aria-posinset')).toBe('11')
  })

  test('keeps a section header drawn with its rows when the window starts inside it', async () => {
    const host = await fed(teams(4000))
    host.sectionField = 'team'
    await settle(host)
    const viewport = part(host, 'viewport') as HTMLElement
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 192 })
    /* Entry 3210 at the top, and the window from entry 3206, item 2914, the
       fifth of Team 292, whose header is entry 3201. */
    viewport.scrollTop = 3210 * 32
    viewport.dispatchEvent(new Event('scroll'))
    await settle(host)
    const [first] = groups(host)
    expect(first?.firstElementChild?.textContent).toBe('Team 292')
    const rows = [...(first?.querySelectorAll<HTMLElement>('[data-index]') ?? [])]
    expect(rows[0]?.dataset.index).toBe('2914')
    // The header drawn above the window takes its room out of the spacer.
    const window = (
      host as unknown as { virtualize: { window: { before: number; first: number } } }
    ).virtualize.window
    expect((part(host, 'before') as HTMLElement).style.blockSize).toBe(`${window.before - 32}px`)
  })

  test('moves between items across sections, past the headers, and selects in a list box', async () => {
    const host = await fed(teams(25))
    host.sectionField = 'team'
    host.selectionMode = 'multiple'
    host.keyField = 'name'
    await settle(host)
    await tall(host)
    expect(groups(host)[0]?.firstElementChild?.getAttribute('role')).toBe('presentation')
    const row = host.querySelector('[data-index="9"]') as HTMLElement
    row.focus()
    row.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown' }),
    )
    await settle(host)
    expect((document.activeElement as HTMLElement).dataset.index).toBe('10')
    ;(document.activeElement as HTMLElement).click()
    await settle(host)
    expect(host.value).toBe('Person 11')
  })
})
