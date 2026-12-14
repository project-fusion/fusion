import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { fitEntries, found } from './overflow.js'

beforeAll(() => {
  registerDom()
})

/**
 * Entries laid out as a wrapping row would lay them out, `width` pixels
 * across and 24 tall with 4 between, read from their `hidden`, since
 * happy-dom lays nothing out.
 */
const row = (widths: readonly number[], moreWidth: number, room: number) => {
  const all = [...widths, moreWidth].map(() => document.createElement('span'))
  const more = all.at(-1) as HTMLElement
  const entries = all.slice(0, -1)
  for (const [index, element] of all.entries()) {
    element.getBoundingClientRect = () => {
      let x = 0
      let y = 0
      for (const [at, one] of all.entries()) {
        if (one.hidden) {
          continue
        }
        const width = at === all.length - 1 ? moreWidth : (widths[at] ?? 0)
        if (x > 0 && x + width > room) {
          x = 0
          y += 28
        }
        if (at === index) {
          return { bottom: y + 24, height: 24, left: x, right: x + width, top: y, width } as DOMRect
        }
        x += width + 4
      }
      return { bottom: 0, height: 0, left: 0, right: 0, top: 0, width: 0 } as DOMRect
    }
  }
  return { entries, more }
}

describe('fitting a legend to its lines', () => {
  test('keeps every entry, and hides "+N more", where they fit', () => {
    const { entries, more } = row([60, 60, 60], 50, 400)
    expect(fitEntries(entries, more, 1)).toBe(3)
    expect(more.hidden).toBe(true)
    expect(entries.every((entry) => !entry.hidden)).toBe(true)
  })

  test('keeps the most entries that leave "+N more" on the last line', () => {
    /* 96 a step: four fit in 400, and three leave room for a 50 wide button. */
    const { entries, more } = row([92, 92, 92, 92, 92, 92], 50, 400)
    expect(fitEntries(entries, more, 1)).toBe(3)
    expect(entries.map((entry) => entry.hidden)).toEqual([false, false, false, true, true, true])
    expect(more.hidden).toBe(false)
  })

  test('takes more lines where it is given more', () => {
    const { entries, more } = row([92, 92, 92, 92, 92, 92, 92, 92, 92, 92], 50, 400)
    expect(fitEntries(entries, more, 2)).toBe(7)
  })

  test('leaves only "+N more" where not even one entry fits beside it', () => {
    const { entries, more } = row([380, 380], 50, 400)
    expect(fitEntries(entries, more, 1)).toBe(0)
    expect(more.hidden).toBe(false)
  })
})

describe('finding an entry', () => {
  const entries = [{ name: 'Platform' }, { name: 'Résumés' }, { name: 'Payments' }]

  test('matches part of a name, ignoring case and accents', () => {
    expect(found(entries, 'PAY').map((entry) => entry.name)).toEqual(['Payments'])
    expect(found(entries, 'resum').map((entry) => entry.name)).toEqual(['Résumés'])
  })

  test('an empty or blank field keeps them all', () => {
    expect(found(entries, '  ')).toHaveLength(3)
  })
})
