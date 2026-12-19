import { describe, expect, test } from 'bun:test'
import { type ChartData, isChartData, rowsFromData, seriesFromData } from './read-data.js'

const CHANNELS: ChartData = {
  caption: 'Sessions by channel',
  columns: ['Month', 'Direct', 'Notes', 'Referral'],
  rows: [
    ['Jan', 1200, 'launch', { text: '$4k', value: 4000 }],
    ['Feb', null, '', '8'],
    ['Mar', 2000, 'sale', 'n/a'],
  ],
}

/* A chart could read only a table; data in the same shape reads the same way,
   so every chart drawing from `series` and `sourceRows` draws it unchanged. */
describe('data read as series', () => {
  test('one per column with numbers, a blank keeping its row, words not a number', () => {
    expect(seriesFromData(CHANNELS)).toEqual([
      {
        name: 'Direct',
        points: [
          { at: 0, label: 'Jan', value: 1200 },
          { at: 2, label: 'Mar', value: 2000 },
        ],
      },
      {
        name: 'Referral',
        points: [
          { at: 0, label: 'Jan', value: 4000 },
          { at: 1, label: 'Feb', value: 8 },
        ],
      },
    ])
  })

  test('a lone column with no heading takes the caption as its name', () => {
    const lone = seriesFromData({ caption: 'Sessions', columns: ['Month'], rows: [['Jan', 3]] })
    expect(lone.map((one) => one.name)).toEqual(['Sessions'])
  })
})

describe('data read as rows', () => {
  test('keeps every cell with its words, a number written in the locale', () => {
    const [jan, feb] = rowsFromData(CHANNELS, 'de')
    expect(jan).toEqual({
      cells: [
        { name: 'Direct', text: '1.200', value: 1200 },
        { name: 'Notes', text: 'launch' },
        { name: 'Referral', text: '$4k', value: 4000 },
      ],
      label: 'Jan',
    })
    expect(feb?.cells[0]).toEqual({ name: 'Direct', text: '' })
  })
})

/* An array of rows in place of `{ columns, rows }` threw from a chart's render. */
describe('the shape of data', () => {
  test('is columns and rows, each row an array', () => {
    expect(isChartData(CHANNELS)).toBe(true)
    expect(isChartData({ columns: [], rows: [] })).toBe(true)
  })

  test('and anything else is refused', () => {
    expect(
      isChartData([
        ['Month', 'Direct'],
        ['Jan', 1],
      ]),
    ).toBe(false)
    expect(isChartData({ columns: ['Month'] })).toBe(false)
    expect(isChartData({ columns: ['Month'], rows: ['Jan', 1] })).toBe(false)
    expect(isChartData(null)).toBe(false)
    expect(isChartData('Jan,1')).toBe(false)
  })
})

/* A heading is words a page translates. A column given a key is matched by
   it in every list of series, and shown by its label. */
describe('a column with a key', () => {
  test('names its series by its label and carries the key', () => {
    const [direct, referral] = seriesFromData({
      columns: ['Month', { key: 'direct', label: 'Directo' }, 'Referral'],
      rows: [['Jan', 1, 2]],
    })
    expect(direct).toMatchObject({ key: 'direct', name: 'Directo' })
    expect(referral?.key).toBeUndefined()
    expect(
      rowsFromData({
        columns: ['Month', { key: 'direct', label: 'Directo' }],
        rows: [['Jan', 1]],
      })[0]?.cells[0]?.name,
    ).toBe('Directo')
  })
})
