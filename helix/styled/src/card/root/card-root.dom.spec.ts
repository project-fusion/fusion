import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom, unweighted } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../text/index.js')
})

type Updatable = HTMLElement & { updateComplete: Promise<boolean> }

/** The color an element would have in the given ink, measured the same way. */
const ink = (token: string): string => {
  const probe = document.createElement('span')
  probe.style.color = `var(${token})`
  document.body.append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

describe('card body text', () => {
  if (hasLayout()) {
    test('a heading anywhere in the body keeps the heading ink, and the copy around it is muted', async () => {
      const host = await mount(
        `<helix-card><form><helix-text as="h3">Request access</helix-text><helix-text as="p">We answer within a day.</helix-text></form></helix-card>`,
      )
      const [heading, copy] = [...host.querySelectorAll('helix-text')] as Updatable[]
      await heading?.updateComplete
      expect(getComputedStyle(heading as Element).color).toBe(ink('--helix-color-foreground'))
      expect(getComputedStyle(copy as Element).color).toBe(ink('--helix-color-foreground-muted'))
    })

    test('a heading in a dark scope inside a light card takes the scope’s ink, not the card’s', async () => {
      const host = await mount(
        `<helix-card data-color-mode="light"><div data-color-mode="dark" style="color: var(--helix-color-foreground)"><helix-text as="h2">Contact</helix-text></div></helix-card>`,
      )
      const scope = host.querySelector('[data-color-mode="dark"]') as HTMLElement
      const heading = host.querySelector('helix-text') as Updatable
      await heading.updateComplete
      expect(getComputedStyle(heading).color).toBe(getComputedStyle(scope).color)
    })

    test('outside a card a heading still takes the color around it', async () => {
      const host = await mount(
        `<div style="color: rgb(255, 255, 255)"><helix-text as="h1">Maps that work</helix-text></div>`,
      )
      const heading = host.querySelector('helix-text') as Updatable
      await heading.updateComplete
      expect(getComputedStyle(heading).color).toBe('rgb(255, 255, 255)')
    })
  }
})

/* The lines that hold actions, and the one gap hook every space in the card
   follows. */
describe('card actions and gap', () => {
  const sheet = (): string => {
    const card = customElements.get('helix-card') as unknown as {
      elementStyles: Array<{ cssText: string }>
    }
    return unweighted(card.elementStyles.map((style) => style.cssText).join('\n'))
  }

  test('a line with actions lays its two ends out side by side', () => {
    expect(sheet()).toMatch(/\[part="header-row"\],\s*\[part="footer-row"\] \{[^}]*display: flex/)
    expect(sheet()).toMatch(
      /\[part="footer-row"\] slot\[name="footer-actions"\] \{[^}]*margin-inline-start: auto/,
    )
  })

  /* Two loose buttons in a footer stacked on two rows, and two controls in
     `footer-actions` each took `auto` and split the line (round 17). */
  test('several footer actions sit together in one row at the end', () => {
    expect(sheet()).toMatch(
      /:host\(:state\(has-footer\)\) slot\[name="footer"\] \{[^}]*display: flex[^}]*justify-content: flex-end/,
    )
    expect(sheet()).not.toMatch(
      /slot\[name="footer-actions"\]::slotted\(\*\) \{\s*margin-inline-start/,
    )
  })

  /* The body's muted ink, the heading ink, the leading and how a picture
     fills the media were fixed, so a card on a colored ground could not
     change them without reaching past the component. */
  test('the text, heading, leading and media fit are hooks on the values they had', () => {
    expect(sheet()).toContain('color: var(--card-color, var(--helix-color-foreground-muted))')
    expect(sheet()).toContain(
      '--_heading-ink: var(--card-heading-color, var(--helix-color-foreground))',
    )
    expect(sheet()).toMatch(
      /slot\[name="header"\]::slotted\(\*\) \{\s*color: var\(--_heading-ink\)/,
    )
    expect(sheet()).toContain('line-height: var(--card-line-height, var(--helix-leading-normal))')
    expect(sheet()).toContain('object-fit: var(--card-media-fit, cover)')
  })

  test('the gap is a hook that falls back to the field step, which moves with density', () => {
    expect(sheet()).toContain('--_card-gap: var(--card-gap, var(--helix-space-field))')
    expect(sheet()).toContain('gap: var(--_card-gap)')
  })

  if (hasLayout()) {
    test('header actions sit at the end of the header line', async () => {
      const card = (await mount(
        '<helix-card style="inline-size: 320px"><h3 slot="header">Storage</h3><button slot="header-actions">Menu</button>Body</helix-card>',
      )) as Updatable
      await card.updateComplete
      const heading = card.querySelector('h3') as Element
      const menu = card.querySelector('button') as Element
      expect(Math.round(menu.getBoundingClientRect().top)).toBeLessThan(
        Math.round(heading.getBoundingClientRect().bottom),
      )
      expect(menu.getBoundingClientRect().left).toBeGreaterThan(
        heading.getBoundingClientRect().left,
      )
    })
  }
})
