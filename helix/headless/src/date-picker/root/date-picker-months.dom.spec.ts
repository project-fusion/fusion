import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Calendar = HTMLElement & {
  month: string
  renderRoot: ShadowRoot
  showChosen(): void
  updateComplete: Promise<unknown>
  value: string
}

const calendar = async (attributes: string): Promise<Calendar> => {
  const host = (await mount(
    `<helix-headless-date-picker label="L" locale="en-US" ${attributes}></helix-headless-date-picker>`,
  )) as Calendar
  await settle(host)
  return host
}

const cell = (host: Calendar, label: string): HTMLElement => {
  const found = [
    ...host.renderRoot.querySelectorAll<HTMLElement>('[part~="cell"]:not([data-outside])'),
  ].find((one) => one.getAttribute('aria-label')?.includes(label))
  if (!found) {
    throw new Error(`${label} is not on show`)
  }
  return found
}

const press = async (host: Calendar, label: string): Promise<void> => {
  cell(host, label).click()
  await settle(host)
}

/** Presses a key from the tab stop, where focus is. */
const key = async (host: Calendar, name: string): Promise<void> => {
  host.renderRoot
    .querySelector('[part~="cell"][tabindex="0"]')
    ?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: name }),
    )
  await settle(host)
}

const stops = (host: Calendar): Array<string | null> =>
  [...host.renderRoot.querySelectorAll('[part~="cell"][tabindex="0"]')].map((one) =>
    one.getAttribute('aria-label'),
  )

/* A press in the second month made it the first, left focus on a cell that had
   become another month's day, and every key from there was ignored. */
describe('the second of two months', () => {
  test('keeps its place when a day in it is chosen, and holds the tab stop', async () => {
    const host = await calendar('months="2" value="2026-01-05"')
    await press(host, 'February 10, 2026')
    expect(host.value).toBe('2026-02-10')
    expect(host.month).toBe('2026-01')
    expect(stops(host)).toEqual(['Tuesday, February 10, 2026'])
  })

  test('answers the keys', async () => {
    const host = await calendar('months="2" value="2026-01-05"')
    await press(host, 'February 10, 2026')
    await key(host, 'ArrowRight')
    expect(stops(host)).toEqual(['Wednesday, February 11, 2026'])
    await key(host, 'Enter')
    expect(host.value).toBe('2026-02-11')
    expect(host.month).toBe('2026-01')
  })

  test('is reached by the keys without paging, and paged past by one month', async () => {
    const host = await calendar('months="2" value="2026-01-31"')
    await key(host, 'ArrowRight')
    expect(stops(host)).toEqual(['Sunday, February 1, 2026'])
    expect(host.month).toBe('2026-01')
    await key(host, 'PageDown')
    expect(stops(host)).toEqual(['Sunday, March 1, 2026'])
    expect(host.month).toBe('2026-02')
  })

  test('takes the end of a range', async () => {
    const host = await calendar('months="2" mode="range" default-month="2026-01"')
    await press(host, 'January 20, 2026')
    await press(host, 'February 3, 2026')
    expect(host.value).toBe('2026-01-20,2026-02-03')
    await key(host, 'ArrowDown')
    expect(stops(host)).toEqual(['Tuesday, February 10, 2026'])
  })

  test('gives way to a value from outside, and to opening again', async () => {
    const host = await calendar('months="2" value="2026-01-05"')
    await press(host, 'February 10, 2026')
    host.showChosen()
    await settle(host)
    expect(host.month).toBe('2026-02')
    await press(host, 'March 10, 2026')
    expect(host.month).toBe('2026-02')
    host.value = '2026-08-04'
    await settle(host)
    expect(host.month).toBe('2026-08')
  })
})
