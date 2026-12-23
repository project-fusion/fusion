import { describe, expect, test } from 'bun:test'
import type { Value } from './form.js'
import { mixedShare } from './mixed-share.js'

const text = (value: string): Value => ({ text: value })
const read = (value: Value) => ('text' in value ? value.text : undefined)
const space: Value = { space: [text('in'), text('oklab')] }

describe('a mix at a share the element works out', () => {
  test('is the color it comes to', () => {
    expect(
      mixedShare([space, { space: [text('#3366cc'), text('22%')] }, text('transparent')], read),
    ).toBe('rgba(51, 102, 204, 0.22)')
  })

  test('none of a color is nothing, as a press on glass keeps none of its ink', () => {
    expect(
      mixedShare([space, { space: [text('#3366cc'), text('0%')] }, text('transparent')], read),
    ).toBe('transparent')
  })

  test('is unset without a share, and in a space the phone has not', () => {
    expect(mixedShare([space, text('#3366cc'), text('transparent')], read)).toBeUndefined()
    expect(
      mixedShare(
        [text('in oklch'), { space: [text('#3366cc'), text('22%')] }, text('transparent')],
        read,
      ),
    ).toBeUndefined()
  })
})
