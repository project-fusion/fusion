import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

/* Where the reader is left: after a turn grows under them, after history loads
   above them, and inside a transcript too long to draw. Every claim is about a
   box, so every one is the browser's. Run them with
   `bun run specs:browser chat`. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const geometry = hasLayout() ? test : (): void => {}

interface Turn {
  author?: string
  key?: string
  text: string
}

interface Chat extends HTMLElement {
  history: string
  pinned: boolean
  turns: readonly Turn[]
  updateComplete: Promise<unknown>
}

/* A resize observer reports on the frame after layout, and a window settles
   over a few renders, so a position is read after both. */
const frames = async (element: Chat, count = 4): Promise<void> => {
  for (let pass = 0; pass < count; pass++) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    await element.updateComplete
  }
}

const log = (element: Chat): HTMLElement => part(element, 'log') as HTMLElement
const fromBottom = (element: Chat): number => {
  const box = log(element)
  return box.scrollHeight - box.scrollTop - box.clientHeight
}
const top = (turn: Element | null | undefined): number =>
  turn?.getBoundingClientRect().top ?? Number.NaN

const LINE = 'The retries are hitting the old endpoint, so the rollback is the fix for now.'

const conversation = async (count = 12, attributes = ''): Promise<Chat> => {
  const turns = Array.from(
    { length: count },
    (_, index) =>
      `<helix-chat-message author="${index % 2 ? 'me' : 'them'}" state="sent">${index}. ${LINE}</helix-chat-message>`,
  ).join('')
  const element = (await mount(
    `<helix-chat label="Support" style="--chat-max-block-size: 16rem" ${attributes}>${turns}</helix-chat>`,
  )) as Chat
  await frames(element)
  return element
}

describe('a pinned transcript', () => {
  geometry('follows a turn that grows, to its last line', async () => {
    const element = await conversation()
    expect(fromBottom(element)).toBeLessThan(2)
    const last = element.querySelector('helix-chat-message:last-of-type') as HTMLElement
    for (let pass = 0; pass < 6; pass++) {
      last.textContent = `${last.textContent} ${LINE}`
      await frames(element, 2)
    }
    expect(fromBottom(element)).toBeLessThan(2)
    expect(element.pinned).toBe(true)
  })

  geometry('stays pinned when a turn grows by more than the threshold at once', async () => {
    /* Growth fires no scroll of its own, but the next scroll this element makes
       reads a bottom that has moved. Read as the reader leaving, a code block
       arriving in one piece would let go of every reader it was meant to hold. */
    const element = await conversation()
    const last = element.querySelector('helix-chat-message:last-of-type') as HTMLElement
    last.textContent = Array.from({ length: 12 }, () => LINE).join(' ')
    log(element).dispatchEvent(new Event('scroll'))
    await frames(element)
    expect(element.pinned).toBe(true)
    expect(fromBottom(element)).toBeLessThan(2)
  })

  geometry('lets go when the reader scrolls up', async () => {
    const element = await conversation()
    log(element).scrollTop = 0
    await frames(element)
    expect(element.pinned).toBe(false)
  })
})

describe('history loading above the reader', () => {
  geometry('leaves the turn they were reading where they were reading it', async () => {
    /* At the very top, which is where history is asked for and where Chromium's
       own scroll anchoring stands aside: anywhere below it the browser keeps the
       turn in place by itself, and this would pass with nothing here doing it. */
    const element = await conversation(12, 'history="more"')
    const box = log(element)
    box.scrollTop = 0
    await frames(element)
    const reading = element.querySelectorAll('helix-chat-message')[1]
    const before = top(reading)

    element.history = 'loading'
    await frames(element)
    expect(Math.abs(top(reading) - before)).toBeLessThan(2)

    const older = Array.from({ length: 5 }, (_, index) => {
      const turn = document.createElement('helix-chat-message')
      turn.setAttribute('author', 'them')
      turn.textContent = `Older ${index}. ${LINE}`
      return turn
    })
    element.prepend(...older)
    element.history = 'more'
    await frames(element)
    expect(Math.abs(top(reading) - before)).toBeLessThan(2)
    expect(box.scrollTop).toBeGreaterThan(100)
  })

  /* Away from the top, where a browser holds a reader's place by itself too, and
     the loading line goes in the same draw as the earlier turns come. */
  for (const at of [40, 300]) {
    geometry(`leaves a reader ${at} pixels down where they were as the line goes`, async () => {
      const element = await conversation(12, 'history="loading"')
      const box = log(element)
      box.scrollTop = at
      await frames(element)
      const reading = [...element.querySelectorAll('helix-chat-message')].find(
        (turn) => turn.getBoundingClientRect().bottom > box.getBoundingClientRect().top,
      )
      const before = top(reading)

      const older = Array.from({ length: 5 }, (_, index) => {
        const turn = document.createElement('helix-chat-message')
        turn.setAttribute('author', 'them')
        turn.textContent = `Older ${index}. ${LINE}`
        return turn
      })
      element.prepend(...older)
      /* A page that reads a box between the turns and the line, as one that
         draws them in two steps does: WebKit then moves the log up by the
         line's height, and a log at 40 went to its first turn. */
      await null
      top(reading)
      element.history = 'more'
      await frames(element)
      expect(Math.abs(top(reading) - before)).toBeLessThan(2)
      expect(box.scrollTop).toBeGreaterThan(at)
    })
  }

  geometry('asks once the reader reaches the top, and not before', async () => {
    const element = await conversation(12, 'history="more"')
    let asked = 0
    element.addEventListener('helix-history', () => {
      asked += 1
    })
    log(element).scrollTop = 200
    await frames(element)
    expect(asked).toBe(0)
    log(element).scrollTop = 0
    await frames(element)
    expect(asked).toBe(1)
  })
})

describe('a transcript fed as data', () => {
  const turns = (count: number, from = 0): Turn[] =>
    Array.from({ length: count }, (_, index) => ({
      author: (from + index) % 3 === 0 ? 'me' : 'them',
      key: `t${from + index}`,
      text:
        (from + index) % 4 === 0
          ? `${from + index}. ${LINE} ${LINE} ${LINE}`
          : `${from + index}. ${LINE}`,
    }))

  const fed = async (count: number): Promise<Chat> => {
    const element = (await mount(
      '<helix-chat label="Build" style="--chat-max-block-size: 20rem"></helix-chat>',
    )) as Chat
    element.turns = turns(count)
    await frames(element, 8)
    return element
  }

  /**
   * The fling's own clock, sixteen milliseconds a frame, which is the pace a
   * phone's momentum scrolls at.
   *
   * **The transcript reads the time between scroll events, and a runner's frames
   * are not a phone's.** The controller takes a box still for 150 milliseconds
   * as a fling that has ended, and squares its spacer with the scroll offset.
   * On a two-core runner one frame of this spec once took longer than that, so
   * the square landed mid-fling and was counted as the transcript ending it:
   * "expected 1 to be 0". While the clock runs, a timer with a delay waits for
   * the frames the spec draws, and every other timer runs as it would.
   */
  const flingClock = (): { stop: () => void; tick: (ms: number) => void } => {
    const set = window.setTimeout
    const clear = window.clearTimeout
    const due = new Map<number, { at: number; run: () => void }>()
    let now = 0
    let next = 0
    window.setTimeout = ((run: TimerHandler, delay?: number, ...rest: unknown[]) => {
      if (!delay || typeof run !== 'function') {
        return set(run, delay, ...rest)
      }
      next -= 1
      due.set(next, { at: now + delay, run: () => run(...rest) })
      return next
    }) as typeof window.setTimeout
    window.clearTimeout = ((id?: number) => {
      if (id === undefined || !due.delete(id)) {
        clear(id)
      }
    }) as typeof window.clearTimeout
    return {
      stop: () => {
        window.setTimeout = set
        window.clearTimeout = clear
        for (const timer of due.values()) {
          set(timer.run, Math.max(0, timer.at - now))
        }
        due.clear()
      },
      tick: (ms) => {
        now += ms
        for (const [id, timer] of [...due].sort(([, a], [, b]) => a.at - b.at)) {
          if (timer.at <= now && due.delete(id)) {
            timer.run()
          }
        }
      },
    }
  }

  const drawn = (element: Chat): HTMLElement[] => [
    ...(element.shadowRoot?.querySelectorAll<HTMLElement>('[part="turn"]') ?? []),
  ]
  const turnAt = (element: Chat, key: string): HTMLElement | undefined =>
    drawn(element).find((turn) => turn.textContent?.trim().startsWith(`${key.slice(1)}.`))

  geometry('opens at its latest turn, having drawn only a window', async () => {
    const element = await fed(2000)
    expect(drawn(element).length).toBeLessThan(60)
    expect(fromBottom(element)).toBeLessThan(2)
    const last = drawn(element).at(-1)
    expect(last?.textContent?.trim().startsWith('1999.')).toBe(true)
    const bottom = log(element).getBoundingClientRect().bottom
    expect(Math.abs((last?.getBoundingClientRect().bottom ?? 0) - bottom)).toBeLessThan(24)
  })

  geometry('keeps the turn under the reader when history is prepended', async () => {
    const element = await fed(300)
    const box = log(element)
    box.scrollTop = 120
    box.dispatchEvent(new Event('scroll'))
    await frames(element, 6)
    const reading = drawn(element).find(
      (turn) => turn.getBoundingClientRect().top > box.getBoundingClientRect().top,
    )
    const key = `t${reading?.textContent?.trim().split('.')[0]}`
    const before = top(reading)

    element.turns = [...turns(100, -100), ...element.turns]
    await frames(element, 6)
    expect(Math.abs(top(turnAt(element, key)) - before)).toBeLessThan(2)
  })

  geometry('holds the turn under the reader before the next frame, too', async () => {
    /* The turns drawn above the reader fill in after the render that draws
       them, and a timer can run before the next frame. On a Linux runner the
       controller's rest after a scroll did, read the reader's place before
       those turns were measured, and left the turn 55.5 pixels away. Read
       here in the first task after the history arrives. */
    const element = await fed(300)
    const box = log(element)
    box.scrollTop = 120
    box.dispatchEvent(new Event('scroll'))
    await frames(element, 6)
    const reading = drawn(element).find(
      (turn) => turn.getBoundingClientRect().top > box.getBoundingClientRect().top,
    )
    const key = `t${reading?.textContent?.trim().split('.')[0]}`
    const before = top(reading)

    element.turns = [...turns(100, -100), ...element.turns]
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(Math.abs(top(turnAt(element, key)) - before)).toBeLessThan(2)
  })

  geometry(
    'writes no scroll offset during a fling, and moves no turn under the reader',
    async () => {
      /* Driven a frame at a time, the way a phone's momentum drives it. The turns
       are one line or three against an estimate of 72 pixels, so every turn the
       fling draws above the reader is news, and putting the reader back by a
       write to the scroll offset ends a fling on iOS. A turn moves in the
       content only when something above it changed height and nothing made up
       for it; what the transcript writes is counted apart from the fling. */
      const element = await fed(2000)
      const box = log(element)
      box.scrollTop = Math.floor(box.scrollHeight / 2)
      box.dispatchEvent(new Event('scroll'))
      await frames(element, 8)
      expect(element.pinned).toBe(false)
      /* Longer than the controller waits before it squares its spacer. */
      await new Promise((resolve) => setTimeout(resolve, 200))
      const own = Object.getOwnPropertyDescriptor(
        Element.prototype,
        'scrollTop',
      ) as PropertyDescriptor
      let driving = false
      let wrote = 0
      Object.defineProperty(box, 'scrollTop', {
        configurable: true,
        get: () => own.get?.call(box),
        set: (value: number) => {
          const from = own.get?.call(box) as number
          own.set?.call(box, value)
          if (!driving) {
            wrote += (own.get?.call(box) as number) - from
          }
        },
      })
      const offsets = (): Map<string, number> => {
        const frame = box.getBoundingClientRect()
        const found = new Map<string, number>()
        for (const turn of drawn(element)) {
          const rect = turn.getBoundingClientRect()
          if (rect.bottom > frame.top && rect.top < frame.bottom) {
            found.set(turn.dataset.index ?? '', rect.top - frame.top + box.scrollTop)
          }
        }
        return found
      }
      try {
        for (const speed of [-60, 60]) {
          /* The spacer squared with the scroll offset while the log was still,
           which is the one write this allows, is not the fling's. */
          wrote = 0
          let writes = 0
          let shift = 0
          let before = offsets()
          let velocity = speed
          const clock = flingClock()
          try {
            for (let frame = 0; frame < 24; frame++) {
              driving = true
              box.scrollTop += velocity
              driving = false
              velocity *= 0.95
              /* Read once the frame is painted. A turn's message draws itself
               after the transcript, so its height is heard through a resize
               observer, which runs after the animation frame callbacks and
               before paint. */
              await new Promise((resolve) => requestAnimationFrame(resolve))
              await new Promise((resolve) => setTimeout(resolve))
              await element.updateComplete
              const after = offsets()
              const still = [...after].find(([index]) => before.has(index))
              if (still) {
                shift = Math.max(shift, Math.abs(still[1] - (before.get(still[0]) ?? 0) - wrote))
              }
              writes += wrote === 0 ? 0 : 1
              wrote = 0
              before = after
              clock.tick(16)
            }
          } finally {
            clock.stop()
          }
          expect(writes).toBe(0)
          expect(shift).toBeLessThan(1)
          await new Promise((resolve) => setTimeout(resolve, 200))
        }
      } finally {
        delete (box as { scrollTop?: number }).scrollTop
      }
    },
  )

  geometry('places a turn scrolled to by what the turns above it measured', async () => {
    /* Row n is named n, so the name and the index are checked against each
       other: a window that drifted from its placement draws a name that does
       not match the index it claims. */
    const element = await fed(2000)
    const box = log(element)
    box.scrollTop = Math.floor(box.scrollHeight / 2)
    box.dispatchEvent(new Event('scroll'))
    await frames(element, 8)
    for (const turn of drawn(element)) {
      expect(turn.textContent?.trim().startsWith(`${turn.dataset.index}.`)).toBe(true)
    }
    const visible = drawn(element).filter((turn) => {
      const rect = turn.getBoundingClientRect()
      const frame = box.getBoundingClientRect()
      return rect.bottom > frame.top && rect.top < frame.bottom
    })
    expect(visible.length).toBeGreaterThan(0)
  })
})

describe('what is said', () => {
  geometry('is out of sight and still in the accessibility tree', async () => {
    const element = await conversation(2)
    const live = part(element, 'live') as HTMLElement
    const rect = live.getBoundingClientRect()
    expect(getComputedStyle(live).display).not.toBe('none')
    expect(rect.width).toBeLessThanOrEqual(1)
    expect(rect.height).toBeLessThanOrEqual(1)
  })
})

describe('a reader moving between turns of a long transcript', () => {
  /* Unpinning asked for an update, and that update put the reader's old place
     back after focus had scrolled to the turn: the transcript went back to the
     bottom, pinned again, and the turn a reader was on sat out of view. */
  const press = (from: Element, key: string): void => {
    from.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
    )
  }
  const shown = (element: Chat, turn: Element): boolean => {
    const box = log(element).getBoundingClientRect()
    const rect = turn.getBoundingClientRect()
    return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1
  }

  geometry(
    'sees the turn it is on, and leaves the transcript unpinned until the last',
    async () => {
      const turns = Array.from(
        { length: 30 },
        (_, index) =>
          `<helix-chat-message author="${index % 2 ? 'me' : 'them'}" state="sent">Message number ${index} with some text to fill space in the transcript</helix-chat-message>`,
      ).join('')
      const element = (await mount(
        `<helix-chat label="Support" style="display: flex; block-size: 400px">${turns}</helix-chat>`,
      )) as Chat
      await frames(element)
      const all: Element[] = [...element.querySelectorAll('helix-chat-message')]
      expect(fromBottom(element)).toBeLessThan(1)
      log(element).focus()
      press(log(element), 'PageDown')
      await frames(element)
      for (let step = 0; step < 6; step += 1) {
        press(document.activeElement as Element, 'PageUp')
        await frames(element)
        const focused = document.activeElement as Element
        expect(all.indexOf(focused)).toBeLessThan(all.length - 1)
        expect(shown(element, focused)).toBe(true)
        expect(element.pinned).toBe(false)
      }
      /* The newest turn is the bottom, and a reader on it is following again. */
      for (let step = 0; step < all.length; step += 1) {
        press(document.activeElement as Element, 'PageDown')
      }
      await frames(element)
      expect(document.activeElement).toBe(all.at(-1) as Element)
      expect(shown(element, all.at(-1) as Element)).toBe(true)
      expect(element.pinned).toBe(true)
    },
  )
})
