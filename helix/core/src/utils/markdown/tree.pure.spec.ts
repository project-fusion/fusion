import { describe, expect, test } from 'bun:test'
import { columnShares, markdownToHtml, safeUrl } from './tree.js'

describe('markdownToHtml', () => {
  test('draws paragraphs, headings and marks', () => {
    expect(markdownToHtml('# A *b*\n\nText `c`')).toBe(
      '<h1>A <em>b</em></h1><p>Text <code>c</code></p>',
    )
  })

  test('draws a fence as a code block with its language', () => {
    expect(markdownToHtml('```ts\nlet a = 1\n```')).toBe(
      '<helix-code-block label="ts" language="ts">let a = 1</helix-code-block>',
    )
  })

  test('draws an alert as a callout in its tone, with its heading', () => {
    expect(
      markdownToHtml('> [!TIP]\n> Use it.', { tags: { callout: 'helix-headless-callout' } }),
    ).toBe(
      '<helix-headless-callout tone="success"><span slot="heading">Tip</span><p>Use it.</p></helix-headless-callout>',
    )
  })

  test("draws a list item's first paragraph without a p, tight or loose", () => {
    expect(markdownToHtml('- a\n- b')).toBe('<ul><li>a</li><li>b</li></ul>')
    expect(markdownToHtml('- a\n\n- b')).toBe('<ul><li>a</li><li>b</li></ul>')
    expect(markdownToHtml('- [x] done')).toBe(
      '<ul><li data-task=""><helix-checkbox checked="" readonly="" aria-label="done"></helix-checkbox> done</li></ul>',
    )
  })

  test("names a task's box by the words of the task, and not by what is nested under it", () => {
    expect(
      markdownToHtml('- [ ] Ship **the** `fix`  \n  for [Q1](/q "T") "now"\n  - [ ] nested'),
    ).toContain(
      '<li data-task=""><helix-checkbox readonly="" aria-label="Ship the fix for Q1 &quot;now&quot;">',
    )
    expect(markdownToHtml('- [ ]')).toBe(
      '<ul><li data-task=""><helix-checkbox readonly=""></helix-checkbox> </li></ul>',
    )
  })

  test("names a task's box by nothing where the task starts with no words of its own", () => {
    for (const text of ['- [ ] - one\n  - two', '- [ ] ```\n  code\n  ```', '- [ ] > said']) {
      expect(markdownToHtml(text)).not.toContain('aria-label')
    }
    expect(markdownToHtml('- [ ] # Head')).toContain('aria-label="Head"')
    const nested = markdownToHtml(`${'- [ ] '.repeat(99)}a${'\nlazy words'.repeat(1000)}`)
    expect(nested.length).toBeLessThan(20_000)
  })

  test("cuts a long task's name at a word", () => {
    const name = (text: string) => /aria-label="([^"]*)"/.exec(markdownToHtml(text))?.[1]
    expect(name(`- [ ] ${'word '.repeat(40)}`)).toBe('word '.repeat(40).trim())
    expect(name(`- [ ] ${'word '.repeat(60)}`)).toBe(`${'word '.repeat(40).trim()}…`)
    expect(name(`- [ ] ${'a'.repeat(199)}😀`)).toBe(`${'a'.repeat(199)}…`)
  })

  test('draws a table with columns sized from its header and aligned by attribute', () => {
    expect(markdownToHtml('| Name | Description |\n| - | -: |\n| a | b |')).toBe(
      '<div data-table=""><table data-columns="2"><colgroup><col width="47.62%"><col width="52.38%"></colgroup>' +
        '<thead><tr><th>Name</th><th data-align="end">Description</th></tr></thead>' +
        '<tbody><tr><td>a</td><td data-align="end">b</td></tr></tbody></table></div>',
    )
  })

  test('escapes text and draws HTML as text', () => {
    expect(markdownToHtml('<script>alert(1)</script> & "q"')).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; "q"</p>',
    )
  })

  test('draws an image as a link to it, and drops an address it may not follow', () => {
    expect(markdownToHtml('![chart](https://x.dev/c.png)')).toBe(
      '<p><a href="https://x.dev/c.png">chart</a></p>',
    )
    expect(markdownToHtml('[go](javascript:alert(1))')).toBe('<p>go</p>')
  })

  test('draws no address a browser would read as a script, however it is written', () => {
    const addresses = [
      'java\tscript:alert(1)',
      '\tjavascript:alert(1)',
      '\x01javascript:alert(1)',
      '\x01 \u00a0\x1fjava\tscript\t:alert(1)',
      'java\rscript:alert(1)',
      'vb\tscript:x',
      'da\tta:text/html,x',
      'JAVASCRIPT:alert(1)',
      'blob:https://x.dev/a',
      'file:///etc',
    ]
    for (const address of addresses) {
      for (const text of [`[go](<${address}>)`, `![go](<${address}>)`]) {
        expect(markdownToHtml(text)).not.toContain('href')
      }
    }
    expect(markdownToHtml('[go](\x01javascript:alert)')).toBe('<p>go</p>')
    expect(markdownToHtml('![go](\x01javascript:alert)')).toBe('<p>go</p>')
    expect(markdownToHtml('<javascript:alert(1)>')).toBe('<p>javascript:alert(1)</p>')
    expect(markdownToHtml('<data:text/html,x>')).toBe('<p>data:text/html,x</p>')
  })

  test('leaves an encoded scheme encoded, which a browser reads as a relative address', () => {
    expect(markdownToHtml('[go](javascript&#58;alert)')).toBe(
      '<p><a href="javascript&amp;#58;alert">go</a></p>',
    )
    expect(markdownToHtml('[go](javascript%3Aalert)')).toBe(
      '<p><a href="javascript%3Aalert">go</a></p>',
    )
  })

  test('reads no reference definition, so none can give a link its address', () => {
    expect(markdownToHtml('[go][a]\n\n[a]: javascript:alert')).not.toContain('href')
  })
})

describe('safeUrl', () => {
  test('keeps relative addresses and four schemes', () => {
    expect(safeUrl('/a')).toBe('/a')
    expect(safeUrl('#b')).toBe('#b')
    expect(safeUrl('mailto:a@b.c')).toBe('mailto:a@b.c')
    expect(safeUrl(' HTTPS://x.dev ')).toBe('HTTPS://x.dev')
    expect(safeUrl('data:text/html,x')).toBeUndefined()
    expect(safeUrl('JavaScript:x')).toBeUndefined()
  })
})

describe('safeUrl, as a browser reads an address', () => {
  test('returns the address without the characters a browser ignores', () => {
    expect(safeUrl('\x01 ht\ttps://x.dev/a b\n\x1f')).toBe('https://x.dev/a b')
    expect(safeUrl('/a\nb')).toBe('/ab')
  })

  test('agrees with the URL standard for every character placed in or before a scheme', () => {
    for (let code = 0; code <= 0xffff; code += 1) {
      const character = String.fromCharCode(code)
      for (const address of [
        `${character}javascript:x`,
        `java${character}script:x`,
        `javascript${character}:x`,
        `\x01${character}\x01javascript:x`,
      ]) {
        const safe = safeUrl(address)
        if (safe !== undefined && new URL(safe, 'https://x.dev').protocol === 'javascript:') {
          throw new Error(`U+${code.toString(16)} lets a script through`)
        }
      }
    }
  })
})

describe('columnShares', () => {
  test('shares the width by heading length, between 10 and 24 characters', () => {
    expect(columnShares(['a', 'abcd'])).toEqual([50, 50])
    expect(columnShares(['x'.repeat(40), 'abcd'])).toEqual([70.59, 29.41])
  })
})
