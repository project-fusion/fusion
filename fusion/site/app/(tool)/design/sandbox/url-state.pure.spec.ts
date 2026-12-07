import { describe, expect, test } from 'bun:test'
import { DEFAULTS, readUrlState, writeUrlState } from './url-state'

describe('the material in the address', () => {
  test('is left out at solid, the default', () => {
    expect(writeUrlState({ ...DEFAULTS, example: 'map', family: 'stage' })).toBe('?e=stage.map')
    expect(readUrlState('?e=stage.map').material).toBe('solid')
  })

  test('comes back as it went in', () => {
    for (const material of ['frosted', 'glass', 'clear'] as const) {
      const query = writeUrlState({ ...DEFAULTS, example: 'map', family: 'stage', material })
      expect(query).toBe(`?e=stage.map&m=${material}`)
      expect(readUrlState(query).material).toBe(material)
    }
  })

  test('reads liquid, a setting until glass took what it drew, as glass', () => {
    expect(readUrlState('?e=stage.map&m=liquid').material).toBe('glass')
  })

  test('drops a value it does not know', () => {
    expect(readUrlState('?e=stage.map&m=chrome').material).toBe('solid')
  })

  test('sits after the color mode, so one state is always one string', () => {
    expect(
      writeUrlState({
        ...DEFAULTS,
        colorMode: 'dark',
        direction: 'rtl',
        example: 'map',
        family: 'stage',
        material: 'glass',
      }),
    ).toBe('?e=stage.map&d=rtl&c=dark&m=glass')
  })
})
