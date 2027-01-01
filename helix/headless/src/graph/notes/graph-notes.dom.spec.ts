import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/* A Graph's search and list, drawn in a `GraphNotes` elsewhere on the page. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../stage/index.js')
})

type Graph = Updatable & { active: string; links: unknown[]; nodes: unknown[] }

const NODES = ['Alpha', 'Beta', 'Gamma'].map((label) => ({ id: label.toLowerCase(), label }))

const pair = async (notes = 1, attributes = 'no-panel') => {
  const box = (await mount(`<div>
    <helix-headless-graph id="g" label="Notes" ${attributes}><div></div></helix-headless-graph>
    ${'<helix-headless-graph-notes for="g"></helix-headless-graph-notes>'.repeat(notes)}
  </div>`)) as HTMLElement
  const graph = box.querySelector('helix-headless-graph') as unknown as Graph
  const places = [...box.querySelectorAll('helix-headless-graph-notes')] as Updatable[]
  graph.nodes = NODES
  graph.links = [{ source: 'alpha', target: 'beta' }]
  await still(graph, ...places)
  return { box, graph, places }
}

const still = async (...elements: Updatable[]): Promise<void> => {
  for (let pass = 0; pass < 4; pass++) {
    for (const element of elements) {
      await settle(element)
    }
  }
}

const names = (place: Element): string[] =>
  [...(place.shadowRoot?.querySelectorAll('[part="note-name"]') ?? [])].map(
    (one) => one.textContent ?? '',
  )

const press = (target: Element | null, key: string): boolean =>
  target?.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
  ) ?? false

describe('notes placed outside the frame', () => {
  /* A server cannot see the notes, so its frame holds the list, and Lit throws
     where the render that hydrates it holds something else. */
  test('ready before a server’s frame has hydrated, take the list after that render', async () => {
    const box = await mount(
      '<div><helix-headless-graph-notes for="g"></helix-headless-graph-notes></div>',
    )
    const place = box.querySelector('helix-headless-graph-notes') as Updatable
    await settle(place)
    const graph = document.createElement('helix-headless-graph') as unknown as Graph & {
      addController: (one: { hostUpdated: () => void }) => void
      placeNotes: (place: Element) => void
    }
    graph.id = 'g'
    graph.attachShadow({ mode: 'open' })
    graph.nodes = NODES
    const frames: boolean[] = []
    graph.addController({ hostUpdated: () => frames.push(part(graph, 'panel') !== null) })
    box.append(graph)
    graph.placeNotes(place)
    await still(graph, place)
    expect(frames[0]).toBe(true)
    expect(part(graph, 'panel')).toBeNull()
    expect(names(place)).toEqual(['Alpha', 'Beta', 'Gamma'])
  })

  test('hold the list, and the frame leaves out its own and the button', async () => {
    const { graph, places } = await pair()
    expect(names(places[0] as Element)).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(part(graph, 'panel')).toBeNull()
    expect(part(graph, 'notes-toggle')).toBeNull()
    expect(part(graph, 'list')).toBeNull()
  })

  test('take the list from a frame that drew one beside the drawing', async () => {
    const { graph, places } = await pair(1, '')
    expect(names(places[0] as Element)).toHaveLength(3)
    expect(part(graph, 'panel')).toBeNull()
  })

  test('select through the frame, and name their references in their own tree', async () => {
    const { graph, places } = await pair()
    const place = places[0] as Updatable
    press(part(place, 'list'), 'ArrowDown')
    press(part(place, 'list'), 'Enter')
    await still(graph, place)
    expect(graph.active).toBe('beta')
    /* The selected note leads, then the one linked to it. */
    expect(names(place)).toEqual(['Beta', 'Alpha', 'Gamma'])
    const root = place.shadowRoot as ShadowRoot
    const list = part(place, 'list') as Element
    const field = part(place, 'search-field') as Element
    expect(root.getElementById(field.getAttribute('aria-controls') as string)).toBe(
      list as HTMLElement,
    )
    expect(
      root.getElementById(list.getAttribute('aria-activedescendant') as string)?.textContent,
    ).toContain('Beta')
  })

  test('narrow by the search', async () => {
    const { graph, places } = await pair()
    const place = places[0] as Updatable
    const field = part(place, 'search-field') as HTMLInputElement
    field.value = 'gam'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await still(graph, place)
    expect(names(place)).toEqual(['Gamma'])
  })

  test('give the list back when they leave', async () => {
    const { graph, places } = await pair()
    places[0]?.remove()
    await still(graph)
    expect(part(graph, 'panel')).not.toBeNull()
    expect(part(graph, 'notes-toggle')).not.toBeNull()
    expect(names(graph)).toHaveLength(3)
  })

  test('are empty where another holds the list, and take it when that one leaves', async () => {
    const { graph, places } = await pair(2)
    const [first, second] = places as [Updatable, Updatable]
    expect(names(first)).toHaveLength(3)
    expect(names(second)).toHaveLength(0)
    first.remove()
    await still(graph, second)
    expect(names(second)).toHaveLength(3)
    expect(part(graph, 'panel')).toBeNull()
  })

  test('are empty once the frame leaves the page', async () => {
    const { graph, places } = await pair()
    graph.remove()
    await still(places[0] as Updatable)
    expect(names(places[0] as Element)).toHaveLength(0)
  })

  test('are found when the frame comes after them', async () => {
    const box = (await mount(
      '<div><helix-headless-graph-notes for="later"></helix-headless-graph-notes></div>',
    )) as HTMLElement
    const place = box.firstElementChild as Updatable
    await still(place)
    const graph = document.createElement('helix-headless-graph') as unknown as Graph
    graph.id = 'later'
    graph.nodes = NODES
    box.append(graph)
    await new Promise((resolve) => setTimeout(resolve))
    await still(graph, place)
    expect(names(place)).toHaveLength(3)
  })
})

describe('F6 from the search field', () => {
  test('reaches the page, and other keys stay in the field', async () => {
    const { box, graph } = await pair(0, '')
    const heard: string[] = []
    box.addEventListener('keydown', (event) => heard.push((event as KeyboardEvent).key))
    press(part(graph, 'search-field'), 'F6')
    press(part(graph, 'search-field'), 'a')
    expect(heard).toEqual(['F6'])
  })
})
