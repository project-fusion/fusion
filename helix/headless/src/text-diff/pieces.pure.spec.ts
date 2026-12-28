import { describe, expect, test } from 'bun:test'
import { textPieces } from './pieces.js'

/** The run in one line: `-removed-`, `+added+`, and what stayed as it is. */
const read = (from: string, to: string): string | undefined =>
  textPieces(from, to)
    ?.map(({ kind, text }) =>
      kind === 'same' ? text : kind === 'removed' ? `[-${text}-]` : `[+${text}+]`,
    )
    .join('')

describe('a change to a sentence', () => {
  test('keeps what stayed, with what went before what came', () => {
    expect(read('We are open on weekdays.', 'We are open every weekday from 9 to 5.')).toBe(
      'We are open [-on weekdays-][+every weekday from 9 to 5+].',
    )
  })

  test('joins back into each text', () => {
    const from = 'Friendly help, close to home.\nCall us.'
    const to = 'Websites and support, close to your home.\nWrite to us.'
    const pieces = textPieces(from, to) ?? []
    const without = (kind: string): string =>
      pieces
        .filter((piece) => piece.kind !== kind)
        .map((piece) => piece.text)
        .join('')
    expect(without('added')).toBe(from)
    expect(without('removed')).toBe(to)
  })

  test('takes a short word between two changes into them', () => {
    expect(read('Camps run in June and end by noon.', 'Camps run in July and stop by noon.')).toBe(
      'Camps run in [-June and end-][+July and stop+] by noon.',
    )
  })

  test('compares a word, a time, and a price whole, and a mark apart from its word', () => {
    expect(read('We open at 9:00, daily.', 'We open at 9:30 daily.')).toBe(
      'We open at [-9:00,-][+9:30+] daily.',
    )
    expect(read("It can't be undone here.", "It won't be undone here.")).toBe(
      "It [-can't-][+won't+] be undone here.",
    )
  })

  test('compares Japanese by the character', () => {
    expect(read('水曜日に開店します', '木曜日に開店します')).toBe('[-水-][+木+]曜日に開店します')
  })

  test('is all added from nothing, all removed to nothing, and as it was where nothing changed', () => {
    expect(read('', 'Now booking.')).toBe('[+Now booking.+]')
    expect(read('Old line.', '')).toBe('[-Old line.-]')
    expect(read('Same.', 'Same.')).toBe('Same.')
    expect(read('', '')).toBe('')
  })

  test('is replaced whole where little or nothing stays, and past the most words', () => {
    expect(read('Monday', 'Tuesday')).toBeUndefined()
    expect(
      read(
        'A sentence on what you do and why it matters.',
        'Websites and support for small businesses.',
      ),
    ).toBeUndefined()
    expect(read('word '.repeat(700), 'word '.repeat(701))).toBeUndefined()
  })
})

describe('what is one piece', () => {
  const drawn = (from: string, to: string): string =>
    (textPieces(from, to) ?? [])
      .map(({ kind, text }) =>
        kind === 'same' ? text : kind === 'removed' ? `[-${text}]` : `[+${text}]`,
      )
      .join('')

  test('an emoji, with its skin tone and its joiners, and a flag', () => {
    expect(drawn('Ship it 👩‍💻 today please', 'Ship it 👨‍💻 today please')).toBe(
      'Ship it [-👩‍💻][+👨‍💻] today please',
    )
    expect(drawn('Great work 👍🏻 everyone', 'Great work 👍🏿 everyone')).toBe(
      'Great work [-👍🏻][+👍🏿] everyone',
    )
    expect(drawn('Flight to 🇺🇸 today', 'Flight to 🇺🇦 today')).toBe('Flight to [-🇺🇸][+🇺🇦] today')
  })

  test('a Thai character with its marks', () => {
    expect(drawn('ร้านเปิดทุกวันจันทร์ถึงศุกร์', 'ร้านเปิดทุกวันจันทร์ถึงเสาร์')).toStartWith('ร้านเปิดทุกวันจันทร์ถึง[-')
  })
})
