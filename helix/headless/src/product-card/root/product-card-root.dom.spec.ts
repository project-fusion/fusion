import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

/* One link named by the product, and a photo fitted by its shape. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const card = async (attributes = '', inside = '<img slot="media" alt="">'): Promise<HTMLElement> =>
  (await mount(
    `<helix-headless-product-card label="Map Tee" ${attributes}>${inside}</helix-headless-product-card>`,
  )) as HTMLElement

/** Says a photo of this size has arrived, as the browser does: without bubbling. */
const arrive = async (host: HTMLElement, width: number, height: number): Promise<void> => {
  const photo = host.querySelector('[slot="media"]') as HTMLElement
  Object.defineProperty(photo, 'naturalWidth', { configurable: true, value: width })
  Object.defineProperty(photo, 'naturalHeight', { configurable: true, value: height })
  photo.dispatchEvent(new Event('load'))
  await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
}

describe('product card', () => {
  test('is one link, named by the product alone', async () => {
    const host = await card('href="/map-tee"', '2 colors')
    const link = part(host, 'link')
    expect(link?.getAttribute('href')).toBe('/map-tee')
    expect(link?.textContent?.trim()).toBe('Map Tee')
    expect(link?.querySelector('slot:not([name="label"])')).toBeNull()
    expect(host.shadowRoot?.querySelectorAll('a')).toHaveLength(1)
  })

  test('is the name alone with nowhere to go', async () => {
    const host = await card()
    expect(part(host, 'link')).toBeNull()
    expect(part(host, 'label')?.textContent?.trim()).toBe('Map Tee')
  })

  test('a tall photo fills its tile, and any other stays whole', async () => {
    const host = await card()
    await arrive(host, 600, 750)
    expect(hasState(host, 'fills')).toBe(true)
    await arrive(host, 1000, 760)
    expect(hasState(host, 'fills')).toBe(false)
    await arrive(host, 800, 800)
    expect(hasState(host, 'fills')).toBe(false)
  })

  test('`fit` wins over the shape', async () => {
    const whole = await card('fit="contain"')
    await arrive(whole, 600, 750)
    expect(hasState(whole, 'fills')).toBe(false)
    expect(hasState(await card('fit="cover"'), 'fills')).toBe(true)
  })
})
