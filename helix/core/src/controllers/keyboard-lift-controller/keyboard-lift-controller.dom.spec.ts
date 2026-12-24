import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import type { ReactiveController, ReactiveControllerHost } from 'lit'
import {
  followKeyboard,
  KeyboardLiftController,
  type KeyboardRoom,
} from './keyboard-lift-controller.js'

beforeAll(() => {
  registerDom()
})

const restores: Array<() => void> = []
afterEach(() => {
  for (const restore of restores.splice(0)) {
    restore()
  }
})

type View = EventTarget & { height: number; offsetTop: number; scale: number }

/** A visual viewport `height` tall from the top of the window, as a keyboard leaves it. */
const viewport = (height: number): View => {
  const view = Object.assign(new EventTarget(), { height, offsetTop: 0, pageTop: 0, scale: 1 })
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

/** Moves the visual viewport and says so. */
const move = (view: View, to: Partial<Pick<View, 'height' | 'offsetTop' | 'scale'>>): void => {
  Object.assign(view, to, { pageTop: to.offsetTop ?? view.offsetTop })
  view.dispatchEvent(new Event('resize'))
}

/** Sets the window's own height, as a phone that turns does. */
const windowHeight = (height: number): void => {
  const was = Object.getOwnPropertyDescriptor(window, 'innerHeight')
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
  restores.push(() => {
    if (was) {
      Object.defineProperty(window, 'innerHeight', was)
    } else {
      delete (window as { innerHeight?: unknown }).innerHeight
    }
  })
}

describe('followKeyboard', () => {
  const follow = (view: View): { last: () => KeyboardRoom | undefined; stop: () => void } => {
    const heard: KeyboardRoom[] = []
    const stop = followKeyboard((room) => heard.push(room))
    restores.push(stop)
    expect(view).toBeDefined()
    return { last: () => heard.at(-1), stop }
  }

  test('says at once what the keyboard covers, and again as it moves', () => {
    windowHeight(800)
    const view = viewport(500)
    const { last } = follow(view)
    expect(last()).toEqual({ bottom: 500, hidden: 300, inset: 300, shift: 0, top: 0 })
    move(view, { height: 800 })
    expect(last()).toEqual({ bottom: 800, hidden: 0, inset: 0, shift: 0, top: 0 })
  })

  test('a page scrolled up behind the keyboard shows its lower part', () => {
    windowHeight(800)
    const view = viewport(500)
    const { last } = follow(view)
    move(view, { offsetTop: 120 })
    expect(last()).toEqual({ bottom: 620, hidden: 300, inset: 180, shift: 0, top: 120 })
  })

  test('a pinch is not a keyboard, wherever the reader pans to', () => {
    windowHeight(800)
    const view = viewport(800)
    const { last } = follow(view)
    move(view, { height: 400, offsetTop: 90, scale: 2 })
    expect(last()?.inset).toBe(0)
  })

  test('a keyboard under a pinch covers what it covered before it', () => {
    windowHeight(800)
    const view = viewport(500)
    const { last } = follow(view)
    move(view, { height: 250, offsetTop: 90, scale: 2 })
    expect(last()).toEqual({ bottom: 500, hidden: 300, inset: 300, shift: 0, top: 0 })
  })

  test('hears nothing once stopped', () => {
    windowHeight(800)
    const view = viewport(800)
    const { last, stop } = follow(view)
    stop()
    move(view, { height: 500 })
    expect(last()?.inset).toBe(0)
  })
})

describe('KeyboardLiftController', () => {
  /** A real element as the host, whose updates the test runs by hand. */
  const setup = () => {
    const host = document.createElement('div') as unknown as HTMLElement & ReactiveControllerHost
    const surface = document.createElement('div')
    const field = document.createElement('input')
    surface.append(field)
    host.append(surface)
    document.body.append(host)
    const controllers: ReactiveController[] = []
    ;(host as unknown as { addController: (one: ReactiveController) => void }).addController = (
      one,
    ) => {
      controllers.push(one)
    }
    const covered: boolean[] = []
    const scrolled: unknown[] = []
    field.scrollIntoView = (options) => {
      scrolled.push(options)
    }
    let open = false
    new KeyboardLiftController(host, {
      moved: (on) => covered.push(on),
      open: () => open,
      surface: () => surface,
    })
    const setOpen = (on: boolean): void => {
      open = on
      for (const one of controllers) {
        one.hostUpdated?.()
      }
    }
    restores.push(() => {
      for (const one of controllers) {
        one.hostDisconnected?.()
      }
      host.remove()
    })
    const written = (): string[] => [
      surface.style.getPropertyValue('--sheet-keyboard-inset'),
      surface.style.getPropertyValue('--sheet-available-block-size'),
    ]
    return { covered, field, scrolled, setOpen, written }
  }

  test('writes nothing with no keyboard, so a desktop is laid out by the stylesheet alone', () => {
    windowHeight(800)
    viewport(800)
    const { covered, setOpen, written } = setup()
    setOpen(true)
    expect(written()).toEqual(['', ''])
    expect(covered).toEqual([])
  })

  test('lifts the surface as the keyboard comes, and puts it back as it goes', () => {
    windowHeight(800)
    const view = viewport(800)
    const { covered, setOpen, written } = setup()
    setOpen(true)
    move(view, { height: 500 })
    expect(written()).toEqual(['300px', '500px'])
    move(view, { height: 800 })
    expect(written()).toEqual(['', ''])
    expect(covered).toEqual([true, false])
  })

  /* As iOS 27 reports a turned phone whose field was tapped. */
  test('keeps the surface in what is left where the window is panned up to a field', () => {
    windowHeight(402)
    const view = viewport(402)
    const { setOpen, written } = setup()
    setOpen(true)
    move(view, { height: 78, offsetTop: 324 })
    expect(written()).toEqual(['0px', '78px'])
  })

  test('takes a scrollbar for no keyboard', () => {
    windowHeight(800)
    viewport(785)
    const { setOpen, written } = setup()
    setOpen(true)
    expect(written()).toEqual(['', ''])
  })

  test('follows a phone that turns with its keyboard up', () => {
    windowHeight(800)
    const view = viewport(500)
    const { setOpen, written } = setup()
    setOpen(true)
    windowHeight(390)
    move(view, { height: 180 })
    expect(written()).toEqual(['210px', '180px'])
  })

  test('scrolls the field in use into view as the room gets smaller, and not as it grows', () => {
    windowHeight(800)
    const view = viewport(800)
    const { field, scrolled, setOpen } = setup()
    setOpen(true)
    field.focus()
    move(view, { height: 500 })
    expect(scrolled).toEqual([{ block: 'nearest' }])
    /* The same room again, as a scroll of the page behind sends. */
    view.dispatchEvent(new Event('scroll'))
    move(view, { height: 800 })
    expect(scrolled).toHaveLength(1)
  })

  test('scrolls to the whole control and then to the input inside it', () => {
    windowHeight(800)
    const view = viewport(800)
    const { field, setOpen } = setup()
    const control = document.createElement('div')
    const input = document.createElement('input')
    control.attachShadow({ mode: 'open' }).append(input)
    field.replaceWith(control)
    const order: string[] = []
    control.scrollIntoView = () => {
      order.push('control')
    }
    input.scrollIntoView = () => {
      order.push('input')
    }
    setOpen(true)
    input.focus()
    move(view, { height: 500 })
    expect(order).toEqual(['control', 'input'])
  })

  test('scrolls nothing where the field in use is not in it', () => {
    windowHeight(800)
    const view = viewport(800)
    const { scrolled, setOpen } = setup()
    setOpen(true)
    move(view, { height: 500 })
    expect(scrolled).toEqual([])
  })

  test('closes from where it is, hears nothing after, and is measured again as it opens', () => {
    windowHeight(800)
    const view = viewport(500)
    const { setOpen, written } = setup()
    setOpen(true)
    setOpen(false)
    move(view, { height: 800 })
    expect(written()).toEqual(['300px', '500px'])
    setOpen(true)
    expect(written()).toEqual(['', ''])
  })
})
