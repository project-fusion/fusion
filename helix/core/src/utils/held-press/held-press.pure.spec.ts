import { describe, expect, test } from 'bun:test'
import { isHeldPress } from './held-press.js'

describe('isHeldPress', () => {
  test.each(['Enter', ' '])('is %p repeating, and not the press', (key) => {
    expect(isHeldPress({ key, repeat: true })).toBe(true)
    expect(isHeldPress({ key, repeat: false })).toBe(false)
  })

  test.each(['a', 'ArrowDown', 'Escape'])('is not %p repeating', (key) => {
    expect(isHeldPress({ key, repeat: true })).toBe(false)
  })
})
