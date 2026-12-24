import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* Browser only: happy-dom resolves no cascade and loads no picture. */
const cascade = hasLayout() ? test : (): void => {}

const mounted = async (html: string): Promise<HTMLElement> => (await mount(html)) as HTMLElement

describe('styled price', () => {
  test('is the headless element under the styled tag', async () => {
    const price = await mounted(
      '<helix-price amount="28" currency="USD" locale="en-US"></helix-price>',
    )
    expect(part(price, 'amount')?.textContent).toBe('$28')
  })

  cascade('sets the price it was smaller and struck, on the line of the price it is', async () => {
    const price = await mounted(
      '<helix-price amount="28" compare-at="35" currency="USD" style="font-size: 20px"></helix-price>',
    )
    const amount = part(price, 'amount') as HTMLElement
    const compare = part(price, 'compare') as HTMLElement
    expect(getComputedStyle(amount).fontSize).toBe('20px')
    expect(getComputedStyle(amount).fontVariantNumeric).toContain('lining-nums')
    expect(getComputedStyle(compare).fontSize).toBe('17.5px')
    expect(getComputedStyle(compare).textDecorationLine).toBe('line-through')
    expect(compare.getBoundingClientRect().top).toBeLessThan(amount.getBoundingClientRect().bottom)
  })

  cascade('puts the terms under it, at their own size', async () => {
    const price = await mounted(
      '<helix-price amount="28" currency="USD" style="--price-size: 40px"><span slot="description">each</span></helix-price>',
    )
    const terms = price.querySelector('span') as HTMLElement
    const line = part(price, 'prices') as HTMLElement
    expect(terms.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      line.getBoundingClientRect().bottom,
    )
    expect(Number.parseFloat(getComputedStyle(terms).fontSize)).toBeLessThan(20)
  })
})
