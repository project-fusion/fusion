import { afterEach, beforeEach, expect, jest, test } from 'bun:test'
import { HELD, whenPreviewsDrawn } from './previews-drawn'

const real = Object.getOwnPropertyDescriptor(globalThis, 'document')

beforeEach(() => {
  jest.useFakeTimers()
})

afterEach(() => {
  jest.useRealTimers()
  if (real) {
    Object.defineProperty(globalThis, 'document', real)
  } else {
    Reflect.deleteProperty(globalThis, 'document')
  }
})

/** A page of previews, each `true` while its frame has drawn nothing. */
const page = (previews: boolean[], states = true, held: unknown[] = []) =>
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      querySelector: (selector: string) => {
        if (selector === `[${HELD}]`) {
          return held[0] ?? null
        }
        if (!selector.includes(':state(')) {
          return previews.length > 0 ? {} : null
        }
        if (!states) {
          throw new SyntaxError('not a valid selector')
        }
        return previews.includes(true) ? {} : null
      },
    },
  })

const counted = () => {
  let ran = 0
  const stop = whenPreviewsDrawn(() => ran++)
  return { ran: () => ran, stop }
}

test('a page with no preview waits for none', () => {
  page([])
  expect(counted().ran()).toBe(1)
})

test('waits for every preview, and runs once', () => {
  const previews = [true, true]
  page(previews)
  const { ran } = counted()
  jest.advanceTimersByTime(2000)
  previews[0] = false
  jest.advanceTimersByTime(2000)
  expect(ran()).toBe(0)
  previews[1] = false
  jest.advanceTimersByTime(2000)
  expect(ran()).toBe(1)
})

test('waits for the previews that are held only where it is asked to', () => {
  const held = [{}]
  page([false], true, held)
  let rest = 0
  let next = 0
  whenPreviewsDrawn(() => rest++, true)
  whenPreviewsDrawn(() => next++)
  jest.advanceTimersByTime(2000)
  expect([next, rest]).toEqual([1, 0])
  held.pop()
  jest.advanceTimersByTime(2000)
  expect(rest).toBe(1)
})

test('a browser that cannot say does not wait for good', () => {
  page([true], false)
  const { ran } = counted()
  jest.advanceTimersByTime(2000)
  expect(ran()).toBe(1)
})

test('is called off', () => {
  const previews = [true]
  page(previews)
  const { ran, stop } = counted()
  jest.advanceTimersByTime(2000)
  stop()
  previews[0] = false
  jest.advanceTimersByTime(2000)
  expect(ran()).toBe(0)
})
