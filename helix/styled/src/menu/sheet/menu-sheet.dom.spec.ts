import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  hasState,
  mount,
  part,
  registerDom,
  settle,
  type Updatable,
} from '@fusion.dev/helix-testing/dom'
import type { CSSResult } from 'lit'

/* Imported after registration, as every element is, so Lit reads the DOM the
   specs run in. The sheet is an entry of its own, beside the menu's. */
let styles: CSSResult
beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('./index.js')
  ;({ styles } = await import('./menu-sheet.css.js'))
})

type Menu = Updatable & { presentation: string; show(): void }

const menu = async (attributes: string): Promise<Menu> => {
  const host = (await mount(`<helix-menu ${attributes}>
    <button slot="trigger">Document</button>
    <helix-menu-item value="rename">Rename</helix-menu-item>
    <helix-menu-item value="delete">Delete</helix-menu-item>
  </helix-menu>`)) as Menu
  host.show()
  await settle(host)
  return host
}

/* Whether the menu holds the sheet the entry hands it. happy-dom resolves no
   cascade, so what can be held here is that the sheet is there and what it
   draws. */
const adopted = (host: HTMLElement): boolean =>
  (host.shadowRoot?.adoptedStyleSheets ?? []).includes(styles.styleSheet as CSSStyleSheet)

describe('a styled menu that opens as a sheet', () => {
  test('opens as a sheet and adopts the sheet that draws it', async () => {
    const host = await menu('presentation="sheet"')
    expect(hasState(host, 'sheet')).toBe(true)
    expect(part(host, 'backdrop')).not.toBeNull()
    expect(adopted(host)).toBe(true)
    expect(styles.cssText).toContain(':state(sheet)')
  })

  test('gives the sheet back as it goes back to a popover, and a popover menu holds none', async () => {
    const host = await menu('presentation="auto"')
    host.presentation = 'popover'
    await settle(host)
    expect(part(host, 'backdrop')).toBeNull()
    expect(adopted(host)).toBe(false)
    expect(adopted(await menu(''))).toBe(false)
  })

  test('handles reduced motion in its own sheet, which the base layer cannot reach', () => {
    expect(styles.cssText).toContain('prefers-reduced-motion: reduce')
  })
})
