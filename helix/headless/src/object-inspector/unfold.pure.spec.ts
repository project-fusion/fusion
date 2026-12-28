import { describe, expect, test } from 'bun:test'
import { runsOutside, uncovering } from './unfold.js'

describe('the rows that open or close', () => {
  test('are found in runs, each after the row before it', () => {
    const now = ['', '/a', '/a/0', '/a/1', '/b', '/b/0']
    expect(runsOutside(now, new Set(['', '/a', '/b']))).toEqual([
      { after: '/a', from: 2, to: 4 },
      { after: '/b', from: 5, to: 6 },
    ])
  })

  test('a tree whose rows are all new has no run to move', () => {
    expect(runsOutside(['/x', '/y'], new Set())).toEqual([])
  })
})

describe('uncovering a row', () => {
  const sizes = (frames: Keyframe[]) => frames.map((one) => [one.offset, one.blockSize])

  test('the first of three rows opens in the first third', () => {
    expect(sizes(uncovering(0, 20, 0, 60))).toEqual([
      [0, '0px'],
      [0, '0px'],
      [1 / 3, '20px'],
      [1, '20px'],
    ])
  })

  test('the last of three rows waits for the two above it', () => {
    expect(sizes(uncovering(40, 20, 0, 60))).toEqual([
      [0, '0px'],
      [2 / 3, '0px'],
      [1, '20px'],
      [1, '20px'],
    ])
  })

  test('a branch opened again while it closes goes on from its height', () => {
    expect(sizes(uncovering(0, 20, 30, 60))[0]).toEqual([0, '20px'])
    expect(sizes(uncovering(20, 20, 30, 60))[0]).toEqual([0, '10px'])
    expect(sizes(uncovering(40, 20, 30, 60))[0]).toEqual([0, '0px'])
  })
})
