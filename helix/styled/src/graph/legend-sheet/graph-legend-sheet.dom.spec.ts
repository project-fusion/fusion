import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'
import type { CSSResult } from 'lit'

/* Imported after registration, as every element is, so Lit reads the DOM the
   specs run in. The legend's sheet is an entry of its own, beside the frame's. */
let styles: CSSResult
let shared: CSSResult
beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('./index.js')
  ;({ styles } = await import('./graph-legend-sheet.css.js'))
  ;({ styles: shared } = await import('../../shared/sheet/sheet.css.js'))
})

type Graph = HTMLElement & { nodes: { group: string; id: string; label: string }[] }

/** A styled frame with these attributes, its legend's panel opened from "+N more". */
const frame = async (attributes: string): Promise<Graph> => {
  const host = (await mount(
    `<helix-graph label="Notes" legend legend-overflow="more" ${attributes}><canvas></canvas></helix-graph>`,
  )) as Graph
  host.nodes = [
    { group: 'work', id: 'a', label: 'Alpha' },
    { group: 'home', id: 'b', label: 'Bravo' },
  ]
  await settle(host)
  ;(part(host, 'legend-more') as HTMLElement).click()
  await settle(host)
  return host
}

const adopted = (host: HTMLElement): boolean =>
  [styles, shared].every((one) =>
    (host.shadowRoot?.adoptedStyleSheets ?? []).includes(one.styleSheet as CSSStyleSheet),
  )

describe('a styled frame whose legend panel opens as a sheet', () => {
  test('opens it as a sheet and adopts the sheet that draws it', async () => {
    const host = await frame('legend-presentation="sheet"')
    expect(hasState(host, 'sheet')).toBe(true)
    expect(part(host, 'backdrop')).not.toBeNull()
    expect(adopted(host)).toBe(true)
    expect(styles.cssText).toContain('--graph-legend-scrim-color')
  })

  test('a popover panel holds none of it', async () => {
    expect(adopted(await frame(''))).toBe(false)
  })
})
