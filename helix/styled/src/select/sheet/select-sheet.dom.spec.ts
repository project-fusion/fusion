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
   specs run in. The sheet is an entry of its own, beside the select's. */
let styles: CSSResult
let shared: CSSResult
beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../option/index.js')
  await import('./index.js')
  ;({ styles } = await import('./select-sheet.css.js'))
  ;({ styles: shared } = await import('../../shared/sheet/sheet.css.js'))
})

type Select = Updatable & { open: boolean; presentation: string }

/* Closed: the adoption follows `presentation`, and opening is the headless
   spec's to hold. happy-dom overflows its stack resolving the styled list's
   custom properties while focus moves into a panel nothing placed, which
   `position="item-aligned"` does in the same way, so an open styled list is
   read in a browser. */
const select = async (attributes: string): Promise<Select> => {
  const host = (await mount(`<helix-select label="Fruit" ${attributes}>
    <helix-option value="apple">Apple</helix-option>
    <helix-option value="pear">Pear</helix-option>
  </helix-select>`)) as Select
  await settle(host)
  return host
}

/* Whether the select holds the stylesheets the entry hands it. happy-dom
   resolves no cascade, so what can be held here is that they are there and
   what they draw. */
const holds = (host: HTMLElement, one: CSSResult): boolean =>
  (host.shadowRoot?.adoptedStyleSheets ?? []).includes(one.styleSheet as CSSStyleSheet)

describe('a styled select whose list opens as a sheet', () => {
  test('adopts the stylesheets that draw the sheet, and draws its backdrop', async () => {
    const host = await select('presentation="sheet"')
    expect(hasState(host, 'sheet')).toBe(false)
    expect(part(host, 'backdrop')).not.toBeNull()
    expect(holds(host, shared) && holds(host, styles)).toBe(true)
    expect(styles.cssText).toContain('--select-scrim-color')
  })

  test('gives them back as it goes back to a popover, and a popover select holds none', async () => {
    const host = await select('presentation="auto"')
    host.presentation = 'popover'
    await settle(host)
    expect(part(host, 'backdrop')).toBeNull()
    expect(holds(host, shared) || holds(host, styles)).toBe(false)
    const plain = await select('')
    expect(holds(plain, shared) || holds(plain, styles)).toBe(false)
  })
})
