import { describe, expect, test } from 'bun:test'
import { typedWord, wordEdit } from './typed-word.js'

/** The word at `|` in `text`. */
const at = (text: string, trigger = '@', from: 'start' | 'word' = 'word') =>
  typedWord(text.replace('|', ''), text.indexOf('|'), trigger, from)

/** `text` once `value` replaces the word from `start` to `|`, with the caret as `|`. */
const edited = (text: string, start: number, value: string): string => {
  const plain = text.replace('|', '')
  const caret = text.indexOf('|')
  const { end, past, written } = wordEdit(plain, start, caret, value)
  const next = plain.slice(0, start) + written + plain.slice(end)
  const to = start + written.length + past
  return `${next.slice(0, to)}|${next.slice(to)}`
}

describe('typedWord', () => {
  test('is the word from its trigger to the caret', () => {
    expect(at('@|')).toEqual({ query: '', start: 0 })
    expect(at('hi @da|')).toEqual({ query: 'da', start: 3 })
    expect(at('hi @da|na')).toEqual({ query: 'da', start: 3 })
    expect(at('one\n@da|')).toEqual({ query: 'da', start: 4 })
    expect(at('(@da|')).toEqual({ query: 'da', start: 1 })
    expect(at('hi [[da|', '[[')).toEqual({ query: 'da', start: 3 })
  })

  test('ends at a space, and before the trigger', () => {
    expect(at('@da |')).toBeUndefined()
    expect(at('|@da')).toBeUndefined()
    expect(at('@da\n|')).toBeUndefined()
    expect(at('@da|', '')).toBeUndefined()
  })

  test('a trigger inside a word starts nothing', () => {
    expect(at('name@company|')).toBeUndefined()
    expect(at('first.@da|')).toBeUndefined()
    expect(at('and/or|', '/')).toBeUndefined()
    expect(at('https:/|', '/')).toBeUndefined()
    expect(at('src/@da|')).toBeUndefined()
  })

  test('after a letter of a script written without spaces, it starts a word', () => {
    expect(at('田中さん@ha|')).toEqual({ query: 'ha', start: 4 })
    expect(at('สวัสดี@da|')?.query).toBe('da')
  })

  test('a full-width trigger is the same trigger', () => {
    expect(at('＠はな|')).toEqual({ query: 'はな', start: 0 })
    expect(at('／stop|', '/', 'start')).toEqual({ query: 'stop', start: 0 })
  })

  test('right to left, the text is read in the order it was typed', () => {
    expect(at('مرحبا @دان|')).toEqual({ query: 'دان', start: 6 })
  })

  test('at the start, only the first word of the text counts', () => {
    expect(at('/st|', '/', 'start')).toEqual({ query: 'st', start: 0 })
    expect(at('do /st|', '/', 'start')).toBeUndefined()
    expect(at('/stop now|', '/', 'start')).toBeUndefined()
  })
})

describe('wordEdit', () => {
  test('writes the value and a space in place of the word', () => {
    expect(edited('hi @da|', 3, '@DanaReyes')).toBe('hi @DanaReyes |')
  })

  test('takes the letters after the caret that finish the word', () => {
    expect(edited('hi @da|na there', 3, '@DanaReyes')).toBe('hi @DanaReyes |there')
  })

  test('adds no second space, and none before a mark', () => {
    expect(edited('@da| hi', 0, '@DanaReyes')).toBe('@DanaReyes |hi')
    expect(edited('@da|, hi', 0, '@DanaReyes')).toBe('@DanaReyes|, hi')
  })

  test('with no word, writes at the caret', () => {
    expect(edited('one |two', 4, '@DanaReyes')).toBe('one @DanaReyes |two')
  })
})

describe('the text around the caret', () => {
  const written = (text: string, start: number, value: string): string => {
    const caret = text.indexOf('|')
    const whole = text.replace('|', '')
    const edit = wordEdit(whole, start, caret, value)
    return whole.slice(0, start) + edit.written + whole.slice(edit.end)
  }

  test('in a script without spaces stays', () => {
    expect(written('@da|今日は会議です。', 0, '@Dana')).toBe('@Dana 今日は会議です。')
  })

  test('goes where it already ends the value', () => {
    expect(written('hi @da|.reyes', 3, '@dana.reyes')).toBe('hi @dana.reyes ')
    expect(written('@田|中', 0, '@田中')).toBe('@田中 ')
  })

  test('is read quickly after a long run without spaces', () => {
    const text = `${'a'.repeat(200_000)}@d`
    const from = performance.now()
    expect(typedWord(text, text.length, '@', 'word')).toBeUndefined()
    expect(performance.now() - from).toBeLessThan(500)
  })
})
