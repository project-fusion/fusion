import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

/* The room each bottom corner has before the next bottom panel, and Graph's
   legend held inside it. Claims about boxes, so browser only. Run them with
   `bun run specs:browser stage`. */

beforeAll(async () => {
  registerDom()
  await import('../../index.js')
})

const geometry = hasLayout() ? test : (): void => {}

type Updatable = HTMLElement & { updateComplete: Promise<unknown> }

const GROUPS = [
  'Balance',
  'Feeling',
  'Hearing',
  'Language',
  'Memory',
  'Movement',
  'Planning',
  'Vision',
]

const staged = async (panel: string, width = 900): Promise<HTMLElement> => {
  const stage =
    (await mount(`<helix-stage style="display: block; inline-size: ${width}px; block-size: 600px">
    <helix-graph label="A mind" legend no-panel style="block-size: 100%"><div></div></helix-graph>
    <helix-stage-panel label="Thoughts" slot="${panel}"><div style="inline-size: 200px; block-size: 40px"></div></helix-stage-panel>
  </helix-stage>`)) as Updatable
  const graph = stage.querySelector('helix-graph') as unknown as Updatable & { nodes: unknown[] }
  graph.nodes = GROUPS.map((group, at) => ({ group, id: String(at), label: group }))
  for (let pass = 0; pass < 6; pass++) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    await stage.updateComplete
    await graph.updateComplete
  }
  return stage
}

const room = (stage: HTMLElement, corner: 'start' | 'end'): number => {
  const graph = stage.querySelector('helix-graph') as HTMLElement
  return Number.parseFloat(
    getComputedStyle(graph).getPropertyValue(`--stage-room-bottom-${corner}`),
  )
}

describe('the room a bottom corner has', () => {
  geometry('stops a gap short of a centered panel', async () => {
    const stage = await staged('bottom')
    const panel = (stage.querySelector('helix-stage-panel') as HTMLElement).getBoundingClientRect()
    const left = stage.getBoundingClientRect().left
    expect(room(stage, 'start')).toBeLessThan(panel.left - left)
    expect(room(stage, 'start')).toBeGreaterThan(panel.left - left - 32)
  })

  geometry('is the whole width with no panel on the bottom edge', async () => {
    const stage = await staged('top-start')
    expect(room(stage, 'start')).toBe(Math.round(stage.getBoundingClientRect().width))
  })
})

describe('a graph legend beside a bottom panel', () => {
  geometry('ends before a centered panel', async () => {
    const stage = await staged('bottom')
    const graph = stage.querySelector('helix-graph') as HTMLElement
    const legend = (part(graph, 'legend') as Element).getBoundingClientRect()
    const panel = (stage.querySelector('helix-stage-panel') as HTMLElement).getBoundingClientRect()
    expect(legend.width).toBeGreaterThan(0)
    expect(legend.right).toBeLessThanOrEqual(panel.left)
  })

  geometry('shares the bottom row with a panel in the other corner', async () => {
    const stage = await staged('bottom-end', 1400)
    const graph = stage.querySelector('helix-graph') as HTMLElement
    const legend = part(graph, 'legend') as Element
    const panel = (stage.querySelector('helix-stage-panel') as HTMLElement).getBoundingClientRect()
    /* Not lifted over the bottom edge: only the other corner holds a panel. */
    expect(getComputedStyle(legend).marginBlockEnd).toBe('0px')
    expect(legend.getBoundingClientRect().right).toBeLessThanOrEqual(panel.left)
  })

  geometry('scrolls on a narrow stage with its cut edge faded', async () => {
    const stage = await staged('bottom', 390)
    const legend = part(stage.querySelector('helix-graph') as HTMLElement, 'legend') as HTMLElement
    expect(legend.scrollWidth).toBeGreaterThan(legend.clientWidth)
    expect(getComputedStyle(legend).maskImage).toContain('gradient')
  })
})

describe('a narrow graph legend that fits', () => {
  geometry('is not faded', async () => {
    const stage =
      (await mount(`<helix-stage style="display: block; inline-size: 390px; block-size: 600px">
      <helix-graph label="Two" legend no-panel style="block-size: 100%"><div></div></helix-graph>
    </helix-stage>`)) as Updatable
    const graph = stage.querySelector('helix-graph') as unknown as Updatable & { nodes: unknown[] }
    graph.nodes = ['A', 'B'].map((group, at) => ({ group, id: String(at), label: group }))
    for (let pass = 0; pass < 6; pass++) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      await graph.updateComplete
    }
    const legend = part(graph, 'legend') as HTMLElement
    expect(legend.scrollWidth).toBeLessThanOrEqual(legend.clientWidth)
    expect(getComputedStyle(legend).maskImage).toBe('none')
  })
})
