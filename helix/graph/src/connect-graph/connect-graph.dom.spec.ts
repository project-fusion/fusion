import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import type { ViewportGestureMode } from '@fusion.dev/helix-core'
import { hasLayout, hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'
import type { DrawnLink, DrawnNode, GraphChanges, GraphDriver } from './connect-graph.js'
import type { GraphPoint } from './seed.js'

/* Imported after the DOM is registered, like the elements: the connector
   reaches `@fusion.dev/helix-core`, which evaluates Lit, and Lit's element
   class extends whatever `HTMLElement` exists when it first loads. */
let connectGraph: typeof import('./connect-graph.js').connectGraph

beforeAll(async () => {
  registerDom()
  await import('@fusion.dev/helix-headless/graph')
  ;({ connectGraph } = await import('./connect-graph.js'))
})

type Frame = HTMLElement & {
  active: string
  gestures?: string
  links: { source: string; target: string }[]
  nodes: { group?: string; id: string; label?: string; x?: number; y?: number }[]
  ready: boolean
  updateComplete: Promise<boolean>
}

/** A driver that records what it was asked, and settles when told to. */
const recording = (withLayout = true, incremental = false) => {
  const asked = {
    centered: [] as string[],
    drawn: [] as { links: DrawnLink[]; nodes: DrawnNode[] }[],
    gestures: [] as ViewportGestureMode[],
    kept: 0,
    panned: [] as [number, number][],
    signals: [] as [string, string][],
    stopped: false,
    updates: [] as GraphChanges[],
    zoomed: [] as number[],
  }
  let press: ((id: string | undefined) => void) | undefined
  let settle: ((positions: ReadonlyMap<string, GraphPoint>) => void) | undefined
  let unplaced: ReadonlySet<string> = new Set()
  const driver: GraphDriver = {
    center: (id) => asked.centered.push(id),
    draw: (graph) => asked.drawn.push(graph),
    gestures: (mode) => asked.gestures.push(mode),
    look: () => {},
    onPress: (listener) => {
      press = listener
      return () => {
        press = undefined
      }
    },
    panBy: (x, y) => asked.panned.push([x, y]),
    signal: (from, to) => asked.signals.push([from, to]),
    ...(incremental ? { update: (changes: GraphChanges) => asked.updates.push(changes) } : {}),
    stop: () => {
      asked.stopped = true
    },
    zoomBy: (direction) => asked.zoomed.push(direction),
    ...(withLayout
      ? {
          settle: (waiting, placed) => {
            unplaced = waiting
            settle = placed
            return (keep?: boolean) => {
              /* Ended where the notes stand, which it says, as a driver does. */
              if (keep) {
                asked.kept += 1
                placed(new Map())
              }
              settle = undefined
            }
          },
        }
      : {}),
  }
  return {
    asked,
    driver,
    press: (id: string | undefined) => press?.(id),
    settle: (positions: Record<string, GraphPoint>) => settle?.(new Map(Object.entries(positions))),
    unplaced: () => unplaced,
  }
}

const frame = async (extra = ''): Promise<Frame> => {
  const host = (await mount(
    `<helix-headless-graph label="Notes" ${extra}><div></div></helix-headless-graph>`,
  )) as Frame
  host.nodes = [{ id: 'a', label: 'Alpha', x: 0, y: 0 }, { id: 'b', label: 'Bravo' }, { id: 'c' }]
  host.links = [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'missing' },
  ]
  await host.updateComplete
  return host
}

const settled = async (host: Frame): Promise<void> => {
  await host.updateComplete
  await new Promise((done) => setTimeout(done, 20))
}

/** Gives a frame every color the connection reads, on a page with no theme. */
const colored = (host: Frame): void => {
  for (const token of [
    'accent',
    'border',
    'danger',
    'foreground',
    'foreground-muted',
    'info',
    'primary',
    'success',
    'surface-overlay',
    'background',
    'warning',
  ]) {
    host.style.setProperty(`--helix-color-${token}`, 'rgb(20, 20, 20)')
  }
}

describe('a long layout', () => {
  test('while it runs, the frame says so, and the page pausing its motion ends it where the notes stand', async () => {
    const { pauseMotion } = await import('@fusion.dev/helix-core')
    const host = await frame()
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    expect(hasState(host, 'settling')).toBe(true)
    expect(hasState(host, 'settling-unseen')).toBe(false)
    pauseMotion()
    await settled(host)
    expect(recorder.asked.kept).toBe(1)
    expect(hasState(host, 'settling')).toBe(false)
    pauseMotion(false)
  })

  test('on a page that has paused its motion, it runs unseen, and says the notes are being placed', async () => {
    const { pauseMotion } = await import('@fusion.dev/helix-core')
    pauseMotion()
    const host = await frame()
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    expect(hasState(host, 'settling-unseen')).toBe(true)
    expect(part(host, 'settling')?.textContent).toBe('Placing the notes')
    pauseMotion(false)
    recorder.settle({ a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, c: { x: -5, y: 5 } })
    await settled(host)
    expect(hasState(host, 'settling-unseen')).toBe(false)
    expect(part(host, 'settling')).toBeNull()
  })

  test('past five seconds, the frame offers a button that stops it', async () => {
    const host = await frame()
    let stopped = 0
    /* The five seconds are caught and run at once, since a browser spec has
       two seconds to finish. */
    const wait = globalThis.setTimeout
    let fiveSeconds: (() => void) | undefined
    globalThis.setTimeout = ((run: () => void, delay?: number) => {
      if (delay === 5000) {
        fiveSeconds = run
        return 0
      }
      return wait(run, delay)
    }) as typeof setTimeout
    try {
      ;(host as Frame & { settling(stop?: () => void): void }).settling(() => {
        stopped += 1
      })
    } finally {
      globalThis.setTimeout = wait
    }
    await host.updateComplete
    expect(part(host, 'stop-layout')).toBeNull()
    fiveSeconds?.()
    await host.updateComplete
    const button = part(host, 'stop-layout') as HTMLButtonElement
    expect(button.textContent?.trim()).toBe('Stop the layout')
    button.click()
    await host.updateComplete
    expect(stopped).toBe(1)
    expect(part(host, 'stop-layout')).toBeNull()
    expect(hasState(host, 'settling')).toBe(false)
  })
})

describe('connectGraph', () => {
  test('draws the frame’s notes, and leaves out a link to a note it does not hold', async () => {
    const host = await frame()
    const { asked, driver } = recording()
    connectGraph(host, driver)
    await settled(host)
    const drawn = asked.drawn.at(-1)
    expect(drawn?.nodes.map((node) => [node.id, node.label])).toEqual([
      ['a', 'Alpha'],
      ['b', 'Bravo'],
      ['c', 'c'],
    ])
    expect(drawn?.links).toEqual([{ label: undefined, source: 'a', target: 'b' }])
  })

  test('lays out only the notes without a place, says where they went, and is ready after', async () => {
    const host = await frame()
    const recorder = recording()
    const told: Record<string, GraphPoint>[] = []
    host.addEventListener('helix-graph-layout', (event) =>
      told.push((event as CustomEvent).detail.positions),
    )
    connectGraph(host, recorder.driver)
    await settled(host)
    expect([...recorder.unplaced()].sort()).toEqual(['b', 'c'])
    expect(host.ready).toBe(false)
    recorder.settle({ a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, c: { x: -5, y: 5 } })
    expect(told).toEqual([{ a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, c: { x: -5, y: 5 } }])
    expect(host.ready).toBe(true)
  })

  test('draws the notes in a stencil’s shape from the first frame, with no layout, and says where they are', async () => {
    const host = await frame()
    host.nodes = [
      { group: 'left', id: 'a' },
      { group: 'left', id: 'b' },
      { group: 'right', id: 'c' },
      { group: 'right', id: 'd' },
    ]
    host.links = [
      { source: 'b', target: 'a' },
      { source: 'd', target: 'c' },
    ]
    const recorder = recording()
    const told: Record<string, GraphPoint>[] = []
    host.addEventListener('helix-graph-layout', (event) =>
      told.push((event as CustomEvent).detail.positions),
    )
    /* A box 10 by 10 whose left half is the shape. */
    connectGraph(host, recorder.driver, {
      stencil: { height: 10, inside: (x) => x < 5, width: 10 },
    })
    await settled(host)
    await new Promise((done) => requestAnimationFrame(done))
    expect(recorder.unplaced().size).toBe(0)
    const drawn = recorder.asked.drawn.at(-1)?.nodes ?? []
    expect(drawn.map((node) => node.id).sort()).toEqual(['a', 'b', 'c', 'd'])
    const placed = told.at(-1) ?? {}
    expect(Object.fromEntries(drawn.map((node) => [node.id, { x: node.x, y: node.y }]))).toEqual(
      placed,
    )
    expect(host.ready).toBe(true)
  })

  test('tells the driver where in its shape the notes are drawn', async () => {
    const host = await frame()
    const places: ('fill' | 'surface' | undefined)[] = []
    const { driver } = recording()
    connectGraph(
      host,
      { ...driver, shape: (place) => places.push(place) },
      { stencil: { height: 10, inside: () => true, place: 'surface', width: 10 } },
    )
    await settled(host)
    expect(places.at(-1)).toBe('surface')
  })

  test('shapes a graph with places of its own as well, so places kept from an earlier drawing come back in the shape', async () => {
    const host = await frame()
    const recorder = recording()
    const places: string[] = []
    connectGraph(
      host,
      { ...recorder.driver, shape: (place) => places.push(place ?? 'fill') },
      { stencil: { height: 10, inside: (x) => x < 5, width: 10 } },
    )
    await settled(host)
    expect([...recorder.unplaced()]).toEqual([])
    expect(places).toEqual(['fill'])
    expect(host.ready).toBe(true)
  })

  test('lays the graph out where the stencil has no inside to hold the notes, and says so', async () => {
    const host = await frame()
    const recorder = recording()
    const warn = console.warn
    const warned: unknown[] = []
    console.warn = (message: unknown) => warned.push(message)
    try {
      connectGraph(host, recorder.driver, {
        stencil: { height: 10, inside: () => false, width: 10 },
      })
      await settled(host)
    } finally {
      console.warn = warn
    }
    expect([...recorder.unplaced()].sort()).toEqual(['a', 'b', 'c'])
    expect(String(warned[0])).toContain('no inside')
  })

  test('keeps where the layout put each note when the page adds one', async () => {
    const host = await frame()
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    recorder.settle({ a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, c: { x: -5, y: 5 } })
    host.nodes = [...host.nodes, { id: 'd' }]
    await settled(host)
    expect([...recorder.unplaced()]).toEqual(['d'])
    const b = recorder.asked.drawn.at(-1)?.nodes.find((node) => node.id === 'b')
    expect([b?.x, b?.y]).toEqual([5, 5])
  })

  test('is ready on the next frame where every note has a place and nothing needs a layout', async () => {
    const host = await frame()
    host.nodes = [{ id: 'a', x: 0, y: 0 }]
    await host.updateComplete
    connectGraph(host, recording(false).driver)
    await settled(host)
    expect(host.ready).toBe(true)
  })

  test('takes a snapshot away once the graph is drawn, and leaves it in the page', async () => {
    const host = await frame()
    host.nodes = [{ id: 'a', x: 0, y: 0 }]
    const snapshot = document.createElement('div')
    snapshot.setAttribute('data-helix-graph-snapshot', '')
    host.append(snapshot)
    await host.updateComplete
    connectGraph(host, recording(false).driver)
    expect(snapshot.hidden).toBe(false)
    await settled(host)
    await new Promise((done) => setTimeout(done, 400))
    expect(host.ready).toBe(true)
    expect(snapshot.hidden).toBe(true)
    expect(snapshot.isConnected).toBe(true)
  })

  test('answers the frame’s pan and zoom', async () => {
    const host = await frame()
    const { asked, driver } = recording()
    connectGraph(host, driver)
    await settled(host)
    ;(part(host, 'zoom-in') as HTMLElement).click()
    ;(part(host, 'region') as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'ArrowRight' }),
    )
    expect(asked.zoomed).toEqual([1])
    expect(asked.panned).toHaveLength(1)
  })

  test('tells the frame once the drawing has moved, which the frame says', async () => {
    const host = await frame()
    const { driver } = recording()
    connectGraph(host, driver)
    await settled(host)
    const live = () => part(host, 'live')?.textContent
    ;(part(host, 'region') as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'ArrowRight' }),
    )
    await settled(host)
    expect(live()).toBe('Moved right')
    ;(part(host, 'zoom-in') as HTMLElement).click()
    await settled(host)
    expect(live()).toBe('Zoomed in')
  })

  test('a press in the drawing selects the note without moving it, and a choice in the list centers it', async () => {
    const host = await frame()
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    recorder.press('b')
    await settled(host)
    expect(host.active).toBe('b')
    expect(recorder.asked.centered).toEqual([])
    host.active = 'c'
    await settled(host)
    expect(recorder.asked.centered).toEqual(['c'])
  })

  test('a selection that came with the notes is framed again where the layout puts it', async () => {
    const host = await frame()
    host.active = 'c'
    await host.updateComplete
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    const before = recorder.asked.centered.length
    recorder.settle({ a: { x: 0, y: 0 }, b: { x: 40, y: 0 }, c: { x: 80, y: 30 } })
    await settled(host)
    expect(recorder.asked.centered.slice(before)).toEqual(['c'])
  })

  test('a press on no note lets the selection go', async () => {
    const host = await frame()
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    recorder.press('b')
    await settled(host)
    expect(host.active).toBe('b')
    recorder.press(undefined)
    await settled(host)
    expect(host.active).toBe('')
  })

  test('a press the page refuses selects nothing', async () => {
    const host = await frame()
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    host.addEventListener('helix-before-activate', (event) => event.preventDefault())
    recorder.press('b')
    await settled(host)
    expect(host.active).toBe('')
  })

  test('tells the renderer the frame’s gestures, and gives them all back on disconnect', async () => {
    const host = await frame('gestures="activate"')
    const { asked, driver } = recording()
    const connection = connectGraph(host, driver)
    await settled(host)
    expect(asked.gestures.at(-1)).toBe('off')
    host.gestures = 'cooperative'
    await settled(host)
    expect(asked.gestures.at(-1)).toBe('cooperative')
    connection.disconnect()
    expect(asked.gestures.at(-1)).toBe('free')
    expect(asked.stopped).toBe(true)
    expect(host.ready).toBe(false)
  })

  test('a driver that can update is told only what changed, and the frame stays ready', async () => {
    const host = await frame()
    const recorder = recording(true, true)
    connectGraph(host, recorder.driver)
    await settled(host)
    recorder.settle({ a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, c: { x: -5, y: 5 } })
    expect(host.ready).toBe(true)
    let told = 0
    host.addEventListener('helix-graph-ready', () => told++)
    host.nodes = [...host.nodes.filter((node) => node.id !== 'c'), { id: 'd', label: 'Delta' }]
    host.links = [...host.links, { source: 'd', target: 'a' }]
    await settled(host)
    expect(recorder.asked.drawn).toHaveLength(1)
    const changes = recorder.asked.updates.at(-1)
    expect(changes?.addNodes.map((node) => node.id)).toEqual(['d'])
    expect(changes?.removeNodes).toEqual(['c'])
    expect(changes?.addLinks).toEqual([{ label: undefined, source: 'd', target: 'a' }])
    expect([...recorder.unplaced()]).toEqual(['d'])
    expect(host.ready).toBe(true)
    expect(told).toBe(0)
  })

  test('a graph replaced with one that shares no note is drawn whole, to be framed afresh', async () => {
    const host = await frame()
    const recorder = recording(true, true)
    connectGraph(host, recorder.driver)
    await settled(host)
    host.nodes = [{ id: 'x' }, { id: 'y' }]
    host.links = [{ source: 'x', target: 'y' }]
    await settled(host)
    expect(recorder.asked.drawn).toHaveLength(2)
    expect(recorder.asked.drawn.at(-1)?.nodes.map((node) => node.id)).toEqual(['x', 'y'])
    expect(recorder.asked.updates).toHaveLength(0)
  })

  test('a layout cut short by the next change places its notes with the new ones', async () => {
    const host = await frame()
    const recorder = recording(true, true)
    connectGraph(host, recorder.driver)
    await settled(host)
    host.nodes = [...host.nodes, { id: 'd' }]
    await settled(host)
    expect([...recorder.unplaced()].sort()).toEqual(['b', 'c', 'd'])
  })

  test('a signal between two drawn notes reaches the driver, and one to a missing note does not', async () => {
    const host = (await frame()) as Frame & {
      signal(from: string, to: string, options?: { tone?: string }): void
    }
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    host.signal('a', 'b', { tone: 'success' })
    host.signal('a', 'nowhere')
    expect(recorder.asked.signals).toEqual([['a', 'b']])
  })

  test('a signal to a note the legend hides does not reach the driver', async () => {
    const host = (await frame('legend')) as Frame & {
      hiddenGroups: string[]
      signal(from: string, to: string): void
    }
    host.nodes = [
      { group: 'x', id: 'a', x: 0, y: 0 },
      { group: 'y', id: 'b', x: 1, y: 1 },
    ]
    host.links = [{ source: 'a', target: 'b' }]
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    host.hiddenGroups = ['y']
    await settled(host)
    host.signal('a', 'b')
    expect(recorder.asked.signals).toEqual([])
    host.hiddenGroups = []
    await settled(host)
    host.signal('a', 'b')
    expect(recorder.asked.signals).toEqual([['a', 'b']])
  })

  test('a change during the first layout does not cost the frame its ready', async () => {
    const host = await frame()
    const recorder = recording(true, true)
    connectGraph(host, recorder.driver)
    await settled(host)
    host.nodes = [...host.nodes, { id: 'd' }]
    await settled(host)
    expect(host.ready).toBe(false)
    recorder.settle({ a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, c: { x: -5, y: 5 }, d: { x: 1, y: 1 } })
    expect(host.ready).toBe(true)
  })

  test('a selection that arrives with the notes it names is framed once they are drawn', async () => {
    const host = await frame()
    const recorder = recording()
    connectGraph(host, recorder.driver)
    await settled(host)
    host.nodes = [...host.nodes, { id: 'd' }]
    host.active = 'd'
    await settled(host)
    expect(recorder.asked.centered).toEqual(['d'])
  })

  test('relayout lays out every note again, the places the page gave them as well', async () => {
    const host = await frame()
    const recorder = recording()
    const connection = connectGraph(host, recorder.driver)
    await settled(host)
    recorder.settle({ a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, c: { x: -5, y: 5 } })
    connection.relayout()
    expect([...recorder.unplaced()].sort()).toEqual(['a', 'b', 'c'])
  })

  test('a layout that finishes after disconnect is not heard', async () => {
    const host = await frame()
    const recorder = recording()
    const told: unknown[] = []
    host.addEventListener('helix-graph-layout', (event) => told.push(event))
    let finish: ((positions: ReadonlyMap<string, GraphPoint>) => void) | undefined
    const connection = connectGraph(host, {
      ...recorder.driver,
      settle: (_, placed) => {
        finish = placed
        return () => {}
      },
    })
    await settled(host)
    connection.disconnect()
    finish?.(new Map([['a', { x: 0, y: 0 }]]))
    connection.relayout()
    expect(told).toEqual([])
  })

  test('a note without a size is drawn as large as it is connected', async () => {
    const host = await frame()
    const { asked, driver } = recording()
    connectGraph(host, driver)
    await settled(host)
    const sizes = Object.fromEntries(
      (asked.drawn.at(-1)?.nodes ?? []).map((node) => [node.id, node.size]),
    )
    /* `a` and `b` share one link; `c` has none, and is drawn as large as a
       note with one, so a note alone reads as a note. */
    expect(sizes).toEqual({ a: 2, b: 2, c: 2 })
  })

  test('brings a note a walk along the links reached into view, and not a note the list arrows reach', async () => {
    const host = await frame()
    const { asked, driver } = recording()
    connectGraph(host, driver)
    await settled(host)
    const list = part(host, 'list') as HTMLElement
    const press = (name: string, altKey = false): void => {
      list.dispatchEvent(new KeyboardEvent('keydown', { altKey, bubbles: true, key: name }))
    }
    list.focus()
    press('ArrowDown')
    await settled(host)
    expect(asked.centered).toEqual([])
    press('ArrowRight', true)
    await settled(host)
    expect(asked.centered).toEqual(['a'])
  })
})

/* Chrome draws no `ui-sans-serif` in a canvas, so names given the first face
   of the theme's stack alone were drawn in Times. In a browser only: happy-dom
   reports no inherited custom property, so the connector reads no colors there
   and hands the driver no looks. */
describe('the names in the drawing', () => {
  if (!hasLayout()) {
    return
  }

  test('are as large against their own sizes as the theme’s smallest text is', async () => {
    const host = await frame()
    colored(host)
    host.style.setProperty('--helix-text-xs', '15px')
    const scales: (number | undefined)[] = []
    const connection = connectGraph(host, {
      ...recording().driver,
      look: (looks) => scales.push(looks.textScale),
    })
    await settled(host)
    host.style.setProperty('--helix-text-xs', '18px')
    connection.restyle()
    expect([scales[0], scales.at(-1)]).toEqual([1.25, 1.5])
    connection.disconnect()
    host.remove()
  })

  test('are in the frame’s whole font stack, so a face the canvas lacks falls back along it', async () => {
    const host = await frame()
    colored(host)
    host.style.fontFamily = '"Inter Variable", ui-sans-serif, system-ui, sans-serif'
    const fonts: string[] = []
    const connection = connectGraph(host, {
      ...recording().driver,
      look: (looks) => fonts.push(looks.font),
    })
    await settled(host)
    connection.disconnect()
    /* Family by family. WebKit writes a computed family name that holds a
       space without its quotes, `Inter Variable`, where Chromium keeps them,
       and a canvas reads either as the same stack. */
    expect(
      fonts
        .at(-1)
        ?.split(',')
        .map((family) => family.trim().replace(/^"|"$/g, '')),
    ).toEqual(['Inter Variable', 'ui-sans-serif', 'system-ui', 'sans-serif'])
  })
})

/* Browser only: happy-dom resolves a token through `var()` and yet reads an
   inherited one as empty, so a connection there never has its colors. */
const inBrowser = hasLayout() ? test : (): void => {}

describe('the ink palette', () => {
  /* Every token the connection reads, so it can color the notes in a DOM with no stylesheet. */
  const TOKENS = [
    '--helix-color-accent: rgb(0, 90, 220)',
    '--helix-color-danger: rgb(220, 0, 0)',
    '--helix-color-background: rgb(255, 255, 255)',
    '--helix-color-info: rgb(0, 120, 220)',
    '--helix-color-foreground: rgb(10, 10, 10)',
    '--helix-color-border: rgb(230, 230, 230)',
    '--helix-color-foreground-muted: rgb(120, 120, 120)',
    '--helix-color-surface-overlay: rgb(250, 250, 250)',
    '--helix-color-primary: rgb(10, 10, 10)',
    '--helix-color-success: rgb(0, 160, 0)',
    '--helix-color-warning: rgb(220, 160, 0)',
    '--helix-color-series-1: rgb(255, 0, 0)',
    '--helix-color-series-2: rgb(0, 200, 0)',
  ].join('; ')

  const connected = async (palette?: 'ink' | 'series') => {
    const host = (await mount(
      `<helix-headless-graph label="Notes" style="${TOKENS}"><div></div></helix-headless-graph>`,
    )) as Frame
    host.nodes = [
      { emphasis: 'outlined', group: 'work', id: 'held', label: 'Held' },
      { group: 'work', id: 'a', label: 'Alpha' },
      { group: 'home', id: 'b', label: 'Bravo' },
    ] as Frame['nodes']
    host.links = []
    await host.updateComplete
    const { driver } = recording()
    let hubs: { color: string; name: string }[] = []
    let looks: Parameters<NonNullable<GraphDriver['look']>>[0] | undefined
    driver.groups = (groups) => {
      hubs = groups.map((group) => ({ color: group.color, name: group.name }))
    }
    driver.look = (drawn) => {
      looks = drawn
    }
    connectGraph(host, driver, palette ? { palette } : {})
    await settled(host)
    return { hubs, looks: looks as NonNullable<typeof looks> }
  }

  inBrowser(
    'draws the notes in the ink, a held one in the accent, and each hub in the ink',
    async () => {
      const { hubs, looks } = await connected('ink')
      expect(looks.node('a').color).toBe('rgb(10, 10, 10)')
      expect(looks.node('held').color).toBe('rgb(0, 90, 220)')
      /* The hub reads a note without an outline, so a held note first in its group does not turn it blue. */
      expect(hubs.map((hub) => hub.color)).toEqual(['rgb(10, 10, 10)', 'rgb(10, 10, 10)'])
    },
  )

  inBrowser('pings a note in its tone’s color, the accent where none is given', async () => {
    const host = (await mount(
      `<helix-headless-graph label="Notes" style="${TOKENS}"><div></div></helix-headless-graph>`,
    )) as Frame
    host.nodes = [{ group: 'work', id: 'a', label: 'Alpha' }]
    host.links = []
    await host.updateComplete
    const { driver } = recording()
    const pinged: [string, string, boolean][] = []
    driver.ping = (id, color, animate) => {
      pinged.push([id, color, animate])
    }
    const connection = connectGraph(host, driver)
    await settled(host)
    connection.ping('a')
    connection.ping('a', 'danger')
    expect(pinged).toEqual([
      ['a', 'rgb(0, 90, 220)', true],
      ['a', 'rgb(220, 0, 0)', true],
    ])
    /* A reader who asks for less motion gets a ring that fades where it stands. */
    const matchMediaWas = globalThis.matchMedia
    globalThis.matchMedia = ((query: string) =>
      ({ matches: query.includes('reduce') }) as MediaQueryList) as typeof matchMedia
    try {
      connection.ping('a')
    } finally {
      globalThis.matchMedia = matchMediaWas
    }
    expect(pinged.at(-1)).toEqual(['a', 'rgb(0, 90, 220)', false])
    connection.disconnect()
    connection.ping('a')
    expect(pinged).toHaveLength(3)
  })

  inBrowser('is off unless asked: the groups keep their series colors', async () => {
    const { hubs, looks } = await connected()
    expect(looks.node('a').color).not.toBe('rgb(10, 10, 10)')
    expect(new Set(hubs.map((hub) => hub.color)).size).toBe(2)
  })
})
