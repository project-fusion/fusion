import '@fusion.dev/helix-testing/dom/register'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, part, registerDom } from '@fusion.dev/helix-testing/dom'
import architecture from '../.examples/architecture.html' with { type: 'text' }
import brain from '../.examples/brain.html' with { type: 'text' }
import brain3d from '../.examples/brain-3d.html' with { type: 'text' }
import knot from '../.examples/knot.html' with { type: 'text' }
import large from '../.examples/large.html' with { type: 'text' }
import live from '../.examples/live.html' with { type: 'text' }
import network from '../.examples/network.html' with { type: 'text' }
import pipeline from '../.examples/pipeline.html' with { type: 'text' }
import preview from '../.examples/preview.html' with { type: 'text' }
import turning from '../.examples/turning.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../stage/index.js')
})

/* Browser only: happy-dom does not run a script inserted by script. */
const run = hasLayout() ? test : (): void => {}

/* TRACE, removed before merge: each test's time and its teardown's. */
const trace: string[] = []
let began = 0
beforeEach(() => {
  began = performance.now()
})

/* **Each example is taken down at the end of its own test.** `example` puts
   the next one in with `innerHTML`, so an example this large was taken down
   inside the next test, and its removal and the frames after it counted
   against that test's two seconds: in CI's WebKit, the spec after brain-3d's
   eight thousand notes timed out whichever spec it was. Hooks have no limit,
   and two frames let the page settle before the next test starts. */
afterEach(async () => {
  const ran = performance.now() - began
  const start = performance.now()
  document.body.replaceChildren()
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  trace.push(
    `${trace.length + 1} test=${Math.round(ran)} teardown=${Math.round(performance.now() - start)}`,
  )
})

afterAll(() => {
  if (hasLayout()) {
    throw new Error(`TRACE\n${trace.join('\n')}`)
  }
})

const names = (graph: HTMLElement): string[] =>
  [...(graph.shadowRoot?.querySelectorAll('[part~="note-name"]') ?? [])].map(
    (name) => name.textContent ?? '',
  )

describe('the preview example', () => {
  run('opens on the selected note, with its links and backlinks under it', async () => {
    await example(preview)
    await idle()
    const graph = document.querySelector('helix-graph') as HTMLElement
    expect(names(graph).slice(0, 4)).toEqual([
      'Pricing',
      'Budget',
      'Churn review',
      'Plans and tiers',
    ])
  })

  run('a press on a note selects it and puts it first', async () => {
    await example(preview)
    await idle()
    const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
      active: string
    }
    const row = [
      ...(graph.shadowRoot?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
    ].find((option) => option.textContent?.includes('Churn review'))
    row?.click()
    await idle()
    expect(graph.active).toBe('churn')
    expect(names(graph)[0]).toBe('Churn review')
    expect(part(graph, 'count')?.textContent).toBe('8 notes')
  })
})

describe('the live example', () => {
  run('gives the frame five subjects of notes, linked mostly within each', async () => {
    await example(live)
    await idle()
    const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
      links: { source: string; target: string }[]
      nodes: { group: string; id: string }[]
    }
    expect(graph.nodes).toHaveLength(195)
    expect(new Set(graph.nodes.map((node) => node.group)).size).toBe(5)
    const group = new Map(graph.nodes.map((node) => [node.id, node.group]))
    const within = graph.links.filter((link) => group.get(link.source) === group.get(link.target))
    expect(within.length / graph.links.length).toBeGreaterThan(0.85)
    expect(part(graph, 'count')?.textContent).toBe('195 notes')
  })
})

describe('the large example', () => {
  run(
    'gives the frame twenty thousand notes in twelve subjects, each with eight hubs',
    async () => {
      await example(large)
      await idle()
      const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
        links: { source: string; target: string }[]
        nodes: { group: string; id: string; shape?: string }[]
      }
      expect(graph.nodes).toHaveLength(20000)
      expect(new Set(graph.nodes.map((node) => node.group)).size).toBe(12)
      expect(graph.nodes.filter((node) => node.shape === 'square')).toHaveLength(96)
      const group = new Map(graph.nodes.map((node) => [node.id, node.group]))
      const within = graph.links.filter((link) => group.get(link.source) === group.get(link.target))
      expect(within.length / graph.links.length).toBeGreaterThan(0.95)
      expect(part(graph, 'count')?.textContent).toBe('20,000 notes')
    },
  )

  run('passes messages along its links, ten a second', async () => {
    await example(large)
    await idle()
    const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
      links: { source: string; target: string }[]
    }
    const keys = new Set(graph.links.map((link) => `${link.source}\u0000${link.target}`))
    const sent: { from: string; to: string }[] = []
    graph.addEventListener('helix-graph-signal', (event) => {
      sent.push((event as CustomEvent<{ from: string; to: string }>).detail)
    })
    await new Promise((done) => setTimeout(done, 450))
    expect(sent.length).toBeGreaterThanOrEqual(3)
    expect(sent.every((one) => keys.has(`${one.from}\u0000${one.to}`))).toBe(true)
  })
})

describe('the brain example', () => {
  run(
    'gives the frame eight regions of a thousand notes, and a shape to fit them into',
    async () => {
      await example(brain)
      await idle()
      const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
        nodes: { group: string; id: string }[]
      }
      expect(graph.nodes).toHaveLength(8000)
      expect(new Set(graph.nodes.map((node) => node.group)).size).toBe(8)
      const stencil = graph.querySelector('svg[data-preview-graph-stencil]')
      expect(stencil?.getAttribute('viewBox')).toBe('0 0 220 170')
      expect(stencil?.querySelector('path')?.getAttribute('d')?.startsWith('M')).toBe(true)
      expect(part(graph, 'count')?.textContent).toBe('8,000 notes')
    },
  )
})

describe('the brain-3d example', () => {
  run(
    'gives the frame eight regions of a thousand notes, and names the brain model to draw them on',
    async () => {
      /* No frames waited for: everything read here is data the example's
         script sets before `example` resolves. In CI's WebKit the example
         paints in software, and with glass panels six frames took from 88 to
         218 milliseconds over three rounds and now and then took two
         seconds, measured December 6, 2026 on a scratch run. */
      await example(brain3d)
      const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
        nodes: { group: string; id: string }[]
      }
      expect(graph.dataset.previewGraph).toBe('three')
      expect(graph.dataset.previewGraphModel).toBe('/media/models/brain.glb')
      expect(graph.dataset.previewGraphRegions).toContain('Vision: occipital')
      expect(graph.dataset.previewGraphPlace).toBe('surface')
      expect(graph.nodes).toHaveLength(8000)
      expect(new Set(graph.nodes.map((node) => node.group)).size).toBe(8)
    },
  )
})

describe('the knot example', () => {
  run(
    'gives the frame six teams of five hundred services, and names the model to draw them on',
    async () => {
      /* No frames waited for, as in the brain-3d example: everything read
         here is the markup's attributes or data the example's script sets
         before `example` resolves. In CI's WebKit the stage paints in
         software, and the wait timed out at two seconds on fusion#623. */
      await example(knot)
      const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
        nodes: { group: string; id: string; shape?: string }[]
      }
      expect(graph.dataset.previewGraph).toBe('three')
      expect(graph.dataset.previewGraphModel).toBe('/media/models/torus-knot.glb')
      expect(graph.dataset.previewGraphPlace).toBe('surface')
      expect(graph.nodes).toHaveLength(3000)
      expect(new Set(graph.nodes.map((node) => node.group)).size).toBe(6)
      expect(graph.nodes.filter((node) => node.shape === 'square')).toHaveLength(30)
    },
  )
})

describe('the architecture example', () => {
  run(
    'asks for the isometric diagram, places every note on a cell, and opens on Orders with its links',
    async () => {
      await example(architecture)
      await idle()
      const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
        nodes: { group: string; shape?: string; x?: number; y?: number }[]
      }
      expect(graph.dataset.previewGraph).toBe('isometric')
      expect(
        graph.nodes.every((node) => Number.isInteger(node.x) && Number.isInteger(node.y)),
      ).toBe(true)
      expect(new Set(graph.nodes.map((node) => node.group))).toEqual(
        new Set(['Data', 'Edge', 'Services']),
      )
      expect(names(graph).slice(0, 4)).toEqual([
        'Orders',
        'API gateway',
        'Event stream',
        'Order ledger',
      ])
    },
  )

  run('a press on a store in the list selects it and puts it first', async () => {
    await example(architecture)
    await idle()
    const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
      active: string
    }
    const row = [
      ...(graph.shadowRoot?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
    ].find((option) => option.textContent?.includes('Search index'))
    row?.click()
    await idle()
    expect(graph.active).toBe('index')
    expect(names(graph)[0]).toBe('Search index')
  })
})

describe('the turning example', () => {
  run(
    'carries buttons that turn the diagram a quarter each way and tilt it to a plan',
    async () => {
      await example(turning)
      await idle()
      const graph = document.querySelector('helix-graph') as HTMLElement
      const buttons = [...graph.querySelectorAll<HTMLElement>('[slot="header"] helix-button')]
      expect(buttons.map((button) => button.textContent?.trim())).toEqual([
        'Turn the diagram left',
        'Turn the diagram right',
        'Look from above',
        'Look from the side',
      ])
      expect(
        buttons.map(
          (button) => button.dataset.previewGraphTurnBy ?? button.dataset.previewGraphTiltTo,
        ),
      ).toEqual(['-90', '90', '90', '35.26'])
    },
  )
})

describe('the pipeline example', () => {
  run('gives no note a place, so the driver places every one', async () => {
    await example(pipeline)
    await idle()
    const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
      nodes: { x?: number; y?: number }[]
    }
    expect(graph.dataset.previewGraph).toBe('isometric')
    expect(graph.nodes).toHaveLength(11)
    expect(graph.nodes.some((node) => node.x !== undefined || node.y !== undefined)).toBe(false)
  })
})

describe('the network example', () => {
  run('asks for a steeper camera, turned a little from the front', async () => {
    await example(network)
    await idle()
    const graph = document.querySelector('helix-graph') as unknown as HTMLElement & {
      nodes: { group: string }[]
    }
    expect(graph.dataset.previewGraphTilt).toBe('55')
    expect(graph.dataset.previewGraphTurn).toBe('20')
    expect(new Set(graph.nodes.map((node) => node.group)).size).toBe(5)
  })
})
