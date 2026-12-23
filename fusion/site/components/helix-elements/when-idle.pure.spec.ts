import { afterEach, expect, test } from 'bun:test'
import { savesData } from '@/utils/save-data/save-data'
import { whenIdle } from './when-idle'

const real = {
  document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
  navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
}

afterEach(() => {
  for (const [name, was] of Object.entries(real)) {
    if (was) {
      Object.defineProperty(globalThis, name, was)
    } else {
      Reflect.deleteProperty(globalThis, name)
    }
  }
})

const stand = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, value })

/** A page in `readyState`, whose browser is idle when `rest` is called. */
const page = (readyState: string) => {
  const target = new EventTarget()
  let waiting: (() => void) | undefined
  stand('document', { readyState })
  stand(
    'window',
    Object.assign(target, {
      cancelIdleCallback: () => {
        waiting = undefined
      },
      requestIdleCallback: (task: () => void) => {
        waiting = task
        return 1
      },
    }),
  )
  return { load: () => target.dispatchEvent(new Event('load')), rest: () => waiting?.() }
}

test('waits for the page to load, and then for the browser to be idle', () => {
  const { load, rest } = page('interactive')
  let ran = 0
  whenIdle(() => ran++)
  rest()
  expect(ran).toBe(0)
  load()
  expect(ran).toBe(0)
  rest()
  expect(ran).toBe(1)
})

test('is called off before the page loads, and after', () => {
  const early = page('interactive')
  let ran = 0
  whenIdle(() => ran++)()
  early.load()
  early.rest()
  const late = page('complete')
  whenIdle(() => ran++)()
  late.rest()
  expect(ran).toBe(0)
})

test('data saving is on only where the browser says so', () => {
  stand('navigator', {})
  expect(savesData()).toBe(false)
  stand('navigator', { connection: { saveData: false } })
  expect(savesData()).toBe(false)
  stand('navigator', { connection: { saveData: true } })
  expect(savesData()).toBe(true)
})
