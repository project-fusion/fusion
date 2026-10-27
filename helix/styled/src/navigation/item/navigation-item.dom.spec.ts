import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, idle, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* The stylesheet a tag adopts, as text. happy-dom resolves no cascade, so what
   can be held here is that a rule exists rather than that it applied. The
   link, `current` and the select events are the base tier's and are tested
   there. */
const sheet = (tag: string): string => {
  const declared = (customElements.get(tag) as unknown as { styles: unknown }).styles
  return (Array.isArray(declared) ? declared : [declared])
    .flat(Number.POSITIVE_INFINITY)
    .map((one) => String((one as { cssText?: string }).cssText ?? ''))
    .join('\n')
    .replace(/\s+/g, ' ')
}

describe('navigation item', () => {
  test('reads the hooks the recipe reads for a link of your own', () => {
    for (const hook of [
      '--navigation-item-color',
      '--navigation-item-current-color',
      '--navigation-item-current-font-weight',
      '--navigation-item-font-size',
      '--navigation-item-font-weight',
      '--navigation-item-hover-background-color',
      '--navigation-item-hover-color',
      '--navigation-item-padding-inline',
      '--navigation-item-radius',
    ]) {
      expect(sheet('helix-navigation-item')).toMatch(new RegExp(`var\\(\\s*${hook},`))
    }
  })

  test('stands above the marker, and takes what the navigation says through private values', () => {
    const css = sheet('helix-navigation-item')
    expect(css).toContain('z-index: var(--helix-layer-raised)')
    expect(css).toContain('display: var(--_navigation-item-display, inline-flex)')
    expect(css).toContain('justify-content: var(--_navigation-item-justify, center)')
    const root = sheet('helix-navigation')
    expect(root).toContain('--_navigation-item-justify: start')
    expect(root).toContain('--_navigation-item-hover-surface: transparent')
  })

  test('draws a section above the current page with its words at full strength', () => {
    expect(rule(':host([current="true"]) [part="link"]')).toContain(
      '--navigation-item-current-color',
    )
  })

  if (hasLayout()) {
    /* The item and a link of your own, in one bar, draw alike. */
    test('in a browser, stands in a bar as a link of your own stands', async () => {
      const nav = await mount(`<helix-navigation label="Sections">
        <helix-navigation-item current="page" href="#one">Overview</helix-navigation-item>
        <a aria-current="page" href="#two">Overview</a>
      </helix-navigation>`)
      await idle()
      const item = nav.querySelector('helix-navigation-item') as HTMLElement
      const own = nav.querySelector('a') as HTMLElement
      const drawn = getComputedStyle(part(item, 'link') as HTMLElement)
      const mine = getComputedStyle(own)
      expect(item.getBoundingClientRect().height).toBe(own.getBoundingClientRect().height)
      expect(item.getBoundingClientRect().width).toBe(own.getBoundingClientRect().width)
      expect(drawn.fontSize).toBe(mine.fontSize)
      expect(drawn.fontWeight).toBe(mine.fontWeight)
      expect(drawn.color).toBe(mine.color)
    })

    test('in a browser, draws a section above the current page as a link of your own draws it', async () => {
      const nav = await mount(`<helix-navigation label="Sections">
        <helix-navigation-item current="true" href="#one">Projects</helix-navigation-item>
        <a aria-current="true" href="#two">Projects</a>
        <helix-navigation-item href="#three">Activity</helix-navigation-item>
      </helix-navigation>`)
      await idle()
      const [above, other] = [...nav.querySelectorAll('helix-navigation-item')] as HTMLElement[]
      const own = nav.querySelector('a') as HTMLElement
      const drawn = getComputedStyle(part(above as HTMLElement, 'link') as HTMLElement).color
      expect(drawn).toBe(getComputedStyle(own).color)
      expect(drawn).not.toBe(
        getComputedStyle(part(other as HTMLElement, 'link') as HTMLElement).color,
      )
    })

    test('in a browser, fills a column and reads from its start', async () => {
      const nav = await mount(`<helix-navigation label="Sections" orientation="vertical"
        style="inline-size: 12rem">
        <helix-navigation-item href="#one">One</helix-navigation-item>
        <helix-navigation-item current="page" href="#two">Two</helix-navigation-item>
      </helix-navigation>`)
      await idle()
      const item = nav.querySelector('helix-navigation-item') as HTMLElement
      const column = (part(nav, 'nav') as HTMLElement).getBoundingClientRect()
      expect(Math.round(item.getBoundingClientRect().width)).toBe(Math.round(column.width))
      expect(getComputedStyle(part(item, 'link') as HTMLElement).justifyContent).toBe('start')
    })
  }
})
