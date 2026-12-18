import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  hasLayout,
  mount,
  registerDom,
  settle,
  type Updatable,
} from '@fusion.dev/helix-testing/dom'

/* **The zoom column is one surface, and the legend's groups are drawn as it
   is** (the owner, December 17, 2026). happy-dom resolves no cascade, so the
   sheet is read as text here and the drawn column is measured in a browser,
   with `bun run specs:browser graph`. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const sheet = (): string => {
  const declared = (customElements.get('helix-graph') as unknown as { styles: unknown }).styles
  return (Array.isArray(declared) ? declared : [declared])
    .flat(Number.POSITIVE_INFINITY)
    .map((one) => String((one as { cssText?: string }).cssText ?? ''))
    .join('\n')
}

const geometry = hasLayout() ? test : (): void => {}

describe('graph controls', () => {
  test('a glass or frosted legend group takes the fill, the blur, and the edge the controls take', () => {
    const text = sheet()
    for (const material of ['glass', 'frosted']) {
      expect(text).toContain(`:host([material="${material}"]) [part~="legend-item"]`)
    }
    expect(text).toContain('backdrop-filter: var(--_graph-control-backdrop)')
    expect(text).toContain('background-color: var(--_graph-control-fill)')
    expect(text).toContain('border-color: var(--_graph-control-edge)')
  })

  geometry('the zoom column of a glass graph is one rounded surface with no gap', async () => {
    const graph = (await mount(
      '<helix-graph label="Notes" material="glass" style="inline-size: 60rem"></helix-graph>',
    )) as HTMLElement & Updatable
    await settle(graph)
    const controls = graph.shadowRoot?.querySelector('[part="controls"]') as HTMLElement
    const style = getComputedStyle(controls)
    expect(style.borderTopLeftRadius).toBe(style.getPropertyValue('--helix-radii-floating').trim())
    expect(style.borderTopLeftRadius).not.toBe('0px')
    expect(style.rowGap).toBe('0px')
    expect(style.borderTopWidth).toBe('1px')
    const second = graph.shadowRoot?.querySelector('[part="zoom-out"]') as HTMLElement
    expect(getComputedStyle(second).borderTopWidth).toBe('1px')
  })
})
