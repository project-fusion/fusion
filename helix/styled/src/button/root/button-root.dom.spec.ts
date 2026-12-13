import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, unweighted } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* The stylesheet the element adopts, as text. happy-dom resolves no cascade,
   so what can be held here is that a rule exists rather than that it applied. */
const sheet = (): string => {
  const declared = (customElements.get('helix-button') as unknown as { styles: unknown }).styles
  return unweighted(
    (Array.isArray(declared) ? declared : [declared])
      .flat(Number.POSITIVE_INFINITY)
      .map((one) => String((one as { cssText?: string }).cssText ?? ''))
      .join('\n'),
  )
}

/* Under reduced motion the base layer sets the duration scale to 0.01ms, so a
   crawl scaled from one turned the ring about eight thousand times a second. */
describe('the pending ring under reduced motion', () => {
  test('turns once in four seconds, on the crawl token, which the base layer leaves alone', () => {
    const turn =
      sheet()
        .split('@media (prefers-reduced-motion: reduce)')
        .slice(1)
        .find((block) => /^\s*\{\s*\[part="spinner"\]\s*\{/.test(block))
        ?.split('}')[0] ?? ''
    expect(turn).toContain('animation-duration: var(--_button-crawl)')
    expect(turn).not.toContain('--helix-duration')
    expect(sheet()).toContain('--_button-crawl: var(--helix-duration-crawl)')
  })
})

/* A status crosses components: `warning` on a tag and on the filter button that
   selects it are one color, or the color is decoration. A solid warning fill is
   the warning mark, as a solid warning Tag's is. */
describe('a button takes the status tones', () => {
  test('each with the fill, ink, and edge of its own token', () => {
    const declared = (customElements.get('helix-button') as unknown as { styles: unknown }).styles
    const sheet = (Array.isArray(declared) ? declared : [declared])
      .flat(Number.POSITIVE_INFINITY)
      .map((one) => String((one as { cssText?: string }).cssText ?? ''))
      .join('\n')
    for (const tone of ['info', 'success', 'warning']) {
      expect(sheet).toContain(`[tone="${tone}"]`)
      expect(sheet).toContain(
        tone === 'warning'
          ? '--_button-fill: var(--helix-color-warning-solid)'
          : `--helix-color-${tone}-surface`,
      )
    }
  })
})

/* `:disabled` on the host is what the style table reads, and a form's disabled
   fieldset sets it as the button's own `disabled` does. Since December 11,
   2026 a disabled button is drawn by its color, its label in
   `foreground-muted`, rather than faded whole. Only a browser resolves the
   cascade and a fieldset's hold on what it holds. */
const drawn = hasLayout() ? test : (): void => {}

describe('a disabled button', () => {
  const look = async (markup: string): Promise<{ color: string; opacity: string }> => {
    const holder = await mount(markup)
    const host = (
      holder.matches('helix-button') ? holder : holder.querySelector('helix-button')
    ) as HTMLElement & { updateComplete: Promise<unknown> }
    await host.updateComplete
    const { color, opacity } = getComputedStyle(part(host, 'button') as Element)
    return { color, opacity }
  }
  const muted = async (): Promise<string> =>
    getComputedStyle(
      await mount('<span style="color: var(--helix-color-foreground-muted)">Muted</span>'),
    ).color

  drawn('is drawn in the muted ink and whole, by its own `disabled`', async () => {
    const { color, opacity } = await look('<helix-button disabled>Save</helix-button>')
    expect(opacity).toBe('1')
    expect(color).toBe(await muted())
  })

  drawn('is drawn in the muted ink inside a disabled fieldset', async () => {
    const { color } = await look('<fieldset disabled><helix-button>Save</helix-button></fieldset>')
    expect(color).toBe(await muted())
  })

  drawn('keeps its own ink inside a fieldset that is not disabled', async () => {
    const { color, opacity } = await look('<fieldset><helix-button>Save</helix-button></fieldset>')
    expect(opacity).toBe('1')
    expect(color).not.toBe(await muted())
  })
})
