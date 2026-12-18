import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

/* **A theme that holds the parts of a surface apart by space draws no rule**
   (the owner, December 18, 2026: menus and Room Details drew their dividers
   under a theme that separates by fill). At `--helix-border-separator: 0` the
   line has no thickness and the space around it stays. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

afterEach(() => {
  document.documentElement.style.removeProperty('--helix-border-separator')
})

type Divider = HTMLElement & { updateComplete: Promise<unknown> }

/** The line's drawn thickness, across its block axis. */
async function thickness(): Promise<number> {
  const divider = (await mount('<helix-divider></helix-divider>')) as Divider
  await divider.updateComplete
  const line = divider.shadowRoot?.querySelector('[part="line"]')
  return line?.getBoundingClientRect().height ?? Number.NaN
}

describe('a divider under the separator policy', () => {
  /* A computed length that comes through a custom property is the browser's: happy-dom answers none. */
  test.skipIf(!hasLayout())('draws a hairline by default', async () => {
    expect(await thickness()).toBe(1)
  })

  test.skipIf(!hasLayout())(
    'draws no line under a theme that sets the separator to zero',
    async () => {
      document.documentElement.style.setProperty('--helix-border-separator', '0px')
      expect(await thickness()).toBe(0)
    },
  )
})
