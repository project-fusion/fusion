import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom } from '@fusion.dev/helix-testing/dom'

/* The legend, drawn by default: the first threshold, a swatch for each tone,
   and the last threshold with a plus, under the strip, so a reader can tell what a tone stands for.
   Round 19 of the style review found no reading could be recovered from either
   heatmap without one. Run with `bun run specs:browser heatmap` for the
   pictures; what is held here is what the element renders. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../spatial-heatmap/index.js')
})

const rows = [1, 3, 5, 8, 12]
  .map(
    (value, i) =>
      `<tr><th scope="row">Day ${i + 1}</th><td data-value="${value}">${value}</td></tr>`,
  )
  .join('')

const legendOf = async (tag: string, attributes: string): Promise<Element | null> => {
  const host = (await mount(
    `<div><table id="commits" data-hidden-visually><caption>Commits</caption><tbody>${rows}</tbody></table><${tag} for="commits" ${attributes}></${tag}></div>`,
  )) as HTMLElement
  const element = host.querySelector(tag) as HTMLElement & { updateComplete: Promise<unknown> }
  await element.updateComplete
  return element.shadowRoot?.querySelector('[part="legend"]') ?? null
}

describe('a heatmap legend', () => {
  for (const tag of ['helix-headless-heatmap', 'helix-headless-spatial-heatmap']) {
    test(`shows the first threshold, each tone in order and the last threshold, in ${tag}`, async () => {
      const legend = await legendOf(tag, 'thresholds="1 3 5 7 9" tones="1 2 3 4 5"')
      expect(legend).not.toBeNull()
      expect(legend?.getAttribute('aria-hidden')).toBe('true')
      expect(legend?.querySelector('[part="legend-low"]')?.textContent).toBe('1')
      expect(legend?.querySelector('[part="legend-high"]')?.textContent).toBe('9+')
      // Unstyled, the empty swatches collapse, and a space keeps 1 and 9+ apart.
      expect(legend?.textContent?.replace(/\s+/g, ' ').trim()).toBe('1 9+')
      const swatches = [...(legend?.querySelectorAll('[part="legend-swatch"]') ?? [])]
      expect(swatches.map((one) => one.getAttribute('data-tone'))).toEqual([
        '1',
        '2',
        '3',
        '4',
        '5',
      ])
      expect(swatches[0]?.getAttribute('style')).toContain('var(--heatmap-tone-1)')
    })

    test(`is left out under no-legend, in ${tag}`, async () => {
      expect(await legendOf(tag, 'no-legend thresholds="1 3 5 7 9" tones="1 2 3 4 5"')).toBeNull()
    })

    test(`is not drawn without thresholds, which leave nothing to show, in ${tag}`, async () => {
      expect(await legendOf(tag, 'tones="1 2 3 4 5"')).toBeNull()
    })
  }

  test('ends on the last threshold a tone takes, where there are more thresholds than tones', async () => {
    const legend = await legendOf(
      'helix-headless-heatmap',
      'thresholds="0 1 3 6" tones="muted info success"',
    )
    expect(legend?.querySelector('[part="legend-high"]')?.textContent).toBe('3+')
  })
})
