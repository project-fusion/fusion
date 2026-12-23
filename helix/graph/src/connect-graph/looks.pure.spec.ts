import { describe, expect, test } from 'bun:test'
import { reachOf } from '@fusion.dev/helix-core/graph'
import { COOL, type GraphColors, looksOf, mixRgb, TEMPER } from './looks.js'

const colors: GraphColors = {
  accent: 'rgb(200, 0, 200)',
  danger: 'rgb(220, 0, 0)',
  ground: 'rgb(0, 0, 0)',
  info: 'rgb(0, 120, 220)',
  ink: 'rgb(250, 250, 250)',
  line: 'rgb(100, 100, 100)',
  muted: 'rgb(150, 150, 150)',
  overlay: 'rgb(40, 40, 40)',
  primary: 'rgb(0, 0, 255)',
  series: ['rgb(255, 0, 0)', 'rgb(0, 255, 0)'],
  success: 'rgb(0, 160, 0)',
  warning: 'rgb(220, 160, 0)',
}

const RED = mixRgb(mixRgb('rgb(255, 0, 0)', colors.muted, TEMPER), colors.primary, COOL)
const GREEN = mixRgb(mixRgb('rgb(0, 255, 0)', colors.muted, TEMPER), colors.primary, COOL)

const groups: Record<string, string | undefined> = { a: 'work', b: 'home', c: undefined, d: 'work' }

const looks = (selected?: string, near: string[] = [], shown?: string[]) =>
  looksOf({
    colors,
    groups: ['work', 'home', 'work'],
    near: new Set(near),
    noteOf: (id: string) => ({ group: groups[id] }),
    selected,
    shown: shown ? new Set(shown) : undefined,
  })

describe('mixRgb', () => {
  test('moves one color toward another by the amount', () => {
    expect(mixRgb('rgb(0, 0, 0)', 'rgb(200, 100, 50)', 0.5)).toBe('rgb(100, 50, 25)')
  })
})

describe('looksOf', () => {
  test('names the note the keys are on and keeps its color, where the selection fades the rest', () => {
    const drawn = looksOf({
      colors,
      groups: ['work', 'home', 'work'],
      keyed: 'd',
      near: new Set(['b']),
      noteOf: (id: string) => ({ group: groups[id] }),
      selected: 'a',
      shown: undefined,
    })
    expect(drawn.keyed).toBe('d')
    expect(drawn.node('d')).toMatchObject({
      color: GREEN,
      keyed: true,
      label: 'always',
      raised: true,
    })
    expect(drawn.node('c')).toMatchObject({ keyed: false, label: 'never' })
  })

  test('names every note where there is room while nothing is selected', () => {
    expect(looks().node('d').label).toBe('room')
  })

  test('colors each group from the series in the order of the groups’ names', () => {
    expect(looks().node('b').color).toBe(RED)
    expect(looks().node('a').color).toBe(GREEN)
    expect(looks().node('c').color).toBe(colors.muted)
  })

  test('draws the selected note glowing in its own color, its neighbors named, and the rest faded', () => {
    const drawn = looks('a', ['b'])
    expect(drawn.node('a')).toMatchObject({
      color: GREEN,
      glow: 1,
      hidden: false,
      label: 'always',
      raised: true,
      selected: true,
    })
    expect(drawn.node('b')).toMatchObject({
      color: RED,
      glow: 0,
      hidden: false,
      label: 'room',
      raised: true,
      selected: false,
    })
    /* On this black ground a faded note moves less of the way, so it stays in the drawing. */
    expect(drawn.node('d').color).toBe(mixRgb(GREEN, colors.ground, 0.42))
    expect(drawn.node('d').label).toBe('never')
    /* On a light ground, the usual 0.6. */
    const light = looksOf({
      colors: { ...colors, ground: 'rgb(255, 255, 255)' },
      groups: ['work', 'home', 'work'],
      near: new Set(['b']),
      noteOf: (id: string) => ({ group: groups[id] }),
      selected: 'a',
      shown: undefined,
    })
    expect(light.node('d').color).toBe(mixRgb(GREEN, 'rgb(255, 255, 255)', 0.6))
  })

  test('steps a link at rest back further the more links the graph draws', () => {
    const at = (links: number) =>
      looksOf({
        colors,
        groups: ['work'],
        links,
        near: new Set(),
        noteOf: () => ({ group: 'work' }),
        selected: undefined,
        shown: undefined,
      }).link('a', 'b').color
    /* The link's own color, the group's, mixed toward the ground: less of it in a dense graph. */
    const red = (color: string) => Number(color.match(/\d+/)?.[0])
    expect(red(at(20))).toBeGreaterThan(red(at(500)))
    expect(red(at(500))).toBeGreaterThan(red(at(5000)))
    expect(at(5000)).toBe(at(100000))
  })

  test('raises the links that touch the selected note, and hides what depth leaves out', () => {
    const drawn = looks('a', ['b'], ['a', 'b'])
    expect(drawn.link('a', 'b')).toEqual({ color: GREEN, hidden: false, raised: true })
    expect(drawn.link('b', 'd').hidden).toBe(true)
    expect(drawn.node('d').hidden).toBe(true)
  })

  test('raises the links a reach goes along, where one is given, the far ones as well', () => {
    const links = [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
    ]
    const reached = reachOf('c', links, 'upstream')
    const lit = looksOf({
      along: reached.along,
      colors,
      groups: [],
      near: reached.near,
      noteOf: () => undefined,
      selected: 'c',
      shown: undefined,
    })
    expect(lit.link('a', 'b').raised).toBe(true)
    expect(lit.node('a').raised).toBe(true)
    expect(looks('c', ['b']).link('a', 'b').raised).toBe(false)
  })

  test('a note’s tone colors it over its group, and its shape and material are passed on', () => {
    const drawn = looksOf({
      colors,
      groups: ['work'],
      near: new Set(),
      noteOf: () => ({ group: 'work', material: 'glass', shape: 'diamond', tone: 'danger' }),
      selected: undefined,
      shown: undefined,
    }).node('a')
    expect(drawn).toMatchObject({
      color: colors.danger,
      material: 'glass',
      shape: 'diamond',
      toned: true,
    })
  })

  test('marks a note colored by its group as not toned', () => {
    expect(looks().node('a').toned).toBeUndefined()
  })
})

describe('the ink palette', () => {
  const notes: Record<
    string,
    { emphasis?: 'outlined'; group?: string; tone?: 'neutral' | 'warning' | 'danger' }
  > = {
    a: { group: 'work' },
    b: { group: 'home' },
    c: {},
    contested: { group: 'home', tone: 'warning' },
    held: { emphasis: 'outlined', group: 'work' },
    quiet: { group: 'work', tone: 'neutral' },
  }
  const inked = (selected?: string, near: string[] = []) =>
    looksOf({
      colors,
      groups: ['work', 'home', 'work'],
      near: new Set(near),
      noteOf: (id: string) => notes[id],
      palette: 'ink',
      selected,
      shown: undefined,
    })

  test('draws every note in the ink, whatever its group, and one in no group too', () => {
    expect(inked().node('a').color).toBe(colors.ink)
    expect(inked().node('b').color).toBe(colors.ink)
    expect(inked().node('c').color).toBe(colors.ink)
  })

  test('draws the notes that ask for a look in the accent: a tone, or an outline', () => {
    expect(inked().node('held').color).toBe(colors.accent)
    expect(inked().node('contested').color).toBe(colors.accent)
    /* `neutral` asks for less, not more, and keeps the muted ink. */
    expect(inked().node('quiet').color).toBe(colors.muted)
  })

  test('draws the selected note, and the links it lights, in the accent', () => {
    const drawn = inked('a', ['b'])
    expect(drawn.node('a')).toMatchObject({ color: colors.accent, glow: 1, selected: true })
    expect(drawn.link('a', 'b')).toMatchObject({ color: colors.accent, raised: true })
    /* And the ring a renderer draws round it is the accent, where under `series` it is the ink. */
    expect(drawn.mark).toBe(colors.accent)
    expect(looks('a').mark).toBe(colors.ink)
    /* Its neighbors keep the ink, and the rest fade from the ink toward the ground. */
    expect(drawn.node('b').color).toBe(colors.ink)
    expect(drawn.node('c').color).toBe(mixRgb(colors.ink, colors.ground, 0.42))
  })

  test('marks a note that asks for a look as toned, so a renderer that grays the rest keeps its color', () => {
    expect(inked().node('held').toned).toBe(true)
    expect(inked().node('contested').toned).toBe(true)
    expect(inked().node('a').toned).toBeUndefined()
    expect(inked().node('quiet').toned).toBeUndefined()
  })

  test('draws a selected neutral note in the accent too, and fades the rest from their own', () => {
    const drawn = inked('quiet')
    expect(drawn.node('quiet').color).toBe(colors.accent)
    expect(drawn.node('held').color).toBe(mixRgb(colors.accent, colors.ground, 0.42))
  })

  test('is not the default: a graph that names no palette keeps its groups in their series', () => {
    expect(looks().node('b').color).toBe(RED)
    expect(looks('a').node('a').color).toBe(GREEN)
  })
})
