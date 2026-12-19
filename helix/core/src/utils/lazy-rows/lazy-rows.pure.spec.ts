import { describe, expect, test } from 'bun:test'
import { readData } from '../read-data/read-data.js'
import { lazyRows, rowLabels, rowShape, rowValues } from './lazy-rows.js'

/* A chart holds each reading once, in its series, and builds a row when one
   is asked for. Built ahead, the rows were a second copy of every reading,
   with every number written out: 49.8 MB for 100,000 rows of three series,
   against 14.6 MB now (December 18, 2026). */
describe('rows built when asked for', () => {
  const DATA = {
    columns: ['Month', 'Direct', 'Notes'],
    rows: [
      ['Jan', 1200, 'launch'],
      ['Feb', null, ''],
      ['Mar', 2000, 'sale'],
    ] as const,
  }

  test('are an array to whatever reads one', () => {
    const { rows } = readData({ ...DATA, rows: [...DATA.rows] }, 'en')
    expect(Array.isArray(rows)).toBe(true)
    expect(rows).toHaveLength(3)
    expect(rows[2]?.label).toBe('Mar')
    expect([...rows].map((row) => row.label)).toEqual(['Jan', 'Feb', 'Mar'])
    expect(rows.find((row) => row.label === 'Feb')?.cells[0]).toEqual({ name: 'Direct', text: '' })
    expect(rows.slice(1).map((row) => row.label)).toEqual(['Feb', 'Mar'])
    expect(rows[3]).toBeUndefined()
  })

  test('write a number in the locale only when its cells are read', () => {
    let read = 0
    const rows = lazyRows(
      2,
      (at) => ({ label: `R${at}` }),
      (at) => {
        read += 1
        return [{ name: 'A', text: String(at) }]
      },
      { names: ['A'], numeric: [false] },
    )
    expect(rows.map((row) => row.label)).toEqual(['R0', 'R1'])
    expect(read).toBe(0)
    expect(rows[1]?.cells[0]?.text).toBe('1')
    expect(read).toBe(1)
  })

  test('say what they share without building a row', () => {
    const { rows } = readData({ ...DATA, rows: [...DATA.rows] }, 'en')
    expect(rowShape(rows)).toEqual({ names: ['Direct', 'Notes'], numeric: [true, false] })
    expect(rowLabels(rows)).toEqual(['Jan', 'Feb', 'Mar'])
    expect(rowValues(rows, 0)).toEqual([1200, undefined, 2000])
    expect(rowValues(rows, 1)).toEqual([undefined, undefined, undefined])
  })

  test('and a plain array answers the same by reading each row', () => {
    const rows = [
      { cells: [{ name: 'Direct', text: '1', value: 1 }], label: 'Jan' },
      { cells: [{ name: 'Direct', text: '' }], label: 'Feb' },
    ]
    expect(rowShape(rows)).toEqual({ names: ['Direct'], numeric: [true] })
    expect(rowLabels(rows)).toEqual(['Jan', 'Feb'])
    expect(rowValues(rows, 0)).toEqual([1, undefined])
  })
})
