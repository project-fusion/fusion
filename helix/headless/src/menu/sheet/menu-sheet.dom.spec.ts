import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { QUIET } from '@fusion.dev/helix-core/audits/children'
import { hasState, mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

/* happy-dom before the element, for the reason the root's own spec gives. The
   sheet is an entry of its own, imported beside the menu's. */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('./index.js')
})

const warn = console.warn
const matchMediaWas = globalThis.matchMedia
afterEach(() => {
  console.warn = warn
  globalThis.matchMedia = matchMediaWas
  document.documentElement.style.overflow = ''
})

type Menu = HTMLElement & {
  hide(): void
  open: boolean
  presentation: string
  show(): void
  submenus: string
  updateComplete: Promise<boolean>
}
type Item = HTMLElement & {
  flyout: boolean
  onPage: boolean
  select(): void
  updateComplete: Promise<boolean>
}

const ROWS = `<helix-headless-menu-item value="rename">Rename</helix-headless-menu-item>
  <helix-headless-menu-item value="duplicate">Duplicate</helix-headless-menu-item>
  <helix-headless-menu-item value="move">Move to
    <helix-headless-menu-item slot="submenu" value="inbox">Inbox</helix-headless-menu-item>
    <helix-headless-menu-item slot="submenu" value="archive">Archive</helix-headless-menu-item>
  </helix-headless-menu-item>`

/** A menu with these attributes, open, with its rows drawn. */
const opened = async (attributes = 'presentation="sheet"'): Promise<Menu> => {
  const host = (await mount(
    `<helix-headless-menu label="Document" ${attributes}><button slot="trigger">Document</button>${ROWS}</helix-headless-menu>`,
  )) as Menu
  host.show()
  await settle(host)
  for (const row of host.querySelectorAll('helix-headless-menu-item')) {
    await (row as Item).updateComplete
  }
  return host
}

const row = (host: Menu, value: string): Item =>
  host.querySelector(`helix-headless-menu-item[value="${value}"]`) as Item

const trigger = (host: Menu): HTMLElement => host.querySelector('[slot="trigger"]') as HTMLElement

/** Answers the sheet's window query with `matches`. */
const windowIsPhone = (matches: boolean): void => {
  globalThis.matchMedia = ((query: string) =>
    ({
      addEventListener: () => undefined,
      matches: matches && query.includes('pointer: coarse'),
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList) as typeof matchMedia
}

describe('opening as a sheet', () => {
  test('`sheet` opens the same menu as a sheet, over a scrim, with a grip', async () => {
    const host = await opened()
    expect(hasState(host, 'sheet')).toBe(true)
    const surface = part(host, 'surface') as HTMLElement
    expect(surface.getAttribute('role')).toBe('menu')
    expect(part(host, 'backdrop')?.getAttribute('popover')).toBe('manual')
    expect(part(host, 'backdrop')?.getAttribute('aria-hidden')).toBe('true')
    expect(part(host, 'grip')?.hasAttribute('hidden')).toBe(false)
    expect(part(host, 'grip')?.getAttribute('aria-hidden')).toBe('true')
    /* Pinned by its stylesheet, so nothing places it against the trigger. */
    expect(surface.hasAttribute('data-placement')).toBe(false)
    expect(surface.style.translate).toBe('')
  })

  test('focus goes to the first row, and the arrow keys move between rows', async () => {
    const host = await opened()
    expect(document.activeElement).toBe(row(host, 'rename'))
    host.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }))
    await settle(host)
    expect(document.activeElement).toBe(row(host, 'duplicate'))
  })

  test('holds the page still while it is open, and lets go as it closes', async () => {
    const host = await opened()
    expect(document.documentElement.style.overflow).toBe('hidden')
    host.hide()
    await settle(host)
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('drills into a submenu, whatever `submenus` says', async () => {
    const host = await opened('presentation="sheet" submenus="flyout"')
    expect(row(host, 'move').flyout).toBe(false)
    row(host, 'move').select()
    await settle(host)
    expect(hasState(host, 'drilled')).toBe(true)
    expect(row(host, 'inbox').onPage).toBe(true)
    expect(row(host, 'rename').onPage).toBe(false)
  })

  test('marks the surface for a drag down while it is open', async () => {
    const host = await opened()
    expect(part(host, 'surface')?.getAttribute('data-drags')).toBe('y')
  })
})

describe('closing it', () => {
  test('a press on the scrim closes it and gives focus back to the trigger', async () => {
    const host = await opened()
    const scrim = part(host, 'backdrop') as HTMLElement
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    scrim.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    scrim.click()
    await settle(host)
    expect(host.open).toBe(false)
    expect(document.activeElement).toBe(trigger(host))
  })

  test('a press on the scrim a `helix-before-close` listener refuses leaves it open', async () => {
    const host = await opened()
    host.addEventListener('helix-before-close', (event) => event.preventDefault())
    ;(part(host, 'backdrop') as HTMLElement).click()
    await settle(host)
    expect(host.open).toBe(true)
  })

  test('Escape closes it and gives focus back to the trigger', async () => {
    const host = await opened()
    row(host, 'rename').dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'Escape' }),
    )
    await settle(host)
    expect(host.open).toBe(false)
    expect(document.activeElement).toBe(trigger(host))
  })

  test('choosing a row closes it, after `helix-select`', async () => {
    const host = await opened()
    const heard: string[] = []
    host.addEventListener('helix-select', (event) =>
      heard.push((event.target as Item).getAttribute('value') ?? ''),
    )
    row(host, 'duplicate').select()
    await settle(host)
    expect(heard).toEqual(['duplicate'])
    expect(host.open).toBe(false)
    expect(document.activeElement).toBe(trigger(host))
  })

  test('stays a sheet while it closes, so it leaves as one', async () => {
    const host = await opened()
    host.hide()
    await settle(host)
    expect(hasState(host, 'sheet')).toBe(true)
  })
})

describe('auto', () => {
  test('opens a sheet on a narrow window with a coarse pointer', async () => {
    windowIsPhone(true)
    const host = await opened('presentation="auto"')
    expect(hasState(host, 'sheet')).toBe(true)
  })

  test('opens a popover anywhere else, and decides again each time it opens', async () => {
    windowIsPhone(false)
    const host = await opened('presentation="auto"')
    expect(hasState(host, 'sheet')).toBe(false)
    expect(part(host, 'grip')?.hasAttribute('hidden')).toBe(true)
    host.hide()
    await settle(host)
    windowIsPhone(true)
    host.show()
    await settle(host)
    expect(hasState(host, 'sheet')).toBe(true)
  })
})

describe('popover', () => {
  test('the default draws no scrim and no grip, and opens against its trigger', async () => {
    const host = await opened('')
    expect(host.presentation).toBe('popover')
    expect(part(host, 'backdrop')).toBeNull()
    expect(part(host, 'grip')).toBeNull()
    expect(hasState(host, 'sheet')).toBe(false)
    expect(document.documentElement.style.overflow).toBe('')
  })
})

describe('without its entry', () => {
  /* The sheet is `menu/sheet`, so a menu that always opens as a popover
     carries none of it. A menu built where that entry was never imported has
     no sheet, which is what taking it away from this one stands in for. */
  test('`presentation` opens a popover, and a development build names the import', async () => {
    const warnings: string[] = []
    console.warn = (message: string) => warnings.push(message)
    const host = (await mount(
      `<helix-headless-menu presentation="sheet"><button slot="trigger">Edit</button>${ROWS}</helix-headless-menu>`,
    )) as Menu
    ;(host as unknown as { sheeter: unknown }).sheeter = undefined
    host.show()
    await settle(host)
    expect(part(host, 'backdrop')).toBeNull()
    expect(part(host, 'grip')).toBeNull()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    /* Up to twenty quiet periods in a page that is still loading, as the
       filter's spec waits. */
    const deadline = Date.now() + QUIET * 21
    while (warnings.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(warnings).toEqual([
      "<helix-headless-menu> has `presentation` and its entry is not imported, so it opens as a popover. Import '@fusion.dev/helix-headless/menu/sheet'.",
    ])
  }, 15_000)
})
