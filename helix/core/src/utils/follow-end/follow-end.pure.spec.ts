import { describe, expect, test } from 'bun:test'
import { FollowEnd, type FollowedBox } from './follow-end.js'

/** A box 100 pixels tall that keeps its offset inside what it holds, as a browser's does. */
class Box extends EventTarget implements FollowedBox {
  private height: number
  private shown = 100
  private top = 0

  constructor(height: number) {
    super()
    this.height = height
  }

  private settle(): void {
    this.top = Math.max(0, Math.min(this.top, this.height - this.shown))
  }

  get clientHeight(): number {
    return this.shown
  }
  set clientHeight(next: number) {
    this.shown = next
    this.settle()
  }

  get scrollHeight(): number {
    return this.height
  }
  set scrollHeight(next: number) {
    this.height = next
    this.settle()
  }

  get scrollTop(): number {
    return this.top
  }
  set scrollTop(next: number) {
    this.top = next
    this.settle()
  }
}

const kept = (scrollHeight = 1000) => {
  const box = new Box(scrollHeight)
  const end = new FollowEnd(() => box)
  end.stick()
  return { box, end }
}

const key = (box: FollowedBox, name: string, init: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({ composedPath: () => [box], key: name, ...init }) as unknown as KeyboardEvent

describe('FollowEnd', () => {
  test('scrolls to the end, and has not been left there', () => {
    const { box, end } = kept()
    expect(box.scrollTop).toBe(900)
    expect(end.left()).toBe(false)
  })

  test('is left by a scroll up of a few pixels, before any event says so', () => {
    const { box, end } = kept()
    box.scrollTop -= 8
    expect(end.left()).toBe(true)
  })

  test('is not left by content that grows under it', () => {
    const { box, end } = kept()
    box.scrollHeight = 1400
    expect(end.left()).toBe(false)
  })

  test('is not left by content that shrinks, nor by a box that grows taller', () => {
    const { box, end } = kept()
    box.scrollHeight = 700
    expect(end.left()).toBe(false)
    end.stick()
    box.clientHeight = 300
    /* A line arrives in the same task, so the box is not at its end either. */
    box.scrollHeight = 720
    expect(end.left()).toBe(false)
  })

  test('stays left while a render pulls the box to a shorter end', () => {
    const { box, end } = kept()
    box.scrollTop -= 8
    expect(end.left()).toBe(true)
    box.scrollHeight = 500
    expect(end.left()).toBe(true)
  })

  test('is followed again once the reader moves back toward the end', () => {
    const { box, end } = kept()
    box.scrollTop -= 40
    expect(end.left()).toBe(true)
    expect(end.scrolled()).toBe(false)
    box.scrollTop += 30
    expect(end.scrolled()).toBe(true)
    expect(end.left()).toBe(false)
  })

  test('is not followed again where room measured above the reader moves the offset', () => {
    const { box, end } = kept()
    box.scrollTop -= 40
    end.left()
    end.scrolled()
    box.scrollHeight += 60
    box.scrollTop += 60
    end.scrolled()
    expect(end.left()).toBe(true)
  })

  test('has not been left once released', () => {
    const { box, end } = kept()
    end.release()
    box.scrollTop = 0
    expect(end.left()).toBe(false)
  })

  test('is left by a key that scrolls up, before the box moves', () => {
    for (const press of [
      { name: 'ArrowUp' },
      { name: 'Home' },
      { name: 'PageUp' },
      { init: { shiftKey: true }, name: ' ' },
    ]) {
      const { box, end } = kept()
      end.pressed(key(box, press.name, press.init))
      expect(end.left()).toBe(true)
    }
  })

  test('is not left by another key, a key in what it holds, or a box that does not scroll', () => {
    const { box, end } = kept()
    end.pressed(key(box, 'ArrowDown'))
    end.pressed(key(box, ' '))
    end.pressed(key(box, 'ArrowUp', { defaultPrevented: true }))
    end.pressed(key(new Box(1000), 'ArrowUp'))
    expect(end.left()).toBe(false)
    const short = kept(80)
    short.end.pressed(key(short.box, 'ArrowUp'))
    expect(short.end.left()).toBe(false)
  })
})
