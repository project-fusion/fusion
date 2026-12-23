import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import type { GraphNode } from '@fusion.dev/helix-core/graph'
import { hasState, mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

/* happy-dom before the element, for the reason the root's own spec gives. The
   legend's sheet is an entry of its own, imported beside the frame's. */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('./index.js')
})

afterEach(() => {
  document.documentElement.style.overflow = ''
})

type Graph = HTMLElement & {
  legendPresentation: string
  nodes: GraphNode[]
  updateComplete: Promise<boolean>
}

/** Whether the legend's panel is open, as "+N more" says. */
const shown = (host: Graph): boolean =>
  part(host, 'legend-more')?.getAttribute('aria-expanded') === 'true'

const grouped: GraphNode[] = [
  { group: 'work', id: 'a', label: 'Alpha' },
  { group: 'home', id: 'b', label: 'Bravo' },
  { group: 'work', id: 'c', label: 'Charlie' },
  { group: 'alerts', id: 'd', label: 'Delta' },
]

/** A frame with these attributes, its legend's panel opened from "+N more". */
const opened = async (attributes: string): Promise<Graph> => {
  const host = (await mount(
    `<helix-headless-graph label="Notes" legend legend-overflow="more" ${attributes}><canvas></canvas></helix-headless-graph>`,
  )) as Graph
  host.nodes = grouped
  await settle(host)
  ;(part(host, 'legend-more') as HTMLElement).click()
  await settle(host)
  return host
}

describe("the legend's panel as a sheet", () => {
  test('`legend-presentation="sheet"` opens it as a sheet, over a scrim, with a grip', async () => {
    const host = await opened('legend-presentation="sheet"')
    expect(shown(host)).toBe(true)
    expect(hasState(host, 'sheet')).toBe(true)
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(part(host, 'backdrop')?.getAttribute('popover')).toBe('manual')
    expect(part(host, 'grip')?.hasAttribute('hidden')).toBe(false)
    expect(part(host, 'more-panel')?.getAttribute('role')).toBe('dialog')
  })

  test('a press on the scrim closes it', async () => {
    const host = await opened('legend-presentation="sheet"')
    ;(part(host, 'backdrop') as HTMLElement).click()
    await settle(host)
    expect(shown(host)).toBe(false)
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('Escape closes it and lets the page go', async () => {
    const host = await opened('legend-presentation="sheet"')
    part(host, 'more-panel')?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }),
    )
    await settle(host)
    expect(shown(host)).toBe(false)
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('closes, and lets the page go, when the notes come back in one group', async () => {
    const host = await opened('legend-presentation="sheet"')
    host.nodes = [{ group: 'work', id: 'a', label: 'Alpha' }]
    await settle(host)
    expect(part(host, 'more-panel')).toBeNull()
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('the default opens a popover, with no sheet', async () => {
    const host = await opened('')
    expect(host.legendPresentation).toBe('popover')
    expect(shown(host)).toBe(true)
    expect(hasState(host, 'sheet')).toBe(false)
  })
})
