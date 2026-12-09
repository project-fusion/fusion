import { describe, expect, test } from 'bun:test'
import {
  placeBar,
  placeBarClear,
  readBoxes,
  tagCorner,
  tagSide,
  unionOf,
  writeBoxes,
} from './geometry.js'

describe('reading boxes', () => {
  test('reads the short form, four numbers to a box, boxes separated by commas', () => {
    expect(readBoxes('40 120 600 48, 40 168 420 48')).toEqual([
      { height: 48, width: 600, x: 40, y: 120 },
      { height: 48, width: 420, x: 40, y: 168 },
    ])
  })

  test('reads JSON, an array or one box', () => {
    expect(readBoxes('[{"x":1,"y":2,"width":3,"height":4}]')).toEqual([
      { height: 4, width: 3, x: 1, y: 2 },
    ])
    expect(readBoxes('{"x":1,"y":2,"width":3,"height":4}')).toHaveLength(1)
  })

  test('drops what is not a box, and reads nothing from nothing', () => {
    expect(readBoxes('1 2 3, 4 5 6 7')).toEqual([{ height: 7, width: 6, x: 4, y: 5 }])
    expect(readBoxes('[{"x":1}]')).toEqual([])
    expect(readBoxes('{broken')).toEqual([])
    expect(readBoxes(null)).toEqual([])
    expect(readBoxes('  ')).toEqual([])
  })

  test('writes the short form it reads', () => {
    const boxes = [{ height: 48, width: 600, x: 40, y: 120 }]
    expect(readBoxes(writeBoxes(boxes))).toEqual(boxes)
  })
})

describe('the union of line boxes', () => {
  test('is one rectangle around every line of a wrapped heading', () => {
    /* A centered title on three lines: the middle one is the longest. */
    const lines = [
      { height: 40, width: 300, x: 100, y: 10 },
      { height: 40, width: 420, x: 40, y: 50 },
      { height: 40, width: 180, x: 160, y: 90 },
    ]
    expect(unionOf(lines)).toEqual({ height: 120, width: 420, x: 40, y: 10 })
  })

  test('leaves out the empty box a line break measures as, and is nothing for none', () => {
    expect(
      unionOf([
        { height: 0, width: 0, x: 0, y: 0 },
        { height: 20, width: 50, x: 10, y: 30 },
      ]),
    ).toEqual({ height: 20, width: 50, x: 10, y: 30 })
    expect(unionOf([])).toBeUndefined()
  })
})

describe('the edge a tag sits on', () => {
  const title = { height: 80, width: 400, x: 40, y: 200 }

  test('is the top edge where nothing is above', () => {
    expect(tagSide(title, [], 14)).toBe('top')
  })

  test('is the bottom edge where another field sits right above', () => {
    const eyebrow = { height: 20, width: 300, x: 90, y: 178 }
    expect(tagSide(title, [eyebrow], 14)).toBe('bottom')
  })

  test('stays on top where the field above ends before the tag reaches it', () => {
    const eyebrow = { height: 20, width: 300, x: 90, y: 150 }
    expect(tagSide(title, [eyebrow], 14)).toBe('top')
  })

  test('is the bottom edge where the tag would rise under the fixed header', () => {
    expect(tagSide(title, [], 14, 190)).toBe('bottom')
    expect(tagSide(title, [], 14, 186)).toBe('top')
  })
})

describe('placing the format bar', () => {
  const bounds = { height: 800, width: 1000, x: 0, y: 0 }
  const size = { height: 40, width: 200 }

  test('centers it above the selection', () => {
    const anchor = { height: 20, width: 100, x: 400, y: 300 }
    expect(placeBar(anchor, size, bounds, 8)).toEqual({ side: 'above', x: 350, y: 252 })
  })

  test('puts it below where above would rise past the top', () => {
    const anchor = { height: 20, width: 100, x: 400, y: 30 }
    expect(placeBar(anchor, size, bounds, 8)).toEqual({ side: 'below', x: 350, y: 58 })
  })

  test('keeps it inside the overlay across', () => {
    expect(placeBar({ height: 20, width: 40, x: 0, y: 300 }, size, bounds, 8).x).toBe(0)
    expect(placeBar({ height: 20, width: 40, x: 980, y: 300 }, size, bounds, 8).x).toBe(800)
  })
})

describe('the corner a field tag takes', () => {
  const bounds = { height: 800, width: 390, x: 0, y: 0 }
  const title = { height: 100, width: 300, x: 40, y: 100 }
  const tag = { height: 16, width: 40 }

  test('is the top right corner where nothing is there', () => {
    expect(tagCorner(title, tag, 8, [], bounds)).toEqual({ edge: 'top', side: 'right' })
  })

  test('moves along the top edge before it drops to the bottom', () => {
    const tools = { height: 30, width: 120, x: 230, y: 70 }
    expect(tagCorner(title, tag, 8, [tools], bounds)).toEqual({ edge: 'top', side: 'left' })
  })

  test('drops to the bottom where the whole top band is covered', () => {
    const above = { height: 20, width: 390, x: 0, y: 80 }
    expect(tagCorner(title, tag, 8, [above], bounds)).toEqual({ edge: 'bottom', side: 'right' })
  })

  test('where every corner is crowded, takes the one that covers least', () => {
    const tools = { height: 40, width: 150, x: 200, y: 60 }
    const above = { height: 20, width: 200, x: 0, y: 70 }
    const below = { height: 40, width: 390, x: 0, y: 200 }
    /* Top right covers the tools whole; top left covers only the corner of a field. */
    expect(tagCorner(title, tag, 8, [tools, above, below], bounds)).toEqual({
      edge: 'top',
      side: 'left',
    })
  })

  test('keeps off another field below and the fixed header above', () => {
    const lede = { height: 20, width: 150, x: 200, y: 200 }
    const header = { ...bounds, height: 700, y: 100 }
    expect(tagCorner(title, tag, 8, [lede], header)).toEqual({ edge: 'bottom', side: 'left' })
  })
})

describe('placing the format bar clear of text', () => {
  const bounds = { height: 800, width: 390, x: 0, y: 0 }
  const size = { height: 36, width: 160 }
  const field = { height: 60, width: 330, x: 20, y: 100 }
  const selection = { height: 20, width: 100, x: 120, y: 100 }

  test('sits above the selection where that covers nothing', () => {
    expect(placeBarClear(selection, field, size, bounds, 8, []).y).toBe(56)
  })

  test('goes below the field where a heading is above and the field has lines below', () => {
    const heading = { height: 30, width: 330, x: 20, y: 60 }
    const lines = [
      { height: 20, width: 330, x: 20, y: 120 },
      { height: 20, width: 200, x: 20, y: 140 },
    ]
    expect(placeBarClear(selection, field, size, bounds, 8, [heading, ...lines])).toEqual({
      side: 'below',
      x: 90,
      y: 168,
    })
  })
})

describe('the corner a block tag takes', () => {
  const bounds = { height: 900, width: 390, x: 0, y: 0 }
  const hero = { height: 600, width: 390, x: 0, y: 40 }
  const tag = { height: 24, width: 60 }

  test('is inside the top left corner where nothing is there', () => {
    expect(tagCorner(hero, tag, 0, [], bounds, 'inside')).toEqual({ edge: 'top', side: 'left' })
  })

  test('moves to the top right where a field starts at the top left', () => {
    const eyebrow = { height: 40, width: 280, x: 40, y: 44 }
    const tools = { height: 34, width: 130, x: 252, y: 48 }
    expect(tagCorner(hero, tag, 0, [eyebrow], bounds, 'inside')).toEqual({
      edge: 'top',
      side: 'right',
    })
    expect(tagCorner(hero, tag, 0, [eyebrow, tools], bounds, 'inside')).toEqual({
      edge: 'bottom',
      side: 'left',
    })
  })

  test('keeps to the bottom edge under the header even where the tag is too tall to fit', () => {
    const tall = { height: 300, width: 60 }
    const facts = { height: 200, width: 390, x: 0, y: 400 }
    expect(tagCorner(facts, tall, 0, [], { ...bounds, height: 0, y: 450 }, 'inside').edge).toBe(
      'bottom',
    )
  })

  test('sits at the foot of the overlay where the block runs past it', () => {
    /* Folio's studio at 390: an eyebrow across the hero's top, and the
       inspector sheet covering the frame below 392. */
    const shown = { height: 317, width: 390, x: 0, y: 75 }
    const block = { height: 314.1, width: 300.9, x: 47.9, y: 91 }
    const eyebrow = { height: 30, width: 270.8, x: 59.6, y: 91 }
    expect(tagCorner(block, { height: 24, width: 44.5 }, 0, [eyebrow], shown, 'inside')).toEqual({
      edge: 'bottom',
      side: 'left',
    })
  })

  test('drops to the bottom where the fixed header covers the top', () => {
    expect(tagCorner(hero, tag, 0, [], { ...bounds, height: 800, y: 100 }, 'inside')).toEqual({
      edge: 'bottom',
      side: 'left',
    })
  })
})
