import { expect, test } from 'bun:test'
import { mostArguments } from './most-arguments.js'

test('counts the longest call, through an await, and puts the functions back', async () => {
  const { max } = Math
  const { push } = Array.prototype
  const list = Array.from({ length: 300 }, (_, at) => at)
  expect(await mostArguments(() => Math.max(...list))).toBe(300)
  expect(
    await mostArguments(async () => {
      await Promise.resolve()
      ;[].push(...(list as never[]))
    }),
  ).toBe(300)
  expect(await mostArguments(() => list.reduce((high, one) => Math.max(high, one), 0))).toBe(2)
  expect(Math.max).toBe(max)
  expect(Array.prototype.push).toBe(push)
})

test('puts the functions back where the code throws', async () => {
  const { min } = Math
  await expect(
    mostArguments(() => {
      throw new Error('no')
    }),
  ).rejects.toThrow('no')
  expect(Math.min).toBe(min)
})
