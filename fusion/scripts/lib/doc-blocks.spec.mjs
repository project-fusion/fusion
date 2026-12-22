import { describe, expect, test } from 'bun:test'
import { blockUnder, splitMarkup } from './doc-blocks.mjs'

const PAGE = `# React

\`\`\`ts
import 'a'
\`\`\`

## Rows

\`\`\`tsx
import 'b'

# not a heading
<b>
  one
</b>
\`\`\`

\`\`\`tsx
second
\`\`\`
`

describe('the code blocks of a docs page', () => {
  test('are found by heading and by place', () => {
    expect(blockUnder(PAGE, 'React')).toBe("import 'a'")
    expect(blockUnder(PAGE, 'Rows', 1)).toBe('second')
  })

  test('are refused by name where the page has none', () => {
    expect(() => blockUnder(PAGE, 'Rows', 2)).toThrow('no code block 3 under "Rows"')
    expect(() => blockUnder(PAGE, 'Gone')).toThrow('"Gone"')
  })

  test('split into statements and markup', () => {
    expect(splitMarkup(blockUnder(PAGE, 'Rows'))).toEqual({
      code: "import 'b'\n\n# not a heading",
      markup: '<b>\n  one\n</b>',
    })
    expect(() => splitMarkup('const a = 1')).toThrow('no markup')
  })
})
