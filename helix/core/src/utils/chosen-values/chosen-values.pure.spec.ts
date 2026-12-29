import { describe, expect, test } from 'bun:test'
import { chosenValues, withoutRemoved } from './chosen-values.js'

const options = new Set(['x,y', 'z', 'a'])

describe('chosen values', () => {
  test('are none for an empty value', () => {
    expect(chosenValues('', options, true)).toEqual([])
  })

  /* A single select whose option held a comma showed the placeholder, because
     neither half was an option. */
  test('are the whole string for one choice, comma and all', () => {
    expect(chosenValues('x,y', options, false)).toEqual(['x,y'])
    expect(chosenValues('q,r', options, false)).toEqual(['q,r'])
  })

  test('keep the comma of an option among several choices', () => {
    expect(chosenValues('z,x,y,a', options, true)).toEqual(['z', 'x,y', 'a'])
    expect(chosenValues('x,y', options, true)).toEqual(['x,y'])
  })

  test('keep a value no option has yet as it is written', () => {
    expect(chosenValues('later,z', options, true)).toEqual(['later', 'z'])
  })

  test('read the longer value where an option is two others joined', () => {
    expect(chosenValues('x,y', new Set(['x', 'y', 'x,y']), true)).toEqual(['x,y'])
  })
})

describe('a value without the options that left', () => {
  const seen = new Set(['x,y', 'z', 'a'])

  test('drops an option that was there and is not now', () => {
    expect(withoutRemoved('z,a', new Set(['a']), seen, true)).toBe('a')
    expect(withoutRemoved('z', new Set(['a']), seen, false)).toBe('')
  })

  test('drops one whose value holds a comma as one value', () => {
    expect(withoutRemoved('z,x,y', new Set(['z']), seen, true)).toBe('z')
  })

  test('keeps a value whose option has not loaded yet', () => {
    expect(withoutRemoved('later,a', new Set(['a']), seen, true)).toBe('later,a')
  })
})
