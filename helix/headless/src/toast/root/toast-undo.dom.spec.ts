import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { listShortcuts, onApple } from '@fusion.dev/helix-core'
import { mount, nextFrame, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Region = HTMLElement & {
  undoable(
    message: string,
    options: { commit?: () => void; duration?: number; undo: () => void },
  ): Promise<'kept' | 'undone'>
  updateComplete: Promise<unknown>
}

type Item = HTMLElement & { dismiss(): boolean; open: boolean; updateComplete: Promise<boolean> }

const region = async (): Promise<Region> =>
  (await mount('<helix-headless-toast></helix-headless-toast>')) as Region

const newest = (host: Region): Item => host.lastElementChild as Item

const pressUndo = (target: EventTarget = document.body): void => {
  const apple = onApple()
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      ctrlKey: !apple,
      key: 'z',
      metaKey: apple,
    }),
  )
}

/** Runs what throws in a listener, which a browser reports on the window. */
const quietly = (run: () => void): void => {
  const report = (event: Event): void => event.preventDefault()
  window.addEventListener('error', report)
  try {
    run()
  } catch {
    // A DOM that throws it from `dispatchEvent`.
  } finally {
    window.removeEventListener('error', report)
  }
}

describe('an undoable message', () => {
  test('holds an Undo button that undoes, and settles as undone', async () => {
    const host = await region()
    let undone = 0
    const settled = host.undoable('Deleted 3 files', { undo: () => (undone += 1) })
    const item = newest(host)
    await item.updateComplete
    const button = item.querySelector('[slot="actions"]') as HTMLElement
    expect(button.localName).toBe('helix-headless-button')
    expect(button.textContent).toBe('Undo')
    expect(button.getAttribute('aria-keyshortcuts')).toBe(onApple() ? 'Meta+Z' : 'Control+Z')
    button.click()
    expect(await settled).toBe('undone')
    expect(undone).toBe(1)
    expect(item.open).toBe(false)
  })

  test('undoes the newest message on Command+Z, and leaves the key to a text field', async () => {
    const host = await region()
    const order: string[] = []
    void host.undoable('Archived one', { undo: () => order.push('one') })
    void host.undoable('Archived two', { undo: () => order.push('two') })
    const field = document.createElement('input')
    document.body.append(field)
    pressUndo(field)
    expect(order).toEqual([])
    pressUndo()
    pressUndo()
    expect(order).toEqual(['two', 'one'])
    field.remove()
  })

  test('commits and settles as kept when it closes any other way', async () => {
    const host = await region()
    let committed = 0
    const settled = host.undoable('Moved to trash', {
      commit: () => (committed += 1),
      undo: () => {},
    })
    newest(host).dismiss()
    expect(await settled).toBe('kept')
    expect(committed).toBe(1)
    pressUndo()
    expect(committed).toBe(1)
  })

  test('is said with the keys that undo it, and is on the page’s list of shortcuts while it shows', async () => {
    const host = await region()
    const settled = host.undoable('Deleted 3 files', { undo: () => {} })
    await nextFrame()
    await host.updateComplete
    const [polite] = [...(host.shadowRoot?.querySelectorAll('[part="live"]') ?? [])]
    expect(polite?.textContent).toBe(
      onApple()
        ? 'Deleted 3 files. Press Command Z to undo.'
        : 'Deleted 3 files. Press Ctrl+Z to undo.',
    )
    expect(listShortcuts().some((one) => one.keys === 'mod+z' && one.label === 'Undo')).toBe(true)
    newest(host).dismiss()
    await settled
    expect(listShortcuts().some((one) => one.keys === 'mod+z')).toBe(false)
  })

  test('commits what is still showing as the region leaves, and as the page is hidden', async () => {
    const host = await region()
    const committed: string[] = []
    const left = host.undoable('Archived one', {
      commit: () => committed.push('left'),
      undo: () => {},
    })
    host.remove()
    expect(await left).toBe('kept')
    const again = await region()
    const hidden = again.undoable('Archived two', {
      commit: () => committed.push('hidden'),
      undo: () => {},
    })
    window.dispatchEvent(new Event('pagehide'))
    expect(await hidden).toBe('kept')
    expect(committed).toEqual(['left', 'hidden'])
  })

  test('commits one waiting behind as the page is hidden, and as the region leaves', async () => {
    for (const leave of ['pagehide', 'remove']) {
      const host = await region()
      host.setAttribute('max-visible', '1')
      const committed: string[] = []
      const kept = host.undoable('Archived one', {
        commit: () => committed.push(leave),
        duration: 40,
        undo: () => {},
      })
      const item = newest(host) as Item & { waiting: boolean }
      ;(host as unknown as { add(message: string): void }).add('Uploaded')
      await host.updateComplete
      await item.updateComplete
      await new Promise((done) => setTimeout(done, 120))
      /* Its clock is stopped, so 120ms on a 40ms message commits nothing. */
      expect(item.waiting).toBe(true)
      expect(committed).toEqual([])
      if (leave === 'pagehide') {
        window.dispatchEvent(new Event('pagehide'))
      } else {
        host.remove()
      }
      expect(await kept).toBe('kept')
      expect(committed).toEqual([leave])
    }
  })

  test('settles once, where what it runs takes the region off the page', async () => {
    const order: string[] = []
    const host = await region()
    const undone = host.undoable('Archived one', {
      commit: () => order.push('commit'),
      undo: () => {
        order.push('undo')
        host.remove()
      },
    })
    pressUndo()
    expect(await undone).toBe('undone')
    expect(order).toEqual(['undo'])
    const again = await region()
    const kept = again.undoable('Archived two', {
      commit: () => {
        order.push('commit')
        again.remove()
      },
      undo: () => {},
    })
    newest(again).dismiss()
    expect(await kept).toBe('kept')
    expect(order).toEqual(['undo', 'commit'])
  })

  test('an undo that throws can be pressed again, and has not committed', async () => {
    const host = await region()
    const order: string[] = []
    let broken = true
    const settled = host.undoable('Archived one', {
      commit: () => order.push('commit'),
      undo: () => {
        if (broken) {
          order.push('failed')
          throw new Error('offline')
        }
        order.push('undo')
      },
    })
    quietly(pressUndo)
    expect(order).toEqual(['failed'])
    expect(newest(host).open).toBe(true)
    broken = false
    pressUndo()
    expect(await settled).toBe('undone')
    expect(order).toEqual(['failed', 'undo'])
  })

  test('an undo that takes the region away and then throws settles, and never commits', async () => {
    const host = await region()
    const order: string[] = []
    const settled = host.undoable('Archived one', {
      commit: () => order.push('commit'),
      undo: () => {
        host.remove()
        throw new Error('offline')
      },
    })
    quietly(pressUndo)
    const late = new Promise((done) => setTimeout(() => done('never'), 50))
    expect(await Promise.race([settled, late])).toBe('undone')
    expect(order).toEqual([])
  })

  test('commits every message as the page goes, though one commit throws', async () => {
    const host = await region()
    const committed: string[] = []
    const reported: unknown[] = []
    const real = globalThis.reportError
    globalThis.reportError = (error: unknown) => reported.push(error)
    try {
      void host.undoable('Archived one', {
        commit: () => {
          throw new Error('offline')
        },
        undo: () => {},
      })
      void host.undoable('Archived two', {
        commit: () => committed.push('two'),
        undo: () => {},
      })
      window.dispatchEvent(new Event('pagehide'))
    } finally {
      globalThis.reportError = real
    }
    expect(committed).toEqual(['two'])
    expect(reported).toHaveLength(1)
  })

  test('undoes the newest one showing, not one waiting behind', async () => {
    const host = await region()
    host.setAttribute('max-visible', '1')
    const order: string[] = []
    void host.undoable('Archived one', { undo: () => order.push('one') })
    ;(host as unknown as { add(message: string): void }).add('Uploaded')
    await host.updateComplete
    await new Promise((done) => setTimeout(done, 0))
    pressUndo()
    expect(order).toEqual([])
    newest(host).dismiss()
    await new Promise((done) => setTimeout(done, 0))
    await host.updateComplete
    pressUndo()
    expect(order).toEqual(['one'])
  })

  test('leaves the keys to the app with an empty undo-keys, or where the app handled them', async () => {
    const host = await region()
    let undone = 0
    void host.undoable('Archived one', { undo: () => (undone += 1) })
    document.addEventListener('keydown', (event) => event.preventDefault(), {
      capture: true,
      once: true,
    })
    pressUndo()
    expect(undone).toBe(0)
    host.setAttribute('undo-keys', '')
    await host.updateComplete
    void host.undoable('Archived two', { undo: () => (undone += 1) })
    const item = newest(host)
    await item.updateComplete
    expect(item.querySelector('[slot="actions"]')?.hasAttribute('aria-keyshortcuts')).toBe(false)
    pressUndo()
    expect(undone).toBe(0)
  })
})
