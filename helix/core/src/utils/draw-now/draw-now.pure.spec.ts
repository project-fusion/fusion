import { describe, expect, test } from 'bun:test'
import { drawNow } from './draw-now.js'

const element = (state: { hydrating?: boolean; isUpdatePending?: boolean }) => {
  const drawn = { ...state, performUpdate: () => (drawn.updates += 1), updates: 0 }
  return drawn
}

const updates = (state: Parameters<typeof element>[0]): number => {
  const one = element(state)
  drawNow(one as unknown as Element)
  return one.updates
}

describe('drawNow', () => {
  test('runs an update that is pending', () => {
    expect(updates({ isUpdatePending: true })).toBe(1)
  })

  test('leaves an element with none, and one that is hydrating', () => {
    expect(updates({ isUpdatePending: false })).toBe(0)
    expect(updates({ hydrating: true, isUpdatePending: true })).toBe(0)
  })

  test('takes nothing, and an element that is not Lit’s', () => {
    expect(() => drawNow(null)).not.toThrow()
    expect(() => drawNow({ isUpdatePending: true } as unknown as Element)).not.toThrow()
  })
})
