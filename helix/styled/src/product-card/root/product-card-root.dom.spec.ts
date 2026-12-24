import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../image/index.js')
})

/* Browser only: happy-dom resolves no cascade and loads no picture. */
const cascade = hasLayout() ? test : (): void => {}

const mounted = async (html: string): Promise<HTMLElement> => (await mount(html)) as HTMLElement

/** A picture of a size, which every browser reads from the file itself. */
const picture = (width: number, height: number): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path d="M0 0h9v9H0z"/></svg>`,
  )}`

/** Waits for the fit to be what is expected, since a picture arrives in its own time. */
const fits = async (read: () => string, fit: string): Promise<void> => {
  for (let tries = 0; tries < 50 && read() !== fit; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  expect(read()).toBe(fit)
}

const card = (inside: string, attributes = ''): Promise<HTMLElement> =>
  mounted(
    `<helix-product-card href="#tee" label="Map Tee" style="inline-size: 200px" ${attributes}>${inside}2 colors</helix-product-card>`,
  )

describe('styled product card', () => {
  test('is the headless element under the styled tag', async () => {
    expect(part(await card(''), 'link')?.textContent?.trim()).toBe('Map Tee')
  })

  cascade('fills a square tile with a tall photo and keeps a wide one whole', async () => {
    for (const [width, height, fit] of [
      [60, 90, 'cover'],
      [90, 60, 'contain'],
    ] as const) {
      const host = await card(`<img alt="" slot="media" src="${picture(width, height)}">`)
      const photo = host.querySelector('img') as HTMLElement
      await fits(() => getComputedStyle(photo).objectFit, fit)
      const box = photo.getBoundingClientRect()
      expect([Math.round(box.width), Math.round(box.height)]).toEqual([200, 200])
    }
  })

  cascade('fits an Image the same way', async () => {
    const host = await card(
      `<helix-image alt="" slot="media" src="${picture(60, 90)}"></helix-image>`,
    )
    const image = host.querySelector('helix-image') as HTMLElement
    await fits(() => getComputedStyle(part(image, 'image') as HTMLElement).objectFit, 'cover')
    expect(Math.round(image.getBoundingClientRect().height)).toBe(200)
  })

  cascade('keeps the tile white in a dark theme', async () => {
    const page = await mounted(
      `<div data-theme="dark"><helix-product-card label="Map Tee"></helix-product-card></div>`,
    )
    const host = page.querySelector('helix-product-card') as HTMLElement
    expect(getComputedStyle(part(host, 'tile') as HTMLElement).backgroundColor).toBe(
      'rgb(255, 255, 255)',
    )
  })

  cascade('is pressed anywhere, its photo and its options included', async () => {
    const host = await card(`<img alt="" slot="media" src="${picture(90, 60)}">`)
    const { bottom, left, top } = host.getBoundingClientRect()
    for (const y of [top + 20, bottom - 4]) {
      const hit = host.shadowRoot?.elementFromPoint(left + 20, y)
      expect(hit?.getAttribute('part')).toBe('link')
    }
  })
})
