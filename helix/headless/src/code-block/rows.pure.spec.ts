import { describe, expect, test } from 'bun:test'
import { parsePatch } from './patch.js'
import { FIRST_ROWS, GROUP_ROWS, groupRows } from './rows.js'

/** A patch that adds `count` lines to a file. */
const added = (name: string, count: number): string =>
  `--- a/${name}\n+++ b/${name}\n@@ -0,0 +1,${count} @@\n${Array.from({ length: count }, (_, at) => `+line ${at + 1}`).join('\n')}\n`

const sizes = (patch: string, split = false, keep?: number): number[][] =>
  groupRows(parsePatch(patch), split, keep).files.map((file) =>
    file.groups.map((group) => group.length),
  )

describe('a diff’s rows in groups', () => {
  test('a diff no longer than the first rows is one group a file', () => {
    expect(sizes(added('a.ts', FIRST_ROWS - 1))).toEqual([[FIRST_ROWS]])
    expect(sizes(added('a.ts', 300) + added('b.ts', 300))).toEqual([[301], [301]])
  })

  test('a longer one holds the first rows, then groups of one size', () => {
    expect(sizes(added('a.ts', FIRST_ROWS + GROUP_ROWS))).toEqual([[FIRST_ROWS, GROUP_ROWS, 1]])
  })

  test('the first rows are counted over every file', () => {
    const { files, first } = groupRows(
      parsePatch(added('a.ts', 899) + added('b.ts', 500) + added('c.ts', 500)),
      false,
      undefined,
    )
    expect(files.map((file) => file.groups.map((group) => group.length))).toEqual([
      [900],
      [200, 200, 101],
      [200, 200, 101],
    ])
    expect(first).toBe(2)
  })

  test('a fold is one row with its lines', () => {
    const context = Array.from({ length: 2000 }, (_, at) => ` line ${at}`).join('\n')
    const patch = `--- a/a.ts\n+++ b/a.ts\n@@ -1,2000 +1,2001 @@\n${context}\n+new\n`
    expect(sizes(patch, false, 3)).toEqual([[6]])
  })

  test('the gutter and the copied text are read from the whole file', () => {
    const [file] = groupRows(parsePatch(added('a.ts', 12_000)), false, undefined).files
    expect(file?.width).toBe(5)
    expect(file?.now.split('\n')).toHaveLength(12_000)
  })
})
