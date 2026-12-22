import { describe, expect, test } from 'bun:test'
import { BackdropPress } from './backdrop-press.js'

const panel = {
  getBoundingClientRect: () => ({ bottom: 300, left: 100, right: 300, top: 100 }),
} as unknown as HTMLElement
const inside = {} as HTMLElement

const at = (x: number, y: number, target: HTMLElement = panel): PointerEvent =>
  ({ clientX: x, clientY: y, target }) as unknown as PointerEvent

const press = (from: PointerEvent, to: PointerEvent): boolean => {
  const one = new BackdropPress(() => panel)
  one.handleEvent(from)
  return one.ended(to)
}

describe('BackdropPress', () => {
  test('is a press that begins and ends on the backdrop', () => {
    expect(press(at(10, 10), at(12, 10))).toBe(true)
  })

  test('is not a selection that began in the panel and ended outside it', () => {
    expect(press(at(150, 150, inside), at(10, 10))).toBe(false)
    /* The panel's own padding has the dialog as its target too. */
    expect(press(at(105, 105), at(10, 10))).toBe(false)
  })

  test('is not a press that ends in the panel', () => {
    expect(press(at(10, 10), at(150, 150))).toBe(false)
    expect(press(at(10, 10), at(150, 150, inside))).toBe(false)
  })

  test('is judged by its end alone where nothing was pressed first', () => {
    const one = new BackdropPress(() => panel)
    expect(one.ended(at(10, 10))).toBe(true)
    one.handleEvent(at(150, 150, inside))
    expect(one.ended(at(10, 10))).toBe(false)
    /* A press that has ended says nothing about the next click. */
    expect(one.ended(at(10, 10))).toBe(true)
  })
})
