import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import type { ReactiveController, ReactiveControllerHost } from 'lit'
import { SHEET_QUERY, SheetController, type SheetPresentation } from './sheet-controller.js'

beforeAll(() => {
  registerDom()
})

const restores: Array<() => void> = []
afterEach(() => {
  for (const restore of restores.splice(0)) {
    restore()
  }
})

/** Answers `SHEET_QUERY` with `matches` until the test ends. */
const windowMatches = (matches: () => boolean): void => {
  const was = globalThis.matchMedia
  const asked: string[] = []
  globalThis.matchMedia = ((query: string) => {
    asked.push(query)
    return { matches: query === SHEET_QUERY && matches() } as MediaQueryList
  }) as typeof matchMedia
  restores.push(() => {
    globalThis.matchMedia = was
  })
}

interface Setup {
  closed: number[]
  controller: SheetController
  marks: boolean[]
  scrim: HTMLElement
  scrimCalls: string[]
  setOpen: (open: boolean) => void
  surface: HTMLElement
}

/**
 * A host that is a real element, holding a surface 600 pixels tall and a
 * scrim whose popover calls are recorded. The host runs its controllers by
 * hand, in the order Lit does: `hostUpdate` before the render, `hostUpdated`
 * after it.
 */
const setup = (presentation: SheetPresentation, refuse = false): Setup => {
  const host = document.createElement('div') as unknown as HTMLElement & ReactiveControllerHost
  const surface = document.createElement('div')
  const scrim = document.createElement('div')
  scrim.setAttribute('popover', 'manual')
  const scrimCalls: string[] = []
  scrim.showPopover = () => {
    scrimCalls.push('show')
  }
  scrim.hidePopover = () => {
    scrimCalls.push('hide')
  }
  host.append(scrim, surface)
  document.body.append(host)
  surface.getBoundingClientRect = () =>
    ({ bottom: 800, height: 600, left: 0, right: 390, top: 200, width: 390 }) as DOMRect
  const controllers: ReactiveController[] = []
  ;(host as unknown as { addController: (one: ReactiveController) => void }).addController = (
    one,
  ) => {
    controllers.push(one)
  }
  let open = false
  const closed: number[] = []
  const marks: boolean[] = []
  const controller = new SheetController(host, {
    dismiss: () => {
      closed.push(1)
      if (refuse) {
        return false
      }
      setOpen(false)
      return true
    },
    mark: (on) => marks.push(on),
    open: () => open,
    presentation: () => presentation,
    scrim: () => scrim,
    surface: () => surface,
    timing: () => ({ duration: '', easing: 'linear' }),
  })
  const setOpen = (value: boolean): void => {
    open = value
    for (const one of controllers) {
      one.hostUpdate?.()
    }
    for (const one of controllers) {
      one.hostUpdated?.()
    }
  }
  for (const one of controllers) {
    one.hostConnected?.()
  }
  restores.push(() => {
    for (const one of controllers) {
      one.hostDisconnected?.()
    }
    host.remove()
  })
  setOpen(false)
  return { closed, controller, marks, scrim, scrimCalls, setOpen, surface }
}

const touch = (type: string, y: number, at: number): PointerEvent => {
  const event = new PointerEvent(type, {
    bubbles: true,
    button: 0,
    clientX: 100,
    clientY: y,
    composed: true,
    pointerId: 3,
    pointerType: 'touch',
  })
  Object.defineProperty(event, 'timeStamp', { value: at })
  return event
}

describe('deciding', () => {
  test('`sheet` opens as a sheet, and says so as it opens', () => {
    const { controller, marks, setOpen } = setup('sheet')
    expect(controller.active).toBe(false)
    setOpen(true)
    expect(controller.active).toBe(true)
    expect(marks).toEqual([true])
  })

  test('`popover` never does, whatever the window', () => {
    windowMatches(() => true)
    const { controller, setOpen } = setup('popover')
    setOpen(true)
    expect(controller.active).toBe(false)
  })

  test('`auto` opens as a sheet where the window is narrow with a coarse pointer', () => {
    let narrow = true
    windowMatches(() => narrow)
    const { controller, marks, setOpen } = setup('auto')
    setOpen(true)
    expect(controller.active).toBe(true)
    setOpen(false)
    narrow = false
    setOpen(true)
    expect(controller.active).toBe(false)
    expect(marks).toEqual([true, false])
  })

  test('holds what it decided while open, and through the close after it', () => {
    let narrow = true
    windowMatches(() => narrow)
    const { controller, setOpen } = setup('auto')
    setOpen(true)
    narrow = false
    setOpen(true)
    expect(controller.active).toBe(true)
    setOpen(false)
    expect(controller.active).toBe(true)
  })
})

describe('the scrim and the page', () => {
  test('shows the scrim and holds the page while the sheet is open, and lets go after', () => {
    const { scrimCalls, setOpen } = setup('sheet')
    setOpen(true)
    expect(scrimCalls).toEqual(['show'])
    expect(document.documentElement.style.overflow).toBe('hidden')
    setOpen(false)
    expect(scrimCalls).toEqual(['show', 'hide'])
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('shows no scrim and holds nothing for a popover', () => {
    const { scrimCalls, setOpen } = setup('popover')
    setOpen(true)
    expect(scrimCalls).toEqual([])
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('a press on the scrim closes the sheet, and keeps focus where it was', () => {
    const { closed, scrim, setOpen } = setup('sheet')
    setOpen(true)
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    scrim.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    scrim.click()
    expect(closed).toEqual([1])
  })

  test('a closed sheet does not listen on its scrim', () => {
    const { closed, scrim, setOpen } = setup('sheet')
    setOpen(true)
    setOpen(false)
    scrim.click()
    expect(closed).toEqual([])
  })
})

describe('dragging it down', () => {
  test('marks the surface for a drag down only while it is an open sheet', () => {
    const { setOpen, surface } = setup('sheet')
    expect(surface.hasAttribute('data-drags')).toBe(false)
    setOpen(true)
    expect(surface.getAttribute('data-drags')).toBe('y')
    setOpen(false)
    expect(surface.hasAttribute('data-drags')).toBe(false)
  })

  test('a drag down past halfway closes it through the host', () => {
    const { closed, setOpen, surface } = setup('sheet')
    setOpen(true)
    surface.dispatchEvent(touch('pointerdown', 220, 0))
    window.dispatchEvent(touch('pointermove', 400, 1000))
    window.dispatchEvent(touch('pointermove', 600, 2000))
    window.dispatchEvent(touch('pointerup', 600, 2000))
    expect(closed).toEqual([1])
  })

  test('a short drag puts it back', () => {
    const { closed, setOpen, surface } = setup('sheet')
    setOpen(true)
    surface.dispatchEvent(touch('pointerdown', 220, 0))
    window.dispatchEvent(touch('pointermove', 260, 1000))
    window.dispatchEvent(touch('pointerup', 260, 2000))
    expect(closed).toEqual([])
    expect(surface.style.translate).toBe('')
  })

  test('a popover does not drag', () => {
    const { closed, setOpen, surface } = setup('popover')
    setOpen(true)
    surface.dispatchEvent(touch('pointerdown', 220, 0))
    window.dispatchEvent(touch('pointermove', 600, 1000))
    window.dispatchEvent(touch('pointerup', 600, 2000))
    expect(closed).toEqual([])
  })
})
