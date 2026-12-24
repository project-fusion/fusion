import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { nothing, type ReactiveController, type ReactiveControllerHost } from 'lit'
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
  scrim: HTMLElement
  scrimCalls: string[]
  setOpen: (open: boolean) => void
  surface: HTMLElement
}

/**
 * A host that is a real element, with a shadow root holding the backdrop it
 * draws, whose popover calls are recorded, and a surface 600 pixels tall. The
 * host runs its controllers by hand, in the order Lit does: `hostUpdate`
 * before the render, `hostUpdated` after it.
 */
const setup = (presentation: SheetPresentation, refuse = false, anchor?: () => Element): Setup => {
  const host = document.createElement('div') as unknown as HTMLElement & ReactiveControllerHost
  const root = host.attachShadow({ mode: 'open' })
  const surface = document.createElement('div')
  const scrim = document.createElement('div')
  scrim.id = 'backdrop'
  scrim.setAttribute('popover', 'manual')
  const scrimCalls: string[] = []
  scrim.showPopover = () => {
    scrimCalls.push('show')
  }
  scrim.hidePopover = () => {
    scrimCalls.push('hide')
  }
  root.append(scrim, surface)
  document.body.append(host)
  surface.getBoundingClientRect = () =>
    ({ bottom: 800, height: 600, left: 0, right: 390, top: 200, width: 390 }) as DOMRect
  const controllers: ReactiveController[] = []
  const shape = host as unknown as {
    addController: (one: ReactiveController) => void
    requestUpdate: () => void
  }
  shape.addController = (one) => {
    controllers.push(one)
  }
  shape.requestUpdate = () => undefined
  let open = false
  const closed: number[] = []
  const controller = new SheetController(host, {
    ...(anchor ? { anchor } : {}),
    close: () => {
      closed.push(1)
      if (refuse) {
        return false
      }
      setOpen(false)
      return true
    },
    moved: (backdrop, progress) => backdrop.style.setProperty('--spec-drag-progress', progress),
    open: () => open,
    presentation: () => presentation,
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
  return { closed, controller, scrim, scrimCalls, setOpen, surface }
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
  test('`sheet` opens as a sheet, decided as it opens', () => {
    const { controller, setOpen } = setup('sheet')
    expect(controller.active).toBe(false)
    setOpen(true)
    expect(controller.active).toBe(true)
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
    const { controller, setOpen } = setup('auto')
    setOpen(true)
    expect(controller.active).toBe(true)
    setOpen(false)
    narrow = false
    setOpen(true)
    expect(controller.active).toBe(false)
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

describe('the backdrop and the page', () => {
  test('shows the backdrop and holds the page while the sheet is open, and lets go after', () => {
    const { scrimCalls, setOpen } = setup('sheet')
    setOpen(true)
    expect(scrimCalls).toEqual(['show'])
    expect(document.documentElement.style.overflow).toBe('hidden')
    setOpen(false)
    expect(scrimCalls).toEqual(['show', 'hide'])
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('shows no backdrop and holds nothing for a popover', () => {
    const { scrimCalls, setOpen } = setup('popover')
    setOpen(true)
    expect(scrimCalls).toEqual([])
    expect(document.documentElement.style.overflow).toBe('')
  })

  test('a press on the backdrop closes the sheet, and keeps focus where it was', () => {
    const { closed, scrim, setOpen } = setup('sheet')
    setOpen(true)
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    scrim.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    scrim.click()
    expect(closed).toEqual([1])
  })

  test('a closed sheet does not listen on its backdrop', () => {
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

describe('drawing', () => {
  test('draws a backdrop and a grip while the host can open as a sheet, and nothing for a popover', () => {
    const { controller, setOpen } = setup('auto')
    expect(controller.drawSheet('backdrop')).not.toBe(nothing)
    expect(controller.drawSheet('grip')).not.toBe(nothing)
    setOpen(true)
    expect(setup('popover').controller.drawSheet('backdrop')).toBe(nothing)
  })
})

describe('the on-screen keyboard', () => {
  /** A visual viewport `height` tall from the top of the window, as a keyboard leaves it. */
  const keyboard = (
    height: number,
  ): EventTarget & { height: number; offsetTop: number; pageTop: number } => {
    const view = Object.assign(new EventTarget(), { height, offsetTop: 0, pageTop: 0 })
    const was = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: view })
    restores.push(() => {
      if (was) {
        Object.defineProperty(window, 'visualViewport', was)
      } else {
        delete (window as { visualViewport?: unknown }).visualViewport
      }
    })
    return view
  }

  test('lifts the sheet above the keyboard, with the room the window leaves it', () => {
    keyboard(window.innerHeight - 300)
    const { scrim, setOpen, surface } = setup('sheet')
    setOpen(true)
    expect(surface.style.getPropertyValue('--sheet-keyboard-inset')).toBe('300px')
    expect(surface.style.getPropertyValue('--sheet-available-block-size')).toBe(
      `${window.innerHeight - 300}px`,
    )
    expect(scrim.style.getPropertyValue('--sheet-anchor-block-end')).toBe('')
  })

  test('keeps a sheet with a field under the field, and starts the backdrop there', () => {
    keyboard(window.innerHeight - 300)
    const field = document.createElement('input')
    field.getBoundingClientRect = () => ({ bottom: 120 }) as DOMRect
    const { scrim, setOpen, surface } = setup('sheet', false, () => field)
    setOpen(true)
    expect(surface.style.getPropertyValue('--sheet-available-block-size')).toBe(
      `${window.innerHeight - 300 - 120}px`,
    )
    expect(scrim.style.getPropertyValue('--sheet-anchor-block-end')).toBe('120px')
  })

  test('follows the keyboard as it moves, and takes everything off as the sheet closes', () => {
    const view = keyboard(window.innerHeight)
    const { setOpen, surface } = setup('sheet')
    setOpen(true)
    expect(surface.style.getPropertyValue('--sheet-keyboard-inset')).toBe('0px')
    view.height = window.innerHeight - 250
    view.dispatchEvent(new Event('resize'))
    expect(surface.style.getPropertyValue('--sheet-keyboard-inset')).toBe('250px')
    setOpen(false)
    expect(surface.style.getPropertyValue('--sheet-keyboard-inset')).toBe('')
    expect(surface.style.getPropertyValue('--sheet-available-block-size')).toBe('')
  })

  /* The field's bottom is at 120 in the window either way: iOS counts it from
     the top of what it panned to, and counts the pan in the page's scroll. */
  for (const { bottom, name, pageTop } of [
    { bottom: 120, name: 'measured from the window', pageTop: 24 },
    { bottom: 96, name: 'measured from the pan, as on iOS', pageTop: 0 },
  ]) {
    test(`stays under a field the window is panned up to, ${name}`, () => {
      const view = keyboard(window.innerHeight)
      const field = document.createElement('input')
      field.getBoundingClientRect = () => ({ bottom }) as DOMRect
      const { scrim, setOpen, surface } = setup('sheet', false, () => field)
      setOpen(true)
      Object.assign(view, { height: 384, offsetTop: 24, pageTop })
      view.dispatchEvent(new Event('scroll'))
      expect(surface.style.getPropertyValue('--sheet-available-block-size')).toBe('288px')
      expect(scrim.style.getPropertyValue('--sheet-anchor-block-end')).toBe('120px')
    })
  }

  test('a pinch lifts nothing, since it is not a keyboard', () => {
    const view = keyboard(window.innerHeight)
    const { setOpen, surface } = setup('sheet')
    setOpen(true)
    Object.assign(view, {
      height: window.innerHeight / 2,
      offsetTop: 40,
      pageTop: 40,
      scale: 2,
    })
    view.dispatchEvent(new Event('resize'))
    expect(surface.style.getPropertyValue('--sheet-keyboard-inset')).toBe('0px')
  })

  test('writes nothing for a popover', () => {
    keyboard(window.innerHeight - 300)
    const { setOpen, surface } = setup('popover')
    setOpen(true)
    expect(surface.style.getPropertyValue('--sheet-keyboard-inset')).toBe('')
  })
})
