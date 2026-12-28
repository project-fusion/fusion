import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

/* What a price says, and when it says two. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const price = async (attributes: string): Promise<HTMLElement> =>
  (await mount(`<helix-headless-price ${attributes}></helix-headless-price>`)) as HTMLElement

const text = (host: HTMLElement, name: string): string | undefined =>
  part(host, name)?.textContent?.replace(/\s+/g, ' ').trim()

describe('price', () => {
  test('is written as the locale writes its currency, with no decimals on a whole amount', async () => {
    expect(text(await price('amount="3080" currency="USD" locale="en-US"'), 'amount')).toBe(
      '$3,080',
    )
    expect(text(await price('amount="19.5" currency="USD" locale="en-US"'), 'amount')).toBe(
      '$19.50',
    )
    expect(text(await price('amount="35" currency="EUR" locale="de-DE"'), 'amount')).toBe('35 €')
  })

  test('takes further options, which win', async () => {
    const host = await price(
      `amount="35" currency="USD" locale="en-US" format-options='{"trailingZeroDisplay":"auto"}'`,
    )
    expect(text(host, 'amount')).toBe('$35.00')
  })

  test('is a plain number with no currency, or with one that is no code', async () => {
    expect(text(await price('amount="35" locale="en-US"'), 'amount')).toBe('35')
    expect(text(await price('amount="35" currency="dollars" locale="en-US"'), 'amount')).toBe('35')
  })

  test('shows what it was struck through, and names both for a reader who does not see the line', async () => {
    const host = await price('amount="28" compare-at="35" currency="USD" locale="en-US"')
    expect(part(host, 'compare')?.localName).toBe('del')
    expect(text(host, 'prices')).toBe('Sale price: $28 Regular price: $35')
  })

  test('shows one price where the other is the same or lower, and says no more than it', async () => {
    for (const was of ['28', '20']) {
      const host = await price(`amount="28" compare-at="${was}" currency="USD" locale="en-US"`)
      expect(text(host, 'prices')).toBe('$28')
    }
  })

  test('a free thing has a price, and one with no amount draws only its terms', async () => {
    expect(text(await price('amount="0" currency="USD" locale="en-US"'), 'amount')).toBe('$0')
    const host = await price('currency="USD"')
    expect(part(host, 'prices')).toBeNull()
    expect(part(host, 'description')).not.toBeNull()
  })
})

describe('a price that is missing or the same', () => {
  const said = async (amount: unknown, compareAt?: unknown): Promise<string> => {
    const price = (await mount(
      '<helix-headless-price currency="USD" locale="en-US"></helix-headless-price>',
    )) as HTMLElement & { updateComplete: Promise<unknown> }
    Object.assign(price, { amount, compareAt })
    await price.updateComplete
    return price.shadowRoot?.textContent?.trim() ?? ''
  }

  test('draws nothing for null or NaN, and never $0', async () => {
    expect(await said(null)).toBe('')
    expect(await said(Number.NaN)).toBe('')
    expect(await said(null, 35)).toBe('')
    expect(await said(0)).toBe('$0')
  })

  test('is no sale where both are written the same', async () => {
    expect(await said(19.999, 20)).toBe('$20')
    expect(await said(35, null)).toBe('$35')
  })
})
