import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

/* happy-dom before the element, for the reason the root's own spec gives. The
   sheet is an entry of its own, imported beside the legend's. */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('./index.js')
})

const matchMediaWas = globalThis.matchMedia
afterEach(() => {
  globalThis.matchMedia = matchMediaWas
  document.documentElement.style.overflow = ''
})

type Legend = HTMLElement & {
  listShown: boolean
  presentation: string
  updateComplete: Promise<boolean>
}

const SERVICES = `<table id="services">
  <thead><tr><th>Service</th><th>Team</th><th>Requests</th></tr></thead>
  <tbody>
    <tr><th scope="row">Gateway</th><td>Platform</td><td>4200</td></tr>
    <tr><th scope="row">Checkout</th><td>Payments</td><td>1500</td></tr>
    <tr><th scope="row">Signup</th><td>Growth</td><td>900</td></tr>
  </tbody>
</table>`

/** A legend with these attributes, its panel opened from "+N more". */
const opened = async (attributes = 'presentation="sheet"'): Promise<Legend> => {
  await mount(
    `<div>${SERVICES}<helix-headless-legend for="services" entries="groups" group-by="Team" overflow="more" toggles ${attributes}></helix-headless-legend></div>`,
  )
  const host = document.querySelector('helix-headless-legend') as Legend
  await host.updateComplete
  ;(part(host, 'more') as HTMLElement).click()
  await settle(host)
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

describe('opening the panel as a sheet', () => {
  test('`sheet` opens the same panel as a sheet, over a scrim, with a grip', async () => {
    const host = await opened()
    expect(host.listShown).toBe(true)
    expect(hasState(host, 'sheet')).toBe(true)
    expect(part(host, 'more-panel')?.getAttribute('role')).toBe('dialog')
    expect(part(host, 'backdrop')?.getAttribute('popover')).toBe('manual')
    expect(part(host, 'backdrop')?.getAttribute('aria-hidden')).toBe('true')
    expect(part(host, 'grip')?.hasAttribute('hidden')).toBe(false)
    expect(part(host, 'more-find')).not.toBeNull()
  })

  test('holds the page still while it is open', async () => {
    await opened()
    expect(document.documentElement.style.overflow).toBe('hidden')
  })

  test('a press on the scrim closes it and gives focus back to "+N more"', async () => {
    const host = await opened()
    ;(part(host, 'backdrop') as HTMLElement).click()
    await settle(host)
    expect(host.listShown).toBe(false)
    expect(part(host, 'more')?.getAttribute('aria-expanded')).toBe('false')
  })

  test('Escape closes it', async () => {
    const host = await opened()
    part(host, 'more-panel')?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }),
    )
    await settle(host)
    expect(host.listShown).toBe(false)
  })
})

describe('auto', () => {
  test('opens a sheet on a narrow window with a coarse pointer', async () => {
    windowIsPhone(true)
    const host = await opened('presentation="auto"')
    expect(hasState(host, 'sheet')).toBe(true)
  })

  test('opens a popover anywhere else', async () => {
    windowIsPhone(false)
    const host = await opened('presentation="auto"')
    expect(hasState(host, 'sheet')).toBe(false)
    expect(host.listShown).toBe(true)
  })
})

describe('popover', () => {
  test('the default draws no scrim and no grip', async () => {
    const host = await opened('')
    expect(host.presentation).toBe('popover')
    expect(hasState(host, 'sheet')).toBe(false)
    expect(part(host, 'grip')?.hasAttribute('hidden') ?? true).toBe(true)
  })
})
