import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { QUIET } from '@fusion.dev/helix-core/audits/children'
import {
  hasLayout,
  hasState,
  mount,
  part,
  registerDom,
  settle,
} from '@fusion.dev/helix-testing/dom'

/* happy-dom before the element, for the reason the root's own spec gives. The
   sheet is an entry of its own, imported beside the select's. */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../option/index.js')
  await import('./index.js')
})

const warn = console.warn
const matchMediaWas = globalThis.matchMedia
afterEach(() => {
  console.warn = warn
  globalThis.matchMedia = matchMediaWas
  document.documentElement.style.overflow = ''
})

type Select = HTMLElement & {
  open: boolean
  presentation: string
  updateComplete: Promise<boolean>
  value: string
}

const OPTIONS = `<helix-headless-option value="apple">Apple</helix-headless-option>
  <helix-headless-option value="pear">Pear</helix-headless-option>
  <helix-headless-option value="plum">Plum</helix-headless-option>`

/** A select with these attributes, opened from its trigger. */
const opened = async (attributes = 'presentation="sheet"'): Promise<Select> => {
  const host = (await mount(
    `<helix-headless-select label="Fruit" name="fruit" ${attributes}>${OPTIONS}</helix-headless-select>`,
  )) as Select
  await settle(host)
  trigger(host).click()
  await settle(host)
  return host
}

const trigger = (host: Select): HTMLElement => part(host, 'trigger') as HTMLElement

/* A press on an option crosses a slot, which happy-dom does not carry an
   event through, so choosing with a pointer runs in a browser only, as in the
   select's own spec. */
const pointer = hasLayout() ? test : (): void => {}

/** Escape in the open list. */
const pressEscape = async (host: Select): Promise<void> => {
  ;(part(host, 'listbox') as HTMLElement).dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'Escape' }),
  )
  await settle(host)
}

/** Presses an option's row, as a finger does. */
const press = async (host: Select, value: string): Promise<void> => {
  const option = host.querySelector(`helix-headless-option[value="${value}"]`) as HTMLElement & {
    updateComplete: Promise<boolean>
  }
  await option.updateComplete
  const row = option.shadowRoot?.querySelector<HTMLElement>('[part~="item"]')
  if (!row) {
    throw new Error('the option renders no row, so there is nothing to press')
  }
  row.click()
  await settle(host)
  await new Promise((done) => setTimeout(done, 20))
}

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
  test('`sheet` opens the same list as a sheet, over a backdrop, with a grip', async () => {
    const host = await opened()
    expect(host.open).toBe(true)
    expect(hasState(host, 'sheet')).toBe(true)
    expect(part(host, 'backdrop')?.getAttribute('popover')).toBe('manual')
    expect(part(host, 'grip')?.hasAttribute('hidden')).toBe(false)
    expect(trigger(host).getAttribute('aria-haspopup')).toBe('listbox')
    /* Pinned by its stylesheet, so nothing places it against the trigger. */
    const surface = part(host, 'surface') as HTMLElement
    expect(surface.hasAttribute('data-placement')).toBe(false)
    expect(surface.style.translate).toBe('')
  })

  test('holds the page still while it is open, and lets go as it closes', async () => {
    const host = await opened()
    expect(document.documentElement.style.overflow).toBe('hidden')
    await pressEscape(host)
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('opens as a sheet over `position="item-aligned"`, which does not apply to it', async () => {
    const host = await opened('presentation="sheet" position="item-aligned"')
    expect(hasState(host, 'sheet')).toBe(true)
    expect((part(host, 'surface') as HTMLElement).style.getPropertyValue('top')).toBe('')
  })
})

describe('closing it', () => {
  test('Escape closes it and gives focus back to the trigger', async () => {
    const host = await opened()
    await pressEscape(host)
    expect(host.open).toBe(false)
    expect(host.shadowRoot?.activeElement).toBe(trigger(host))
  })

  pointer('choosing an option closes it and gives focus back to the trigger', async () => {
    const host = await opened()
    await press(host, 'pear')
    expect(host.value).toBe('pear')
    expect(host.open).toBe(false)
    expect(host.shadowRoot?.activeElement).toBe(trigger(host))
  })

  test('a press on the backdrop closes it and gives focus back to the trigger', async () => {
    const host = await opened()
    const backdrop = part(host, 'backdrop') as HTMLElement
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    backdrop.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    backdrop.click()
    await settle(host)
    expect(host.open).toBe(false)
    expect(host.shadowRoot?.activeElement).toBe(trigger(host))
    expect(host.value).toBe('')
  })

  test('a press going down on the backdrop leaves it open for the backdrop to close', async () => {
    /* A press outside closes a popover as it goes down. The backdrop's press
       is the backdrop's: closing on the way down took the backdrop away, and
       the press landed on whatever was under it. */
    const host = await opened()
    const backdrop = part(host, 'backdrop') as HTMLElement
    backdrop.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerType: 'touch' }),
    )
    await settle(host)
    expect(host.open).toBe(true)
  })

  test('stays a sheet while it closes, so it leaves as one', async () => {
    const host = await opened()
    await pressEscape(host)
    expect(hasState(host, 'sheet')).toBe(true)
  })
})

describe('auto', () => {
  test('opens a sheet on a narrow window with a coarse pointer, and a popover elsewhere', async () => {
    windowIsPhone(true)
    expect(hasState(await opened('presentation="auto"'), 'sheet')).toBe(true)
    windowIsPhone(false)
    const wide = await opened('presentation="auto"')
    expect(hasState(wide, 'sheet')).toBe(false)
    expect(part(wide, 'grip')?.hasAttribute('hidden')).toBe(true)
  })
})

describe('popover', () => {
  test('the default draws no backdrop and no grip', async () => {
    const host = await opened('')
    expect(host.presentation).toBe('popover')
    expect(part(host, 'backdrop')).toBeNull()
    expect(part(host, 'grip')).toBeNull()
    expect(hasState(host, 'sheet')).toBe(false)
  })
})

describe('without its entry', () => {
  /* The sheet is `select/sheet`, so a select whose list always opens as a
     popover carries none of it. A select built where that entry was never
     imported has no sheet, which is what taking it away from this one stands
     in for. */
  test('`presentation` opens a popover, and a development build names the import', async () => {
    const warnings: string[] = []
    console.warn = (message: string) => warnings.push(message)
    const host = (await mount(
      `<helix-headless-select label="Fruit" presentation="sheet">${OPTIONS}</helix-headless-select>`,
    )) as Select & { requestUpdate(): void }
    ;(host as unknown as { sheeter: unknown }).sheeter = undefined
    host.requestUpdate()
    await settle(host)
    expect(part(host, 'backdrop')).toBeNull()
    expect(part(host, 'grip')).toBeNull()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const deadline = Date.now() + QUIET * 21
    while (warnings.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(warnings).toEqual([
      "<helix-headless-select> has `presentation` and its entry is not imported, so its list opens as a popover. Import '@fusion.dev/helix-headless/select/sheet'.",
    ])
  }, 15_000)
})
