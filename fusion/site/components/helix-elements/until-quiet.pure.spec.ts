import { afterEach, beforeEach, expect, jest, test } from 'bun:test'
import { QUIET, untilQuiet } from './until-quiet'

const real = Object.getOwnPropertyDescriptor(globalThis, 'PerformanceObserver')

/** What the page's one observer was given, and what it has yet to be told. */
let tell: ((list: { getEntries: () => unknown[] }) => void) | undefined
let untold: unknown[] = []

beforeEach(() => {
  jest.useFakeTimers()
  untold = []
  Object.defineProperty(globalThis, 'PerformanceObserver', {
    configurable: true,
    value: class {
      constructor(told: typeof tell) {
        tell = told
      }
      disconnect() {
        tell = undefined
      }
      observe() {}
      takeRecords() {
        return untold.splice(0)
      }
    },
  })
})

afterEach(() => {
  jest.useRealTimers()
  if (real) {
    Object.defineProperty(globalThis, 'PerformanceObserver', real)
  } else {
    Reflect.deleteProperty(globalThis, 'PerformanceObserver')
  }
})

const arrives = (initiatorType = 'script') => tell?.({ getEntries: () => [{ initiatorType }] })

/** Waits for `work`, which never settles unless a test says so. */
const waiting = (work: Promise<unknown> = new Promise(() => {})) => {
  let over = false
  void untilQuiet(work).then(() => {
    over = true
  })
  return async (ms: number) => {
    jest.advanceTimersByTime(ms)
    for (let turn = 0; turn < 5; turn++) {
      await Promise.resolve()
    }
    return over
  }
}

test('a stalled file is waited for a second after the last that arrived', async () => {
  const after = waiting()
  expect(await after(400)).toBe(false)
  arrives()
  expect(await after(QUIET - 1)).toBe(false)
  expect(await after(1)).toBe(true)
  expect(tell).toBeUndefined()
})

test('a slow line that keeps delivering is waited for to the end', async () => {
  let finish = () => {}
  const after = waiting(
    new Promise<void>((settle) => {
      finish = settle
    }),
  )
  for (let file = 0; file < 20; file++) {
    expect(await after(QUIET * 0.9)).toBe(false)
    arrives()
  }
  finish()
  expect(await after(0)).toBe(true)
  expect(tell).toBeUndefined()
})

test('a file that is in and not yet told of counts', async () => {
  const after = waiting()
  untold = [{ initiatorType: 'script' }]
  expect(await after(QUIET)).toBe(false)
  expect(await after(QUIET)).toBe(true)
})

test('a picture that arrives is not one of the files', async () => {
  const after = waiting()
  expect(await after(QUIET / 2)).toBe(false)
  arrives('img')
  expect(await after(QUIET / 2)).toBe(true)
})

test('work that fails is over', async () => {
  expect(await waiting(Promise.reject(new Error('offline')))(0)).toBe(true)
})
