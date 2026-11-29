import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { QUIET } from '@fusion.dev/helix-core/audits/children'
import { hasState, mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

/* happy-dom before the element, for the reason the root's own spec gives. The
   sheet is an entry of its own, imported beside the combobox's. */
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

type Combobox = HTMLElement & {
  open: boolean
  presentation: string
  updateComplete: Promise<boolean>
  value: string
}

const OPTIONS = `<helix-headless-option value="rs">Rust</helix-headless-option>
  <helix-headless-option value="rb">Ruby</helix-headless-option>
  <helix-headless-option value="go">Go</helix-headless-option>`

const control = (host: Combobox): HTMLInputElement => part(host, 'control') as HTMLInputElement

/** Types into the field the way a reader does: the value, then `input`. */
const type = async (host: Combobox, text: string): Promise<void> => {
  const field = control(host)
  field.focus()
  field.value = text
  field.dispatchEvent(
    new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }),
  )
  await settle(host)
}

const press = async (host: Combobox, key: string): Promise<void> => {
  control(host).dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
  )
  await settle(host)
}

/** A combobox with these attributes, its list opened by typing. */
const opened = async (attributes = 'presentation="sheet"'): Promise<Combobox> => {
  const host = (await mount(
    `<helix-headless-combobox label="Language" name="language" ${attributes}>${OPTIONS}</helix-headless-combobox>`,
  )) as Combobox
  await settle(host)
  await type(host, 'r')
  return host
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
    expect(control(host).getAttribute('role')).toBe('combobox')
    expect(control(host).getAttribute('aria-expanded')).toBe('true')
    const surface = part(host, 'surface') as HTMLElement
    expect(surface.hasAttribute('data-placement')).toBe(false)
  })

  test('keeps focus in the field, so the keyboard stays up', async () => {
    const host = await opened()
    expect(host.shadowRoot?.activeElement).toBe(control(host))
  })

  test('holds the page still while it is open, and lets go as it closes', async () => {
    const host = await opened()
    expect(document.documentElement.style.overflow).toBe('hidden')
    await press(host, 'Escape')
    expect(document.documentElement.style.overflow).toBe('')
  })
})

describe('closing it', () => {
  test('choosing an option closes it, with focus still in the field', async () => {
    const host = await opened()
    await type(host, 'go')
    await press(host, 'Enter')
    expect(host.value).toBe('go')
    expect(host.open).toBe(false)
    expect(host.shadowRoot?.activeElement).toBe(control(host))
  })

  test('a press on the backdrop closes it, with focus still in the field', async () => {
    const host = await opened()
    const backdrop = part(host, 'backdrop') as HTMLElement
    backdrop.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerType: 'touch' }),
    )
    await settle(host)
    expect(host.open).toBe(true)
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    backdrop.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    backdrop.click()
    await settle(host)
    expect(host.open).toBe(false)
    expect(host.shadowRoot?.activeElement).toBe(control(host))
  })

  test('stays a sheet while it closes, so it leaves as one', async () => {
    const host = await opened()
    await press(host, 'Escape')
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
  /* The sheet is `combobox/sheet`, so a combobox whose list always opens as a
     popover carries none of it. A combobox built where that entry was never
     imported has no sheet, which is what taking it away from this one stands
     in for. */
  test('`presentation` opens a popover, and a development build names the import', async () => {
    const warnings: string[] = []
    console.warn = (message: string) => warnings.push(message)
    const host = (await mount(
      `<helix-headless-combobox label="Language" presentation="sheet">${OPTIONS}</helix-headless-combobox>`,
    )) as Combobox & { requestUpdate(): void }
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
      "<helix-headless-combobox> has `presentation` and its entry is not imported, so its list opens as a popover. Import '@fusion.dev/helix-headless/combobox/sheet'.",
    ])
  }, 15_000)
})
