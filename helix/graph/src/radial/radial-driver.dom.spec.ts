import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import type { GraphLooks, NodeLook } from '../connect-graph/looks.js'

let radialDriver: typeof import('./radial-driver.js').radialDriver
let rowsOf: typeof import('./radial-driver.js').rowsOf

beforeAll(async () => {
  registerDom()
  ;({ radialDriver, rowsOf } = await import('./radial-driver.js'))
})

/* The drawing, after the connector has handed the driver a graph and its
 * groups. The layout is held by `geometry.pure.spec.ts`; what is here is what
 * the driver writes into the page and how it answers the frame. */

const looksOf = (
  over: Partial<Record<string, Partial<NodeLook>>> = {},
  raised: string[] = [],
): GraphLooks => ({
  colorOf: () => 'rgb(40, 120, 200)',
  font: 'Inter',
  ground: 'rgb(250, 250, 250)',
  ink: 'rgb(10, 10, 10)',
  link: (source, target) => ({
    color: 'rgb(0, 0, 255)',
    hidden: false,
    raised: raised.includes(source) || raised.includes(target),
  }),
  node: (id) => ({
    color: 'rgb(40, 120, 200)',
    glow: 0,
    hidden: false,
    label: 'room',
    raised: false,
    selected: false,
    ...over[id],
  }),
  overlay: 'rgb(255, 255, 255)',
  quiet: 'rgb(90, 90, 90)',
})

const nodes = [
  { id: 'trust', label: 'Only a person raises trust', size: 2, x: 0, y: 0 },
  { id: 'hosted', label: 'Hosted team memory', size: 2, x: 0, y: 0 },
  { id: 'border', label: 'Light borders match Helix', size: 1, x: 0, y: 0 },
  { id: 'free', label: 'Free AI is $0.20 a day', size: 1, x: 0, y: 0 },
]

const links = [
  { source: 'trust', target: 'hosted' },
  { source: 'hosted', target: 'border' },
]

const groups = [
  { color: 'rgb(10, 10, 10)', faded: false, ids: ['free'], name: 'Company' },
  { color: 'rgb(200, 60, 60)', faded: false, ids: ['trust', 'hosted'], name: 'Cortex' },
  { color: 'rgb(60, 60, 200)', faded: false, ids: ['border'], name: 'Helix' },
]

const drawn = (over: Partial<Record<string, Partial<NodeLook>>> = {}, raised: string[] = []) => {
  const box = document.createElement('div')
  document.body.append(box)
  const driver = radialDriver(box, { center: 'Company' })
  driver.groups?.(groups)
  driver.draw({ links, nodes })
  driver.look(looksOf(over, raised))
  const svg = box.querySelector('svg') as SVGSVGElement
  const layer = (name: string) => svg.querySelector(`[data-layer="${name}"]`) as SVGGElement
  return { box, driver, layer, svg }
}

describe('radialDriver', () => {
  test('draws an SVG in the box, hidden from a reader, who reads the frame’s list', () => {
    const { svg } = drawn()
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('viewBox')?.split(' ')).toHaveLength(4)
  })

  test('draws a hub for each group with how many notes it holds, and the center group’s in the middle', () => {
    const { layer } = drawn()
    const hubs = [...layer('hubs').querySelectorAll('[data-hub]')]
    expect(hubs.map((hub) => hub.getAttribute('data-hub')).sort()).toEqual([
      'Company',
      'Cortex',
      'Helix',
    ])
    const cortex = hubs.find((hub) => hub.getAttribute('data-hub') === 'Cortex')
    expect(cortex?.querySelector('[data-count]')?.textContent).toBe('2')
    expect(cortex?.querySelector('text')?.textContent).toContain('Cortex')
    const company = hubs
      .find((hub) => hub.getAttribute('data-hub') === 'Company')
      ?.querySelector('rect')
    const middle = Number(company?.getAttribute('x')) + Number(company?.getAttribute('width')) / 2
    expect(middle).toBeCloseTo(0)
  })

  test('lays its notes out itself, whatever place they came with, each joined to its hub by a spoke', () => {
    const { layer } = drawn()
    const dots = [...layer('notes').querySelectorAll('[data-id]')]
    expect(dots).toHaveLength(4)
    const trust = dots
      .find((dot) => dot.getAttribute('data-id') === 'trust')
      ?.querySelectorAll('circle')[1]
    /* Cortex is the first group on the ring, straight up, so its notes sit above the middle. */
    expect(Number(trust?.getAttribute('cy'))).toBeLessThan(0)
    /* A spoke for each note, and one from the middle to each hub on the ring. */
    expect(layer('spokes').querySelectorAll('line')).toHaveLength(6)
  })

  test('draws no links at rest, and the selection’s links when a note is selected', () => {
    const rest = drawn()
    expect(rest.layer('links').children).toHaveLength(0)
    const selected = drawn({ hosted: { selected: true } }, ['hosted'])
    const paths = selected.layer('links').querySelectorAll('path')
    /* Two links, each a halo of the ground under the line. */
    expect(paths).toHaveLength(4)
    expect(paths[0]?.getAttribute('d')).toBe(paths[1]?.getAttribute('d'))
    expect(Number(paths[0]?.getAttribute('stroke-width'))).toBeGreaterThan(
      Number(paths[1]?.getAttribute('stroke-width')),
    )
    /* Each is a curve, bowed clear of its hub. */
    expect(paths[1]?.getAttribute('d')).toContain('C')
  })

  test('rings the selected note in the page’s ink and names it', () => {
    const { layer } = drawn({ trust: { label: 'always', selected: true } })
    const dot = layer('notes').querySelector('[data-id="trust"]')
    expect(dot?.querySelector('circle[stroke="rgb(10, 10, 10)"]')).not.toBeNull()
    expect(layer('names').textContent).toContain('Only a person raises trust')
  })

  test('measures a name as the drawing draws it, so each plate is as wide as its text', () => {
    /* A browser draws a name at a fraction of a pixel wider than any estimate by its characters: here, 0.9 of its size a character, against the estimate's 0.56. */
    const text = Object.getPrototypeOf(
      document.createElementNS('http://www.w3.org/2000/svg', 'text'),
    ) as { getComputedTextLength?: () => number }
    const own = Object.hasOwn(text, 'getComputedTextLength')
    const before = text.getComputedTextLength
    text.getComputedTextLength = function (this: SVGTextElement) {
      return (this.textContent ?? '').length * Number(this.getAttribute('font-size')) * 0.9
    }
    try {
      const { layer } = drawn({ trust: { label: 'always', selected: true } })
      const plates = [...layer('names').querySelectorAll('rect')]
      expect(plates.length).toBeGreaterThan(0)
      for (const plate of plates) {
        const name = plate.nextElementSibling as SVGTextElement
        const wide = (name.textContent ?? '').length * Number(name.getAttribute('font-size')) * 0.9
        expect(Number(plate.getAttribute('width'))).toBeGreaterThanOrEqual(wide)
      }
    } finally {
      if (own && before) {
        text.getComputedTextLength = before
      } else {
        delete text.getComputedTextLength
      }
    }
  })

  test('tells the frame a press on a note, and moves in on a group pressed at its hub', () => {
    const { driver, layer } = drawn()
    const pressed: (string | undefined)[] = []
    driver.onPress?.((id) => pressed.push(id))
    const press = (target: Element | null | undefined) => {
      target?.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }),
      )
      target?.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }),
      )
    }
    press(layer('notes').querySelector('[data-id="border"] circle'))
    expect(pressed).toEqual(['border'])
    press(layer('hubs').querySelector('[data-hub="Cortex"] rect'))
    expect(driver.focused()).toBe('Cortex')
    /* The hub of the group in view takes its color, and pressing it again goes back to the ring. */
    expect(layer('hubs').querySelector('[data-hub="Cortex"] rect')?.getAttribute('fill')).toBe(
      'rgb(200, 60, 60)',
    )
    press(layer('hubs').querySelector('[data-hub="Cortex"] rect'))
    expect(driver.focused()).toBeUndefined()
  })

  test('in a focused group, hides the others and opens its notes as a column, each named after its dot', () => {
    const { driver, layer } = drawn()
    const at = (id: string): string | null | undefined =>
      layer('notes').querySelector(`[data-id="${id}"] circle`)?.getAttribute('cx')
    const ringed = [at('trust'), at('hosted')]
    driver.focus('Cortex', false)
    expect(layer('notes').querySelector('[data-id="border"]')).toBeNull()
    /* Opened beside the hub: the group's notes stand as far from it as each other, in one
       column on a narrow box or mirrored either side of it on a wide one, apart from where
       the ring put them. */
    const pill = layer('hubs').querySelector('[data-hub="Cortex"] rect')
    const hubX = Number(pill?.getAttribute('x')) + Number(pill?.getAttribute('width')) / 2
    expect(Math.abs(Number(at('trust')) - hubX)).toBeCloseTo(
      Math.abs(Number(at('hosted')) - hubX),
      6,
    )
    expect(layer('names').textContent).toContain('Hosted team')
    expect(layer('names').textContent).toContain('Only a person')
    driver.focus(undefined, false)
    expect([at('trust'), at('hosted')]).toEqual(ringed)
  })

  test('offers a way back to every group on the canvas while a group is focused', () => {
    const { box, driver } = drawn()
    const back = box.querySelector('[data-radial-back]') as HTMLButtonElement
    expect(back.hidden).toBe(true)
    driver.focus('Cortex', false)
    expect(back.hidden).toBe(false)
    expect(back.textContent).toBe('Back to All Groups')
    back.click()
    expect(driver.focused()).toBeUndefined()
    expect(back.hidden).toBe(true)
  })

  test('on a phone, a selection opens its group with its links from other groups below it', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company' })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 390, 300)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf({ border: { raised: true }, hosted: { selected: true } }, ['hosted']))
    const layer = (name: string) => svg.querySelector(`[data-layer="${name}"]`) as SVGGElement
    expect(driver.focused()).toBe('Cortex')
    const y = (id: string): number =>
      Number(layer('notes').querySelector(`[data-id="${id}"] circle`)?.getAttribute('cy'))
    /* The linked note from Helix joins the column below Cortex's own, named, with its link drawn. */
    expect(layer('notes').querySelector('[data-id="border"]')).not.toBeNull()
    expect(y('border')).toBeGreaterThan(Math.max(y('trust'), y('hosted')))
    expect(layer('names').textContent).toContain('Light borders')
    expect(layer('links').querySelectorAll('path').length).toBeGreaterThan(0)
  })

  test('never focuses the center group, which is the ring’s middle', () => {
    const { driver } = drawn()
    driver.focus('Company', false)
    expect(driver.focused()).toBeUndefined()
  })

  test('tells the frame where it put every note once it has laid them out', async () => {
    const { driver } = drawn()
    const told = await new Promise<ReadonlyMap<string, { x: number; y: number }>>((done) => {
      driver.settle?.(new Set(['free']), (positions) => done(positions))
    })
    expect([...told.keys()].sort()).toEqual(['border', 'free', 'hosted', 'trust'])
  })

  test('takes itself out of the box when it stops', () => {
    const { box, driver } = drawn()
    driver.stop?.()
    expect(box.querySelector('svg')).toBeNull()
  })
})

describe('rowsOf', () => {
  test('keeps a short name on one row, and breaks a long one between words into two', () => {
    expect(rowsOf('Hosted team memory', 400)).toEqual(['Hosted team memory'])
    const rows = rowsOf(
      'Only a person at the terminal can raise trust, and consolidation reads each level apart',
      200,
    )
    expect(rows).toHaveLength(2)
    expect(rows[1]?.endsWith('…')).toBe(true)
  })
})
