import { describe, expect, test } from 'bun:test'
import { fragmentId } from './fragment-id.js'

describe('fragmentId', () => {
  test('decodes escapes, and keeps a % that starts none', () => {
    expect(fragmentId('#caf%C3%A9')).toBe('café')
    expect(fragmentId('#50% off')).toBe('50% off')
    expect(fragmentId('#50%25%20off%')).toBe('50% off%')
    expect(fragmentId('#%ff')).toBe('%ff')
  })
})
