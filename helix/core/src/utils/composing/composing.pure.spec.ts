import { describe, expect, test } from 'bun:test'
import { composing } from './composing.js'

describe('composing', () => {
  test('is a press during a composition', () => {
    expect(composing({ isComposing: true, keyCode: 13 })).toBe(true)
  })

  test("is Safari's press after one, which has the code and not the flag", () => {
    expect(composing({ isComposing: false, keyCode: 229 })).toBe(true)
  })

  test('is not a press on its own', () => {
    expect(composing({ isComposing: false, keyCode: 13 })).toBe(false)
  })
})
