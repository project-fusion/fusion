import { describe, expect, test } from 'bun:test'
import { type MarkdownInline, parseInline, textOf } from './inline.js'

const text = (value: string) => ({ kind: 'text' as const, text: value })

describe('parseInline, strictly', () => {
  test('reads emphasis, strong, strikethrough and code', () => {
    expect(parseInline('*a* **b** ~~c~~ `d`')).toEqual([
      { children: [text('a')], kind: 'em' },
      text(' '),
      { children: [text('b')], kind: 'strong' },
      text(' '),
      { children: [text('c')], kind: 'del' },
      text(' '),
      { kind: 'code', text: 'd' },
    ])
  })

  test('leaves an underscore inside a word alone', () => {
    expect(parseInline('snake_case_name')).toEqual([text('snake_case_name')])
  })

  test('draws an unclosed mark as the characters it is', () => {
    expect(parseInline('**bold')).toEqual([text('**bold')])
    expect(parseInline('`code')).toEqual([text('`code')])
    expect(parseInline('[text')).toEqual([text('[text')])
  })

  test('reads links, their titles, and autolinks', () => {
    expect(parseInline('[a](https://x.dev "T")')).toEqual([
      { children: [text('a')], href: 'https://x.dev', kind: 'link', title: 'T' },
    ])
    expect(parseInline('<https://x.dev>')).toEqual([
      { children: [text('https://x.dev')], href: 'https://x.dev', kind: 'link' },
    ])
    expect(parseInline('see https://x.dev/a.')).toEqual([
      text('see '),
      { children: [text('https://x.dev/a')], href: 'https://x.dev/a', kind: 'link' },
      text('.'),
    ])
  })

  test('reads brackets that are no link as text', () => {
    expect(parseInline('[1] and [2]')).toEqual([text('[1] and [2]')])
  })

  test('reads an image with its alternative text', () => {
    expect(parseInline('![a *b*](p.png)')).toEqual([{ alt: 'a b', kind: 'image', src: 'p.png' }])
  })

  test('reads escapes, entities, and both kinds of line break', () => {
    expect(parseInline('\\*a\\* &amp; &#65;')).toEqual([text('*a* & A')])
    expect(parseInline('a  \nb\\\nc\nd')).toEqual([
      text('a'),
      { kind: 'break' },
      text('b'),
      { kind: 'break' },
      text('c\nd'),
    ])
  })
})

describe('parseInline, over text written to be slow or deep', () => {
  const nesting = (nodes: MarkdownInline[]): number =>
    nodes.reduce(
      (most, node) => Math.max(most, 'children' in node ? 1 + nesting(node.children) : 0),
      0,
    )

  /* **By how the time grows, not by the clock.** Eight times the text takes
     about eight times as long, and sixty-four times where a mark looks back
     over the rest. A limit in milliseconds measured the machine: the same runs
     took 0.15 seconds on a laptop and 2.1 on a CI runner. Processor time, since
     time spent waiting for a busy machine is not time spent reading: measured
     December 22, 2026, 9 to 11 alone and at most 18 beside 23 other runs. */
  test('reads a long run of marks that close nothing in time that grows with its length', () => {
    const read = (count: number): number => {
      const start = process.cpuUsage().user
      for (const whole of [
        ...['*a_ ', 'a** b* c_ ', '[a](b (c ', '[a](b', 'a]', '\\``a'].map((part) =>
          part.repeat(count),
        ),
        `${'[a](b (c '.repeat(count)}})`,
        `${'!['.repeat(count * 3)}${'[a](b)'.repeat(count)}`,
      ]) {
        expect(textOf(parseInline(whole)).length).toBeGreaterThan(0)
      }
      return process.cpuUsage().user - start
    }
    const best = (count: number): number => Math.min(read(count), read(count), read(count))
    /* Read once first, so the short runs are not the ones that warm it up. */
    read(2500)
    expect(best(20_000) / best(2500)).toBeLessThan(32)
  }, 30_000)

  test('reads no title in parentheses that holds another', () => {
    expect(parseInline('[a](b (c))')).toEqual([
      { children: [text('a')], href: 'b', kind: 'link', title: 'c' },
    ])
    expect(parseInline('[a](b (c (d)))')).toEqual([text('[a](b (c (d)))')])
    expect(parseInline('[a](b (c \\( d))')).toEqual([
      { children: [text('a')], href: 'b', kind: 'link', title: 'c ( d' },
    ])
  })

  test('opens no link around a link, and still one after it', () => {
    const link = { children: [text('a')], href: 'b', kind: 'link' as const }
    expect(parseInline('[x [a](b) y](c) [a](b)')).toEqual([
      text('[x '),
      link,
      text(' y](c) '),
      link,
    ])
    expect(parseInline('![x [a](b) y](c) [a](b)')).toEqual([
      { alt: 'x a y', kind: 'image', src: 'c' },
      text(' '),
      link,
    ])
  })

  test('draws marks nested past the deepest level as characters', () => {
    const closed = parseInline(`${'*a **b '.repeat(5000)}${'c** d*'.repeat(5000)}`)
    expect(nesting(closed)).toBe(100)
    expect(nesting(parseInline('*a '.repeat(5000), { open: true }))).toBe(100)
  })

  test('still finds an opener after a closer that had none', () => {
    expect(parseInline('a_ _b_ *c_ d*')).toEqual([
      text('a_ '),
      { children: [text('b')], kind: 'em' },
      text(' '),
      { children: [text('c_ d')], kind: 'em' },
    ])
  })

  test('reads a name that is no entity as text', () => {
    expect(parseInline('&constructor; &toString;')).toEqual([text('&constructor; &toString;')])
  })
})

describe('parseInline, open', () => {
  const open = (value: string) => parseInline(value, { open: true })

  test('draws an opened mark as if it closed at the end', () => {
    expect(open('**bold')).toEqual([{ children: [text('bold')], kind: 'strong' }])
    expect(open('*a **b')).toEqual([
      { children: [text('a '), { children: [text('b')], kind: 'strong' }], kind: 'em' },
    ])
    expect(open('`code')).toEqual([{ kind: 'code', text: 'code' }])
  })

  test('holds back a delimiter, a backslash, a bang or an entity at the very end', () => {
    expect(open('a **')).toEqual([text('a ')])
    expect(open('**bold*')).toEqual([{ children: [text('bold')], kind: 'strong' }])
    expect(open('a\\')).toEqual([text('a')])
    expect(open('a !')).toEqual([text('a ')])
    expect(open('AT&am')).toEqual([text('AT')])
    expect(open('a `')).toEqual([text('a ')])
  })

  test('draws a link still arriving as a link with no address, without its brackets', () => {
    expect(open('see [the docs')).toEqual([text('see the docs')])
    expect(open('see [the docs]')).toEqual([
      text('see '),
      { children: [text('the docs')], kind: 'link' },
    ])
    expect(open('see [the docs](https://x.')).toEqual([
      text('see '),
      { children: [text('the docs')], kind: 'link' },
    ])
  })

  test('reads a word that cannot open a mark as text, even at the end', () => {
    expect(open('a * b')).toEqual([text('a * b')])
  })
})
