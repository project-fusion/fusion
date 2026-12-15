import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'
import type { CSSResult } from 'lit'

/* Imported after registration, as every element is, so Lit reads the DOM the
   specs run in. The sheet is an entry of its own, beside the legend's. */
let styles: CSSResult
let shared: CSSResult
beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('./index.js')
  ;({ styles } = await import('./legend-sheet.css.js'))
  ;({ styles: shared } = await import('../../shared/sheet/sheet.css.js'))
})

const TABLE = `<table id="teams">
  <thead><tr><th>Service</th><th>Team</th></tr></thead>
  <tbody>
    <tr><th scope="row">Gateway</th><td>Platform</td></tr>
    <tr><th scope="row">Checkout</th><td>Payments</td></tr>
  </tbody>
</table>`

/** A styled legend with these attributes, its panel opened from "+N more". */
const legend = async (attributes: string): Promise<HTMLElement> => {
  await mount(
    `<div>${TABLE}<helix-legend for="teams" entries="groups" group-by="Team" overflow="more" ${attributes}></helix-legend></div>`,
  )
  const host = document.querySelector('helix-legend') as HTMLElement
  await settle(host)
  ;(part(host, 'more') as HTMLElement).click()
  await settle(host)
  return host
}

/* Whether the legend holds the sheet the entry hands it. happy-dom resolves no
   cascade, so what can be held here is that the sheet is there and what it
   draws. */
const adopted = (host: HTMLElement): boolean =>
  [styles, shared].every((one) =>
    (host.shadowRoot?.adoptedStyleSheets ?? []).includes(one.styleSheet as CSSStyleSheet),
  )

describe('a styled legend whose panel opens as a sheet', () => {
  test('opens it as a sheet and adopts the sheet that draws it', async () => {
    const host = await legend('presentation="sheet"')
    expect(hasState(host, 'sheet')).toBe(true)
    expect(part(host, 'backdrop')).not.toBeNull()
    expect(adopted(host)).toBe(true)
    expect(styles.cssText).toContain('--legend-scrim-color')
  })

  test('a popover panel holds none of it', async () => {
    expect(adopted(await legend(''))).toBe(false)
  })
})
