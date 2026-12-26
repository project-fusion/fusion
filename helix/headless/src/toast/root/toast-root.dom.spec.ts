import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { internalsOf, mount, nextFrame, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../../switch/index.js')
  await import('../index.js')
})

type Item = HTMLElement & {
  dismiss(): boolean
  duration?: number
  open: boolean
  pause(): void
  resume(): void
  updateComplete: Promise<boolean>
}

/**
 * How long to wait on a 40ms clock before calling it stopped.
 *
 * **Not a fixed sleep: 250ms was six times the duration and still lost.** A
 * loaded runner throttles timers, and the clock these assert is one hover or
 * focus away from being held deliberately. Waiting on the outcome costs nothing
 * when it passes, which is almost always.
 *
 * **Under the harness timeout.** `TIMEOUT` in
 * `@fusion.dev/helix-testing/browser` is 2000ms, so a poll of exactly that kills
 * the test before it can assert and prints `timed out after 2000ms` where the
 * diagnostic should be. A budget has to leave room to report.
 */
const LATEST = 1200

/** Polls to the outcome rather than sleeping at it. */
const closes = async (found: Item): Promise<void> => {
  const until = Date.now() + LATEST
  while (Date.now() < until && found.open) {
    await new Promise((done) => setTimeout(done, 20))
  }
  await found.updateComplete
}

/**
 * The state, compared as a string so the failure carries it.
 *
 * **`expect(value, message)` drops the message under bun**, leaving
 * `expected true to be false` and nothing else. What is needed is whether the
 * clock was stopped on purpose: a timer that did not fire and a timer that was
 * deliberately held are different faults, and the pause on hover and focus is
 * what makes the second one possible. Folding it into the compared value is the
 * only form bun prints.
 */
const state = (found: Item): string =>
  `open=${found.open} paused=${found.hasAttribute('data-paused')}`

const region = async (items = ''): Promise<HTMLElement> =>
  (await mount(
    `<helix-headless-toast label="Notifications">${items}</helix-headless-toast>`,
  )) as HTMLElement

/** Puts back a global a case replaced. */
let restore: (() => void) | undefined

afterEach(() => {
  restore?.()
  restore = undefined
})

describe('toast region', () => {
  test('is a landmark, and not itself a live region', async () => {
    /* A region, so a reader finds the stack among the page's landmarks. Not
       live: a polite stack holding an assertive danger message made that
       message news to both. The `live` parts say each arrival once. */
    const host = await region()
    const internals = internalsOf(host)
    expect(internals?.role).toBe('region')
    expect(internals?.ariaLive ?? null).toBeNull()
  })

  test('says its hotkey in its name, in the consumer’s words', async () => {
    const host = (await mount(
      '<helix-headless-toast label="Mitteilungen ({hotkey})" hotkey="Alt+T"></helix-headless-toast>',
    )) as HTMLElement
    expect(internalsOf(host)?.ariaLabel).toBe('Mitteilungen (Alt+T)')
    const plain = (await mount('<helix-headless-toast></helix-headless-toast>')) as HTMLElement
    expect(internalsOf(plain)?.ariaLabel).toBe('Notifications (F8)')
  })

  test('says an arrival once, politely, and a danger one assertively, and nothing when one goes', async () => {
    const host = await region()
    const [polite, urgent] = [...(host.shadowRoot?.querySelectorAll('[part="live"]') ?? [])]
    expect(polite?.getAttribute('role')).toBe('status')
    expect(urgent?.getAttribute('role')).toBe('alert')
    const frame = nextFrame
    const words = (): string[] => [polite?.textContent ?? '', urgent?.textContent ?? '']
    const add = host as HTMLElement & {
      add(
        message: string,
        options?: { action?: Element; heading?: string; tone?: string },
      ): HTMLElement
      updateComplete: Promise<unknown>
    }
    const undo = document.createElement('button')
    undo.textContent = 'Undo'
    const saved = add.add('Your changes are kept.', {
      action: undo,
      heading: 'Draft saved',
    }) as Item
    await frame()
    await add.updateComplete
    expect(words()).toEqual(['Draft saved. Your changes are kept.', ''])
    add.add('Could not reach the server', { tone: 'danger' })
    await frame()
    await add.updateComplete
    expect(words()).toEqual(['', 'Error. Could not reach the server'])
    await new Promise((done) => setTimeout(done, 1100))
    await add.updateComplete
    expect(words()).toEqual(['', ''])
    /* A dismissal read aloud is every removal narrated. */
    saved.dismiss()
    await frame()
    await add.updateComplete
    expect(words()).toEqual(['', ''])
  })

  test('says messages added in one task as separate sentences', async () => {
    const host = (await region()) as HTMLElement & {
      add(message: string): HTMLElement
      updateComplete: Promise<unknown>
    }
    const [polite] = [...(host.shadowRoot?.querySelectorAll('[part="live"]') ?? [])]
    host.add('Saved to drafts')
    host.add('Upload finished')
    await nextFrame()
    await host.updateComplete
    expect(polite?.textContent).toBe('Saved to drafts. Upload finished')
  })

  test('says every message that arrives before the frame, from separate tasks', async () => {
    /* The accessibility tree is built once a frame, so a second arrival in a
       later task of the same frame must add to the words and not replace them. */
    const frames: FrameRequestCallback[] = []
    const real = globalThis.requestAnimationFrame
    restore = () => {
      globalThis.requestAnimationFrame = real
    }
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback): number => {
      frames.push(callback)
      return frames.length
    }
    const host = (await region()) as HTMLElement & {
      add(message: string, options?: { tone?: string }): HTMLElement
      updateComplete: Promise<unknown>
    }
    const [polite, urgent] = [...(host.shadowRoot?.querySelectorAll('[part="live"]') ?? [])]
    host.add('First')
    await new Promise((done) => setTimeout(done, 0))
    host.add('Second')
    host.add('Gone', { tone: 'danger' })
    await new Promise((done) => setTimeout(done, 0))
    for (const callback of frames.splice(0)) {
      callback(0)
    }
    await host.updateComplete
    expect([polite?.textContent, urgent?.textContent]).toEqual(['First. Second', 'Error. Gone'])
  })

  test('the name is on the host through internals, not as an attribute', async () => {
    const host = await region()
    expect(host.hasAttribute('role')).toBe(false)
    expect(internalsOf(host)?.ariaLabel).toBe('Notifications')
  })
})

describe('toast item', () => {
  const item = async (attrs = ''): Promise<Item> => {
    const host = await region(
      `<helix-headless-toast-item ${attrs}>Saved</helix-headless-toast-item>`,
    )
    const found = host.querySelector('helix-headless-toast-item') as Item
    await found.updateComplete
    return found
  }

  test('it goes when asked, and takes itself out of no list at all', async () => {
    /* Two halves. The message hides itself, which is what every other stateful
       thing here does when nothing has claimed it, and it stays in the DOM,
       because the consumer owns the list and a node removed under a framework
       would be put straight back. */
    const found = await item('dismissible')
    let seen = ''
    found.addEventListener('helix-dismiss', (event) => {
      seen = (event as CustomEvent<{ label: string }>).detail.label
    })
    expect(found.dismiss()).toBe(true)
    expect(seen).toBe('Saved')
    // The property answers at once; the mirror is written by the next render,
    // which is what `data-` attributes are and why they are not the state.
    expect(found.open).toBe(false)
    await found.updateComplete
    expect(found.hasAttribute('data-closed')).toBe(true)
    expect(found.isConnected).toBe(true)
  })

  test('a declared `open` is a seed, and dismissing closes it', async () => {
    /* The element dismisses itself, and a consumer who wants the decision
       refuses it. Declaring `open` is a seed and not a claim of ownership, so
       it does not turn that off. */
    const found = await item('dismissible open')
    let asked = false
    found.addEventListener('helix-dismiss', () => {
      asked = true
    })
    found.dismiss()
    await found.updateComplete
    expect(asked).toBe(true)
    expect(found.open).toBe(false)

    found.open = false
    await found.updateComplete
    expect(found.open).toBe(false)
  })

  test('a refused dismissal leaves it showing', async () => {
    const found = await item('dismissible')
    found.addEventListener('helix-dismiss', (event) => event.preventDefault())
    expect(found.dismiss()).toBe(false)
    await found.updateComplete
    expect(found.open).toBe(true)
  })

  test('a timer that runs out hides it, which is what a duration is for', async () => {
    const found = await item('duration="40"')
    await closes(found)
    expect(state(found)).toBe('open=false paused=false')
  })

  test('a refused dismissal reports that it was refused', async () => {
    const found = await item('dismissible')
    found.addEventListener('helix-dismiss', (event) => event.preventDefault())
    expect(found.dismiss()).toBe(false)
  })

  test('no duration means it never asks to go on its own', async () => {
    const found = await item()
    let asked = false
    found.addEventListener('helix-dismiss', () => {
      asked = true
    })
    await new Promise((done) => setTimeout(done, 60))
    expect(asked).toBe(false)
  })

  test('a duration asks to go once it is up', async () => {
    const found = await item('duration="40"')
    const asked = await new Promise<boolean>((done) => {
      found.addEventListener('helix-dismiss', () => done(true))
      setTimeout(() => done(false), LATEST)
    })
    expect(`asked=${asked} ${state(found)}`).toBe('asked=true open=false paused=false')
  })

  test('the clock stops while it is being read, and goes on from there', async () => {
    /* The case that matters is a keyboard reader tabbing towards the action
       inside a toast: the timer must not race them. Resuming continues rather
       than restarting, so crossing it with a pointer does not grant a full
       second life every time. */
    const found = await item('duration="80"')
    found.pause()
    let asked = false
    found.addEventListener('helix-dismiss', () => {
      asked = true
    })
    await new Promise((done) => setTimeout(done, 160))
    expect(asked).toBe(false)

    found.resume()
    const resumed = await new Promise<boolean>((done) => {
      found.addEventListener('helix-dismiss', () => done(true))
      setTimeout(() => done(false), 400)
    })
    expect(resumed).toBe(true)
  })

  test('a removed item stops its own clock', async () => {
    const found = await item('duration="40"')
    let asked = false
    found.addEventListener('helix-dismiss', () => {
      asked = true
    })
    found.remove()
    await new Promise((done) => setTimeout(done, 200))
    expect(asked).toBe(false)
  })
})

describe('the stack and the top layer', () => {
  test('is a manual popover, so it can sit above a dialog opened after it', async () => {
    const region = await mount(
      `<helix-headless-toast><helix-headless-toast-item>Saved</helix-headless-toast-item></helix-headless-toast>`,
    )
    expect(region.shadowRoot?.querySelector('[part="region"]')?.getAttribute('popover')).toBe(
      'manual',
    )
  })

  /* Only where the browser has the popover API; happy-dom does not show one. */
  test('shows while a message shows, and goes once none is left', async () => {
    const region = (await mount(
      `<helix-headless-toast><helix-headless-toast-item>Saved</helix-headless-toast-item></helix-headless-toast>`,
    )) as HTMLElement & { updateComplete: Promise<boolean> }
    const stack = region.shadowRoot?.querySelector('[part="region"]') as HTMLElement
    if (typeof stack.showPopover !== 'function') {
      return
    }
    await region.updateComplete
    const shown = stack.matches(':popover-open')
    const item = region.querySelector('helix-headless-toast-item') as Item
    item.dismiss()
    await item.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect([shown, stack.matches(':popover-open')]).toEqual([true, false])
  })
})

describe('focus when a message goes', () => {
  /* The dismiss control had focus and went with its message, so focus fell to
     the body. It moves to the next message, as it does in React Aria. */
  test('moves to the next message', async () => {
    const region = (await mount(
      `<helix-headless-toast>
        <helix-headless-toast-item id="one" dismissible>One</helix-headless-toast-item>
        <helix-headless-toast-item id="two" dismissible>Two</helix-headless-toast-item>
      </helix-headless-toast>`,
    )) as HTMLElement
    const [one, two] = [...region.querySelectorAll('helix-headless-toast-item')] as Item[]
    await one?.updateComplete
    await two?.updateComplete
    const dismiss = one?.shadowRoot?.querySelector<HTMLElement>('[part="dismiss"]')
    dismiss?.focus()
    dismiss?.click()
    await one?.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(two?.shadowRoot?.activeElement?.getAttribute('part')).toBe('dismiss')
  })
})

describe('the hotkey', () => {
  const key = (init: KeyboardEventInit): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    document.dispatchEvent(event)
    return event
  }

  /* The way back is read through the shadow roots' `activeElement`, which
     happy-dom cannot answer for an element focused inside one, so it is
     checked in Chromium. */
  test('takes focus to the first control in the stack', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const host = await region(
      '<helix-headless-toast-item dismissible>Saved</helix-headless-toast-item>',
    )
    const item = host.querySelector('helix-headless-toast-item') as Item
    await item.updateComplete
    /* Watched, and not read back: happy-dom's `activeElement` on a shadow
       root throws for an element focused inside it. */
    const dismiss = item.shadowRoot?.querySelector('[part="dismiss"]') as HTMLElement
    let focused = 0
    dismiss.addEventListener('focus', () => {
      focused += 1
    })
    expect(key({ key: 'F8' }).defaultPrevented).toBe(true)
    expect(focused).toBe(1)
    opener.remove()
  })

  test('does nothing with nothing showing, or for another key', async () => {
    await region()
    expect(key({ key: 'F8' }).defaultPrevented).toBe(false)
    expect(key({ ctrlKey: true, key: 'F8' }).defaultPrevented).toBe(false)
  })

  /* Read as `Announcement` and `Command` read theirs: `mod` is Command on
     Apple devices and Control elsewhere, the letter's case aside, with
     exactly the modifiers written. */
  test('reads keys as every hotkey in the library does, `mod` included', async () => {
    const host = await mount(
      `<helix-headless-toast label="Notifications" hotkey="mod+Shift+T">
        <helix-headless-toast-item dismissible>Saved</helix-headless-toast-item>
      </helix-headless-toast>`,
    )
    await (host.querySelector('helix-headless-toast-item') as Item).updateComplete
    expect(key({ key: 't', shiftKey: true }).defaultPrevented).toBe(false)
    expect(key({ altKey: true, ctrlKey: true, key: 't', shiftKey: true }).defaultPrevented).toBe(
      false,
    )
    /* `mod` is Command on an Apple keyboard and Control elsewhere, read from the
       user agent: happy-dom's is neither, and the browser specs run on a Mac. */
    const mod = /mac|iphone|ipad|ipod/i.test(navigator.userAgent)
      ? { metaKey: true }
      : { ctrlKey: true }
    expect(key({ ...mod, key: 'T', shiftKey: true }).defaultPrevented).toBe(true)
  })
})

describe('add()', () => {
  test('shows a message of the region’s tier from script, and removes it once dismissed', async () => {
    const host = (await region()) as HTMLElement & {
      add(message: string, options?: { tone?: string }): Item
    }
    const item = host.add('Saved', { tone: 'success' })
    await item.updateComplete
    expect(item.localName).toBe('helix-headless-toast-item')
    expect(item.textContent).toBe('Saved')
    expect(item.getAttribute('tone')).toBe('success')
    expect(item.hasAttribute('dismissible')).toBe(true)
    item.dismiss()
    await item.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(item.isConnected).toBe(false)
  })

  test('takes a heading, which names the message, and puts the message under it', async () => {
    const host = (await region()) as HTMLElement & {
      add(message: string, options?: { heading?: string }): Item
    }
    const item = host.add('The file is larger than 10 MB.', { heading: 'Upload failed' })
    await item.updateComplete
    expect(item.querySelector('[slot="heading"]')?.textContent).toBe('Upload failed')
    expect(item.querySelector('[slot="description"]')?.textContent).toBe(
      'The file is larger than 10 MB.',
    )
  })

  test('takes an action, which goes in the message’s actions slot', async () => {
    const host = (await region()) as HTMLElement & {
      add(message: string, options?: { action?: Element }): Item
    }
    const undo = document.createElement('button')
    undo.textContent = 'Undo'
    const item = host.add('Deleted', { action: undo })
    expect(undo.parentElement).toBe(item)
    expect(undo.getAttribute('slot')).toBe('actions')
    expect(item.firstChild?.textContent).toBe('Deleted')
  })

  test('never removes a message the page rendered itself', async () => {
    const host = await region('<helix-headless-toast-item>Mine</helix-headless-toast-item>')
    const item = host.querySelector('helix-headless-toast-item') as Item
    item.dismiss()
    await item.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(item.isConnected).toBe(true)
  })
})

type Held = Item & { waiting: boolean }

type Options = {
  action?: Element
  dismissible?: boolean
  duration?: number
  heading?: string
  id?: string
  tone?: string
}

type Stack = HTMLElement & {
  add(message: string, options?: Options): Held
  undoable(
    message: string,
    options: { commit?: () => void; duration?: number; undo: () => void },
  ): Promise<string>
  updateComplete: Promise<boolean>
}

const stackOf = async (attributes = ''): Promise<Stack> =>
  (await mount(
    `<helix-headless-toast label="Notifications" ${attributes}></helix-headless-toast>`,
  )) as Stack

const items = (host: HTMLElement): Held[] =>
  [...host.querySelectorAll('helix-headless-toast-item')] as Held[]

const settled = async (host: HTMLElement): Promise<void> => {
  for (let round = 0; round < 3; round += 1) {
    await new Promise((done) => setTimeout(done, 0))
    for (const one of items(host)) {
      await one.updateComplete
    }
  }
  await (host as Stack).updateComplete
}

const later = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** The messages in the stack a reader can see, in the page's order. */
const shown = (host: HTMLElement): string[] =>
  items(host)
    .filter((one) => !one.hidden)
    .map((one) => one.textContent?.trim() ?? '')

const waiting = (host: HTMLElement): string[] =>
  items(host)
    .filter((one) => one.waiting)
    .map((one) => one.textContent?.trim() ?? '')

const count = (host: HTMLElement): string | undefined =>
  host.shadowRoot?.querySelector('[part="more"]')?.textContent ?? undefined

const button = (label: string): HTMLElement => {
  const made = document.createElement('button')
  made.textContent = label
  return made
}

/** Everything the live regions say from now on, in order. */
const listen = (host: HTMLElement): { heard: string[]; stop: () => void } => {
  const heard: string[] = []
  const live = [...(host.shadowRoot?.querySelectorAll('[part="live"]') ?? [])]
  const last = live.map(() => '')
  const watcher = new MutationObserver(() => {
    live.forEach((one, index) => {
      const words = one.textContent ?? ''
      if (words !== '' && words !== last[index]) {
        heard.push(words)
      }
      last[index] = words
    })
  })
  watcher.observe(host.shadowRoot as ShadowRoot, {
    characterData: true,
    childList: true,
    subtree: true,
  })
  return { heard, stop: () => watcher.disconnect() }
}

describe('max-visible', () => {
  test('is 3 unless a page sets it', async () => {
    const host = await stackOf()
    for (const word of ['One', 'Two', 'Three', 'Four']) {
      host.add(word)
    }
    await settled(host)
    expect(shown(host)).toEqual(['Two', 'Three', 'Four'])
    host.setAttribute('max-visible', '4')
    await settled(host)
    expect(shown(host)).toEqual(['One', 'Two', 'Three', 'Four'])
  })

  test('a message that would leave by itself leaves early, and a page can keep it', async () => {
    const host = await stackOf('max-visible="1"')
    const first = host.add('Saved', { duration: 5000 })
    await settled(host)
    host.add('Uploaded', { duration: 5000 })
    await settled(host)
    expect(first.open).toBe(false)
    expect(shown(host)).toEqual(['Uploaded'])
    expect(count(host)).toBeUndefined()
    host.addEventListener('helix-dismiss', (event) => event.preventDefault(), { once: true })
    host.add('Shared', { duration: 5000 })
    await settled(host)
    expect(shown(host)).toEqual(['Shared'])
    expect(waiting(host)).toEqual(['Uploaded'])
  })

  test('an error and a message with no duration wait, and come back newest first', async () => {
    const host = await stackOf('max-visible="1"')
    host.add('Offline', { duration: 5000, tone: 'danger' })
    host.add('Read the terms')
    const last = host.add('Saved', { duration: 5000 })
    await settled(host)
    expect(shown(host)).toEqual(['Saved'])
    expect(waiting(host)).toEqual(['Offline', 'Read the terms'])
    last.dismiss()
    await settled(host)
    expect(shown(host)).toEqual(['Read the terms'])
    items(host)
      .find((one) => one.textContent === 'Read the terms')
      ?.dismiss()
    await settled(host)
    expect(shown(host)).toEqual(['Offline'])
  })

  test('a message with an action is the last to make way, and the first back', async () => {
    const host = await stackOf('max-visible="2"')
    host.add('Archived', { action: button('Undo'), duration: 5000 })
    host.add('Offline', { tone: 'danger' })
    const last = host.add('Saved')
    await settled(host)
    expect(shown(host)).toEqual(['ArchivedUndo', 'Saved'])
    host.setAttribute('max-visible', '1')
    await settled(host)
    expect(shown(host)).toEqual(['Saved'])
    last.dismiss()
    await settled(host)
    expect(shown(host)).toEqual(['ArchivedUndo'])
  })

  test('stops the time of a message behind, and runs what was left once it is back', async () => {
    const host = await stackOf('max-visible="1"')
    const archived = host.add('Archived', { action: button('Undo'), duration: 200 })
    await settled(host)
    await later(60)
    const last = host.add('Saved')
    await settled(host)
    await later(300)
    expect(archived.open).toBe(true)
    last.dismiss()
    await settled(host)
    expect(archived.hidden).toBe(false)
    /* The bar's animation starts over with the message, as far in as its clock. */
    const bar = archived.shadowRoot?.querySelector('[part="timer"]') as HTMLElement
    const spent = -Number.parseInt(bar.style.animationDelay, 10)
    expect(spent).toBeGreaterThanOrEqual(50)
    expect(spent).toBeLessThan(200)
    await closes(archived)
    expect(state(archived)).toBe('open=false paused=false')
  })

  test('says how many are waiting, in words a page can set', async () => {
    const host = await stackOf()
    for (const word of ['One', 'Two', 'Three']) {
      host.add(word)
    }
    await settled(host)
    expect(count(host)).toBeUndefined()
    host.add('Four')
    host.add('Five')
    await settled(host)
    expect(count(host)).toBe('2 more')
    host.setAttribute('more-label', '{count} weitere')
    await settled(host)
    expect(count(host)).toBe('2 weitere')
    items(host)[0]?.dismiss()
    await settled(host)
    expect(count(host)).toBe('1 weitere')
  })

  test('keeps the message a pointer is on, and the new one waits where there is no other place', async () => {
    const host = await stackOf('max-visible="1"')
    const first = host.add('Saved', { duration: 5000 })
    await settled(host)
    host.dispatchEvent(new PointerEvent('pointerenter'))
    first.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }))
    host.add('Uploaded', { duration: 5000 })
    await settled(host)
    expect(shown(host)).toEqual(['Saved'])
    expect(waiting(host)).toEqual(['Uploaded'])
    host.dispatchEvent(new PointerEvent('pointerleave'))
    await settled(host)
    expect(shown(host)).toEqual(['Uploaded'])
  })

  test('shows one at zero or less, and 3 where the number is not one', async () => {
    for (const [value, most] of [
      ['0', 1],
      ['-2', 1],
      ['many', 3],
    ] as const) {
      const host = await stackOf(`max-visible="${value}"`)
      for (const word of ['One', 'Two', 'Three', 'Four']) {
        host.add(word)
      }
      await settled(host)
      expect(shown(host)).toHaveLength(most)
      expect(shown(host).at(-1)).toBe('Four')
    }
  })

  test('while every place is held, the newest waits, and one that must be read waits with it', async () => {
    const host = await stackOf('max-visible="1"')
    const first = host.add('Saved')
    await settled(host)
    host.dispatchEvent(new PointerEvent('pointerenter'))
    first.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }))
    const failed = host.add('Offline', { duration: 5000, tone: 'danger' })
    await settled(host)
    const passing = host.add('Uploaded', { duration: 5000 })
    await settled(host)
    const last = host.add('Shared', { duration: 5000 })
    await settled(host)
    expect(shown(host)).toEqual(['Saved'])
    expect([failed.waiting, last.waiting]).toEqual([true, true])
    /* It would have left by itself, and a newer one is waiting. */
    expect(passing.open).toBe(false)
    host.dispatchEvent(new PointerEvent('pointerleave'))
    await settled(host)
    expect(shown(host)).toEqual(['Shared'])
  })

  test('keeps the message with focus as the window loses its own', async () => {
    const host = await stackOf('max-visible="1"')
    const undo = button('Undo')
    host.add('Archived', { action: undo })
    await settled(host)
    undo.focus()
    /* What a window switch sends: the element keeps the focus of its document. */
    undo.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }))
    host.add('Uploaded')
    await settled(host)
    expect(document.activeElement).toBe(undo)
    expect(shown(host)).toEqual(['ArchivedUndo'])
  })

  test('moves focus to the message that comes back as the focused one is dismissed', async () => {
    const host = await stackOf('max-visible="1"')
    const undo = button('Undo')
    const first = host.add('Offline', { action: button('Retry'), tone: 'danger' })
    const second = host.add('Archived', { action: undo })
    await settled(host)
    expect(shown(host)).toEqual(['ArchivedUndo'])
    undo.focus()
    second.dismiss()
    await settled(host)
    await nextFrame()
    expect(shown(host)).toEqual(['OfflineRetry'])
    /* Its dismiss control, which is in its shadow root. */
    expect(document.activeElement).toBe(first)
  })

  test('moved with a pointer in it, lets its messages run', async () => {
    const host = await stackOf()
    const only = host.add('Saved', { duration: 5000 })
    await settled(host)
    host.dispatchEvent(new PointerEvent('pointerenter'))
    await settled(host)
    expect(only.hasAttribute('data-paused')).toBe(true)
    const parent = host.parentElement as HTMLElement
    host.remove()
    parent.append(host)
    await settled(host)
    expect(only.hasAttribute('data-paused')).toBe(false)
  })

  test('moved with a pointer in it, keeps its places, and fits the ones added on the way', async () => {
    const host = await stackOf('max-visible="1"')
    const first = host.add('Saved', { action: button('Undo'), duration: 5000 })
    await settled(host)
    host.dispatchEvent(new PointerEvent('pointerenter'))
    await settled(host)
    expect(first.hasAttribute('data-paused')).toBe(true)
    const parent = host.parentElement as HTMLElement
    host.remove()
    const second = host.add('Uploaded')
    parent.append(host)
    await settled(host)
    expect([first.waiting, second.waiting]).toEqual([true, false])
    second.dismiss()
    await settled(host)
    expect([first.waiting, first.hasAttribute('data-paused')]).toEqual([false, false])
  })

  test('keeps the message focus is in', async () => {
    const host = await stackOf('max-visible="1"')
    const undo = button('Undo')
    host.add('Archived', { action: undo })
    await settled(host)
    undo.focus()
    host.add('Uploaded')
    await settled(host)
    expect(shown(host)).toEqual(['ArchivedUndo'])
    expect(document.activeElement).toBe(undo)
  })
})

describe('a message said again', () => {
  test('updates the one there and starts its time over', async () => {
    const host = await stackOf()
    const first = host.add('Saved', { duration: 200 })
    await settled(host)
    await later(120)
    expect(host.add('Saved', { duration: 200 })).toBe(first)
    await settled(host)
    await later(120)
    expect(state(first)).toBe('open=true paused=false')
    expect(items(host)).toHaveLength(1)
    await closes(first)
    expect(first.open).toBe(false)
    expect(host.add('Saved')).not.toBe(first)
  })

  test('stands alone where its words, heading or tone differ, or it has an action', async () => {
    const host = await stackOf('max-visible="9"')
    host.add('Saved')
    host.add('Saved', { heading: 'Draft' })
    host.add('Saved', { tone: 'success' })
    host.add('Saved', { action: button('Undo') })
    host.add('Saved', { action: button('Undo') })
    await settled(host)
    expect(items(host)).toHaveLength(5)
  })

  test('an id puts the later message in the place of the earlier one, whole', async () => {
    const host = await stackOf()
    const first = host.add('Uploading', { action: button('Cancel'), id: 'upload' })
    host.add('Shared')
    await settled(host)
    const { heard, stop } = listen(host)
    await later(1100)
    const second = host.add('Uploaded', { duration: 5000, id: 'upload', tone: 'success' })
    await settled(host)
    await later(60)
    stop()
    expect(second).toBe(first)
    expect(shown(host)).toEqual(['Uploaded', 'Shared'])
    expect(second.querySelector('[slot="actions"]')).toBeNull()
    expect(second.getAttribute('tone')).toBe('success')
    expect(second.duration).toBe(5000)
    expect(second.id).toBe('')
    expect(heard.at(-1)).toBe('Success. Uploaded')
    host.add('Offline', { id: 'upload' })
    await settled(host)
    expect([second.hasAttribute('tone'), second.hasAttribute('duration')]).toEqual([false, false])
  })

  test('added again as it is dismissed, is a new message', async () => {
    const host = await stackOf()
    const first = host.add('Uploading', { id: 'upload' })
    host.addEventListener('helix-dismiss', () => host.add('Paused', { id: 'upload' }), {
      once: true,
    })
    await settled(host)
    first.dismiss()
    await settled(host)
    expect(first.open).toBe(false)
    expect(shown(host)).toEqual(['Paused'])
  })

  test('replaced with focus on its action, keeps focus in the message and the stack still', async () => {
    const host = await stackOf('max-visible="2"')
    const cancel = button('Cancel')
    const upload = host.add('Uploading', { action: cancel, duration: 5000, id: 'upload' })
    await settled(host)
    cancel.focus()
    const failed = host.add('Offline', { tone: 'danger' })
    const shared = host.add('Shared', { duration: 5000 })
    await settled(host)
    expect(shown(host)).toEqual(['UploadingCancel', 'Shared'])
    const open = button('Open')
    host.add('Uploaded', { action: open, duration: 5000, id: 'upload' })
    /* Nothing leaves or goes behind in the middle of the change. */
    expect([upload.open, upload.waiting]).toEqual([true, false])
    expect([shared.open, shared.waiting]).toEqual([true, false])
    expect([failed.open, failed.waiting]).toEqual([true, true])
    await settled(host)
    await nextFrame()
    /* The newest is the one replaced, so the error comes before the timed one. */
    expect(shown(host)).toEqual(['UploadedOpen', 'Offline'])
    expect(document.activeElement).toBe(open)
    expect(upload.hasAttribute('data-paused')).toBe(true)
  })

  test('replaced with nothing to focus, gives focus back, and its time runs', async () => {
    const outside = document.createElement('button')
    const host = await stackOf()
    document.body.append(outside)
    const cancel = button('Cancel')
    const upload = host.add('Uploading', { action: cancel, id: 'upload' })
    await settled(host)
    outside.focus()
    cancel.focus()
    host.add('Uploaded', { dismissible: false, duration: 5000, id: 'upload' })
    await settled(host)
    await nextFrame()
    await settled(host)
    expect(document.activeElement).toBe(outside)
    expect(upload.hasAttribute('data-paused')).toBe(false)
    outside.remove()
  })

  test('keeps its message where a dismissal was refused, and updates that one', async () => {
    const host = await stackOf()
    const first = host.add('Uploading', { id: 'upload' })
    await settled(host)
    host.addEventListener('helix-dismiss', (event) => event.preventDefault(), { once: true })
    expect(first.dismiss()).toBe(false)
    expect(host.add('Uploaded', { id: 'upload' })).toBe(first)
    await settled(host)
    expect(shown(host)).toEqual(['Uploaded'])
  })

  test('an add that throws changes nothing, and the messages waiting still come back', async () => {
    const host = await stackOf('max-visible="1"')
    const cancel = button('Cancel')
    host.add('Offline', { tone: 'danger' })
    const upload = host.add('Uploading', { action: cancel, id: 'upload' })
    await settled(host)
    cancel.focus()
    /* From a page with no types. */
    const wrong = 'Undo' as unknown as Element
    expect(() => host.add('Uploaded', { action: wrong, id: 'upload' })).toThrow()
    await settled(host)
    expect(shown(host)).toEqual(['UploadingCancel'])
    expect(document.activeElement).toBe(cancel)
    upload.dismiss()
    await settled(host)
    expect(shown(host)).toEqual(['Offline'])
  })

  test('leaves a message the page rendered alone', async () => {
    const host = await region('<helix-headless-toast-item>Saved</helix-headless-toast-item>')
    ;(host as Stack).add('Saved')
    await settled(host)
    expect(items(host)).toHaveLength(2)
  })
})

describe('a burst', () => {
  test('says an error at once, and the others at most once a second', async () => {
    const host = await stackOf()
    const { heard, stop } = listen(host)
    host.add('One')
    await later(60)
    host.add('Two')
    host.add('Three')
    await later(60)
    expect(heard).toEqual(['One'])
    host.add('Offline', { tone: 'danger' })
    await later(60)
    expect(heard).toEqual(['One', 'Error. Offline'])
    await later(1100)
    stop()
    expect(heard).toEqual(['One', 'Error. Offline', 'Two. Three'])
  })

  test('of twelve in a second loses neither the error first nor the undo in the middle', async () => {
    const host = await stackOf()
    const { heard, stop } = listen(host)
    let undone = 0
    let committed = 0
    for (let index = 0; index < 12; index += 1) {
      if (index === 0) {
        host.add('Could not reach the server', { tone: 'danger' })
      } else if (index === 6) {
        void host.undoable('Archived the report', {
          commit: () => (committed += 1),
          duration: 1000,
          undo: () => (undone += 1),
        })
      } else {
        host.add(`Page ${index} published`, { duration: 700 })
      }
      await later(50)
    }
    await settled(host)
    const find = (words: string): Held =>
      items(host).find((one) => one.textContent?.includes(words)) as Held
    const failed = find('Could not reach')
    const archived = find('Archived')
    /* Both are still there, with the newest one. */
    expect([failed.hidden, archived.hidden]).toEqual([false, false])
    expect(shown(host).at(-1)).toBe('Page 11 published')
    expect(shown(host)).toHaveLength(3)
    expect([undone, committed]).toEqual([0, 0])
    /* The undo goes by its own clock, and the error stays until dismissed. */
    await closes(archived)
    await later(20)
    expect(committed).toBe(1)
    expect(failed.open).toBe(true)
    stop()
    const all = heard.join(' | ')
    expect(all).toContain('Error. Could not reach the server')
    expect(all).toContain('Archived the report')
    /* And not a backlog of ten. */
    expect(heard.length).toBeLessThanOrEqual(5)
  })

  test('gives an undo pushed behind its full time on screen', async () => {
    const host = await stackOf('max-visible="1"')
    let committed = 0
    const start = Date.now()
    void host.undoable('Archived', {
      commit: () => (committed += 1),
      duration: 400,
      undo: () => {},
    })
    await later(100)
    for (let index = 0; index < 5; index += 1) {
      host.add(`Page ${index}`, { duration: 150 })
      await later(60)
    }
    const archived = items(host)[0] as Held
    expect([archived.waiting, committed]).toEqual([true, 0])
    await closes(archived)
    await later(20)
    expect(committed).toBe(1)
    /* 400 of its own, and at least 240 behind the others. */
    expect(Date.now() - start).toBeGreaterThanOrEqual(640)
  })
})

describe('a pointer or focus in the stack', () => {
  /* Each message held only its own clock, so a reader resting on one message
     watched the one beside it go, where React Aria and Radix hold them all. */
  const stack = async (): Promise<{ host: HTMLElement; items: Item[] }> => {
    const host = (await mount(`<helix-headless-toast>
      <helix-headless-toast-item duration="5000">One</helix-headless-toast-item>
      <helix-headless-toast-item duration="5000">Two</helix-headless-toast-item>
    </helix-headless-toast>`)) as HTMLElement & { updateComplete: Promise<boolean> }
    await (host as unknown as Item).updateComplete
    const items = [...host.querySelectorAll('helix-headless-toast-item')] as Item[]
    await Promise.all(items.map((one) => one.updateComplete))
    return { host, items }
  }
  const paused = (items: Item[]): boolean[] => items.map((one) => one.hasAttribute('data-paused'))

  test('holds every message while a pointer is over the stack', async () => {
    const { host, items } = await stack()
    host.dispatchEvent(new PointerEvent('pointerenter'))
    await Promise.all(items.map((one) => one.updateComplete))
    expect(paused(items)).toEqual([true, true])
    host.dispatchEvent(new PointerEvent('pointerleave'))
    await Promise.all(items.map((one) => one.updateComplete))
    expect(paused(items)).toEqual([false, false])
  })

  test('holds every message while focus is in one, until it leaves the stack', async () => {
    const { host, items } = await stack()
    const outside = document.createElement('button')
    document.body.append(outside)
    items[0]?.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    await Promise.all(items.map((one) => one.updateComplete))
    expect(paused(items)).toEqual([true, true])
    items[0]?.dispatchEvent(
      new FocusEvent('focusout', {
        bubbles: true,
        composed: true,
        relatedTarget: items[1] ?? null,
      }),
    )
    await Promise.all(items.map((one) => one.updateComplete))
    expect(paused(items)).toEqual([true, true])
    items[0]?.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: outside }),
    )
    await Promise.all(items.map((one) => one.updateComplete))
    expect(paused(items)).toEqual([false, false])
    expect(host.isConnected).toBe(true)
    outside.remove()
  })
})

describe('swipe-direction', () => {
  test('tells every message the edge it swipes toward, the edge its stack sits at unless set', async () => {
    const host = (await mount(`<helix-headless-toast>
      <helix-headless-toast-item>One</helix-headless-toast-item>
    </helix-headless-toast>`)) as HTMLElement & {
      swipeDirection?: string
      updateComplete: Promise<boolean>
    }
    await host.updateComplete
    const item = host.querySelector('helix-headless-toast-item') as Item & { swipeToward: string }
    expect(item.swipeToward).toBe('end')
    host.swipeDirection = 'bottom'
    await host.updateComplete
    expect(item.swipeToward).toBe('bottom')
    ;(host as { swipeDirection?: string | undefined }).swipeDirection = undefined
    host.setAttribute('placement', 'top-start')
    await host.updateComplete
    expect(item.swipeToward).toBe('start')
  })
})

describe('the hotkey into a component', () => {
  test('goes to a switch in a message that has no dismiss control', async () => {
    const host = (await mount(`<helix-headless-toast>
      <helix-headless-toast-item open duration="0"><helix-headless-switch id="sw">On</helix-headless-switch></helix-headless-toast-item>
    </helix-headless-toast>`)) as HTMLElement
    const item = host.querySelector('helix-headless-toast-item') as HTMLElement & {
      dismissible: boolean
      updateComplete: Promise<unknown>
    }
    item.dismissible = false
    await item.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 60))
    document.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'F8' }),
    )
    expect(document.activeElement?.id).toBe('sw')
  })
})
