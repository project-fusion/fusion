import { HelixRoot, pauseMotion } from '@fusion.dev/helix-native'
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import { act, render, screen } from '@testing-library/react-native'
import { jsx } from 'helix-shared/jsx-runtime'

/* `helix-voice-level` on a phone: the shapes core works out, in paths. */

const rooted = (props: Record<string, unknown>) => (
  <HelixRoot mode="light">{jsx('helix-voice-level', props) as never}</HelixRoot>
)

/** Each path drawn, by the `d` it was given. */
const paths = () => [...JSON.stringify(screen.toJSON()).matchAll(/"d":"([^"]*)"/g)].map((m) => m[1])

const frames = (count: number) =>
  act(async () => {
    jest.advanceTimersByTime(count * 16)
  })

describe('voice level', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })
  afterEach(() => {
    pauseMotion(false)
    jest.useRealTimers()
  })

  test('is an image named by its label, and by the fallback without one', async () => {
    await render(rooted({ label: 'Your voice', still: true }))
    expect(screen.getByRole('image', { name: 'Your voice' })).toBeTruthy()
    await screen.rerender(rooted({ still: true }))
    expect(screen.getByRole('image', { name: 'Voice level' })).toBeTruthy()
  })

  test('draws a bar for each of 24, the middle half in the stronger color', async () => {
    await render(rooted({ level: 0.5, still: true }))
    expect(paths().map((path) => path?.match(/M/g)?.length)).toEqual([12, 12])
  })

  test('draws three waves, flat at rest', async () => {
    await render(rooted({ pattern: 'waves', still: true }))
    expect(paths()).toHaveLength(3)
    const heights = new Set(
      paths()[2]
        ?.match(/L[\d.]+ ([\d.]+)/g)
        ?.map((at) => +at.split(' ')[1]),
    )
    expect(heights.size).toBe(1)
  })

  test('moves toward a reading a frame at a time, and stops once it has rested', async () => {
    await render(rooted({ level: 0 }))
    const rest = paths()
    const timers = jest.getTimerCount()
    await screen.rerender(rooted({ level: 1 }))
    await frames(3)
    const rising = paths()
    expect(rising).not.toEqual(rest)
    await frames(40)
    expect(paths()).not.toEqual(rising)
    await screen.rerender(rooted({ level: 0 }))
    await frames(200)
    expect(paths()).toEqual(rest)
    expect(jest.getTimerCount()).toBeLessThanOrEqual(timers)
  })

  test('draws one bar over a track where motion is paused', async () => {
    pauseMotion()
    await render(rooted({ level: 0.5 }))
    expect(paths().map((path) => path?.match(/M/g)?.length)).toEqual([1, 1])
    await frames(3)
    expect(paths()).toHaveLength(2)
  })
})
