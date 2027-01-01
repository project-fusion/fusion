import { describe, expect, test } from 'bun:test'
import { arranged, type DataRow } from '@fusion.dev/helix-core'
import { mostArguments } from '@fusion.dev/helix-testing/most-arguments'
import { bandAt, bandsThrough, groupKeyOf, groupRows } from './group.js'

const tasks: DataRow[] = [
  { name: 'Write the brief', owner: { team: 'docs' }, size: 3, status: 'todo' },
  { name: 'Fix the build', owner: { team: 'infra' }, size: 1, status: 'doing' },
  { name: 'Ship the release', owner: { team: 'infra' }, size: 5, status: 'done' },
  { name: 'Answer the review', owner: { team: 'docs' }, size: 2, status: 'doing' },
  { name: 'Plan the week', size: 4 },
  { name: 'Read the notes', owner: { team: 'docs' }, size: 8, status: 'todo' },
]

const axes = [
  { field: 'name', order: (row: DataRow) => row.name },
  { field: 'size', order: (row: DataRow) => row.size },
]

const names = (rows: readonly DataRow[]) => rows.map((row) => row.name)
const unnamed = 'No group'

describe('groupKeyOf', () => {
  test('reads a field, a path, or a function, as text', () => {
    expect(groupKeyOf({ status: 'todo' }, 'status')).toBe('todo')
    expect(groupKeyOf({ owner: { team: 'docs' } }, 'owner.team')).toBe('docs')
    expect(groupKeyOf({ size: 3 }, (row) => ((row.size as number) > 2 ? 'large' : 'small'))).toBe(
      'large',
    )
    expect(groupKeyOf({ done: false }, 'done')).toBe('false')
  })

  test('reads a missing value as the empty key', () => {
    expect(groupKeyOf({}, 'status')).toBe('')
    expect(groupKeyOf({ status: null }, 'status')).toBe('')
  })
})

describe('groupRows', () => {
  test('orders the groups by their first row, and keeps each group in the order it came', () => {
    const { bands, rows } = groupRows(tasks, 'status', { unnamed })
    expect(bands.map((band) => band.key)).toEqual(['todo', 'doing', 'done', ''])
    expect(names(rows)).toEqual([
      'Write the brief',
      'Read the notes',
      'Fix the build',
      'Answer the review',
      'Ship the release',
      'Plan the week',
    ])
  })

  test('counts each group, and says where its first row sits', () => {
    const { bands } = groupRows(tasks, 'status', { unnamed })
    expect(bands.map(({ count, start }) => [count, start])).toEqual([
      [2, 0],
      [2, 2],
      [1, 4],
      [1, 5],
    ])
  })

  test('names a group by its label, its key, or the words for no value', () => {
    const { bands } = groupRows(tasks, 'status', {
      groups: [{ key: 'doing', label: 'In progress' }, { key: 'todo' }],
      unnamed,
    })
    expect(bands.map((band) => band.label)).toEqual(['In progress', 'todo', 'done', 'No group'])
  })

  test('puts the listed groups first, in the order listed, and the rest after', () => {
    const { bands } = groupRows(tasks, 'status', {
      groups: [{ key: 'done' }, { key: '' }, { key: 'doing' }],
      unnamed,
    })
    expect(bands.map((band) => band.key)).toEqual(['done', '', 'doing', 'todo'])
  })

  test('draws no band for a group with no rows, listed or not', () => {
    const { bands } = groupRows(tasks, 'status', {
      groups: [{ key: 'blocked', label: 'Blocked' }],
      unnamed,
    })
    expect(bands.map((band) => band.key)).not.toContain('blocked')
    expect(groupRows([], 'status', { unnamed }).bands).toEqual([])
  })

  test('takes the first of a key listed twice', () => {
    const { bands } = groupRows(tasks, 'status', {
      groups: [
        { key: 'done', label: 'Shipped' },
        { key: 'done', label: 'Finished' },
      ],
      unnamed,
    })
    expect(bands[0]?.label).toBe('Shipped')
  })

  test('groups by a function of the row', () => {
    const { bands } = groupRows(tasks, (row) => (row.owner as { team?: string })?.team, {
      unnamed,
    })
    expect(bands.map(({ count, key }) => [key, count])).toEqual([
      ['docs', 3],
      ['infra', 2],
      ['', 1],
    ])
  })

  test('sorts within each group, and leaves the groups where they are', () => {
    const sorted = arranged(tasks, axes, { query: '', spec: 'size:desc' }).rows
    const { bands, rows } = groupRows(sorted, 'status', { arrival: tasks, unnamed })
    expect(bands.map((band) => band.key)).toEqual(['todo', 'doing', 'done', ''])
    expect(rows.map((row) => row.size)).toEqual([8, 3, 2, 1, 5, 4])
  })

  test('orders the groups by the rows as they arrived, before a filter or a sort', () => {
    const found = arranged(tasks, axes, { query: '', spec: 'name:asc' }).rows
    expect(groupRows(found, 'status', { unnamed }).bands[0]?.key).toBe('doing')
    expect(groupRows(found, 'status', { arrival: tasks, unnamed }).bands[0]?.key).toBe('todo')
  })

  test('hides a group a filter empties, and counts what the filter left', () => {
    const found = arranged(tasks, axes, { query: 'the b', spec: '' }).rows
    const { bands, rows } = groupRows(found, 'status', { unnamed })
    expect(names(rows)).toEqual(['Write the brief', 'Fix the build'])
    expect(bands.map(({ count, key }) => [key, count])).toEqual([
      ['todo', 1],
      ['doing', 1],
    ])
  })
})

describe('bandAt and bandsThrough', () => {
  const { bands } = groupRows(tasks, 'status', { unnamed })

  test('finds the group a row of the grouped rows falls in', () => {
    expect([0, 1, 2, 3, 4, 5].map((index) => bandAt(bands, index)?.key)).toEqual([
      'todo',
      'todo',
      'doing',
      'doing',
      'done',
      '',
    ])
    expect(bandAt(bands, 6)).toBeUndefined()
    expect(bandAt(bands, -1)).toBeUndefined()
  })

  test('counts the bands drawn above a row, all of them past the last', () => {
    expect([-1, 0, 1, 2, 4, 5, 6].map((index) => bandsThrough(bands, index))).toEqual([
      0, 1, 1, 2, 3, 4, 4,
    ])
  })
})

/* A list spread into one call throws past an engine's limit. */
test('a long group is not passed as arguments', async () => {
  const many = Array.from({ length: 400 }, (_, size) => ({ size, status: 'todo' }))
  let rows: readonly DataRow[] = []
  const most = await mostArguments(() => {
    ;({ rows } = groupRows(many, 'status', { unnamed }))
  })
  expect(rows).toHaveLength(400)
  expect(most).toBeLessThan(100)
})
