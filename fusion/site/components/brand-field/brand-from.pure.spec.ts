import { expect, test } from 'bun:test'
import { brandFrom } from './brand-from'

test('a hex is the brand as typed, with or without its hash', () => {
  expect(brandFrom('#123abc')).toBe('#123abc')
  expect(brandFrom(' 123ABC ')).toBe('#123abc')
  expect(brandFrom('#0af')).toBe('#00aaff')
})

test('another syntax is read to a hex', () => {
  expect(brandFrom('rgb(255 0 0)')).toBe('#ff0000')
})

test('an empty field and a gray are no brand', () => {
  for (const none of ['', '  ', '#777777', '#000', 'rgb(20 20 20)']) {
    expect(brandFrom(none)).toBe('')
  }
})

test('what is not a color yet changes nothing', () => {
  for (const partial of ['#', '#1', '#12', '#12345', 'rgb(', 'blu']) {
    expect(brandFrom(partial)).toBeUndefined()
  }
})
