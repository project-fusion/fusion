import { describe, expect, test } from 'bun:test'
import { compareSheets, flatten } from './flatten.js'

const keys = (css: string): string[] => [...flatten(css).keys()].sort()

describe('flatten', () => {
  test('keys a declaration by its at-rules, its selector and its property', () => {
    expect(
      keys('@media (hover: hover) { :host([tone="danger"]) [part="x"] { color: red } }'),
    ).toEqual(['@media (hover:hover) :host([tone="danger"]) [part="x"] { color }'])
  })

  test('reads the forms the compiler writes as the hand-written ones', () => {
    const written =
      ':host([as="h1"]:not([scale])), :host([as="p"]) [part="x"], [part="y"] { display: block }'
    const generated =
      ':host(:where(:not([scale])[as="h1"])), :host(:where(:is([as="p"]))) [part="x"], :host [part="y"] { display: block }'
    expect(keys(generated)).toEqual(keys(written))
  })

  test('keeps a descendant combinator after a parenthesis, and `~=` whole', () => {
    expect(keys(':host([a]) [part~="b"] { color: red }')).toEqual([
      ':host([a]) [part~="b"] { color }',
    ])
  })

  test('drops comments and whitespace from values', () => {
    const [one] = [
      ...flatten('a { color: color-mix( in oklab , red 0.5% , blue ) /* why */ }').values(),
    ]
    expect(one?.value).toBe('color-mix(in oklab,red .5%,blue)')
  })
})

describe('compareSheets', () => {
  test('names what is missing, changed and extra', () => {
    const difference = compareSheets('a { color: red; margin: 0 }', 'a { color: blue; padding: 0 }')
    expect(difference.missing.map((one) => one.property)).toEqual(['margin'])
    expect(difference.changed.map(([want, got]) => [want.value, got.value])).toEqual([
      ['red', 'blue'],
    ])
    expect(difference.extra.map((one) => one.property)).toEqual(['padding'])
  })
})
