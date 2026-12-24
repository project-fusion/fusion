import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import {
  hasLayout,
  hasState,
  mount,
  nextFrame,
  part,
  registerDom,
} from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

afterEach(() => {
  document.documentElement.removeAttribute('data-color-mode')
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * Presses the button and waits for the switch to land. In a browser the mode
 * changes a frame later, once the view transition has its first picture, so a
 * fixed wait read the old mode.
 */
const press = async (toggle: HTMLElement, button: HTMLElement): Promise<void> => {
  const changed = new Promise((resolve) =>
    toggle.addEventListener('change', resolve, { once: true }),
  )
  button.click()
  await changed
  await (toggle as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
}

type Toggle = HTMLElement & { updateComplete: Promise<unknown> }

describe('theme toggle', () => {
  test('a press switches the page to dark, says so, and switches it back', async () => {
    document.documentElement.setAttribute('data-color-mode', 'light')
    const toggle = (await mount(
      '<helix-headless-theme-toggle></helix-headless-theme-toggle>',
    )) as Toggle
    let changes = 0
    toggle.addEventListener('change', () => {
      changes += 1
    })
    const button = part(toggle, 'button') as HTMLButtonElement
    expect(button.getAttribute('aria-pressed')).toBe('false')
    await press(toggle, button)
    expect(document.documentElement.getAttribute('data-color-mode')).toBe('dark')
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(hasState(toggle, 'dark')).toBe(true)
    expect(changes).toBe(1)
    await press(toggle, button)
    expect(document.documentElement.getAttribute('data-color-mode')).toBe('light')
    expect(hasState(toggle, 'dark')).toBe(false)
  })

  test('follows a mode the page sets itself', async () => {
    const toggle = (await mount(
      '<helix-headless-theme-toggle></helix-headless-theme-toggle>',
    )) as Toggle
    document.documentElement.setAttribute('data-color-mode', 'dark')
    await settle()
    await toggle.updateComplete
    expect((part(toggle, 'button') as HTMLElement).getAttribute('aria-pressed')).toBe('true')
  })

  test('keeps one name whichever way it stands', async () => {
    const toggle = (await mount(
      '<helix-headless-theme-toggle></helix-headless-theme-toggle>',
    )) as Toggle
    const button = part(toggle, 'button') as HTMLButtonElement
    expect(button.getAttribute('aria-label')).toBe('Dark mode')
    await press(toggle, button)
    expect(button.getAttribute('aria-label')).toBe('Dark mode')
  })
})

type Transitioning = Document & { startViewTransition?: unknown }

/** Waits up to a second of frames for a view transition's pictures to be animated, and says whether they were. */
const transitionStarted = async (): Promise<boolean> => {
  for (let frame = 0; frame < 60; frame += 1) {
    const running = document.documentElement
      .getAnimations({ subtree: true })
      .some((animation) =>
        ((animation.effect as KeyframeEffect | null)?.pseudoElement ?? '').startsWith(
          '::view-transition',
        ),
      )
    if (running) {
      return true
    }
    await nextFrame()
  }
  return false
}

/** A click as the browser delivers one during a view transition: on the document element, at a point. */
const clickThrough = (x: number, y: number): void => {
  document.documentElement.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }),
  )
}

/* **A press while the mode is changing**, which needs a running view
   transition: happy-dom has none, and a reader who asked for reduced motion
   never starts one. While one runs, Chromium and WebKit send every click to
   the document element, so the spec sends its click there too. */
if (
  hasLayout() &&
  typeof (document as Transitioning).startViewTransition === 'function' &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches
) {
  describe('theme toggle during its transition', () => {
    const start = async (): Promise<{ toggle: Toggle; box: DOMRect; changes: () => number }> => {
      document.documentElement.setAttribute('data-color-mode', 'light')
      const toggle = (await mount(
        '<helix-headless-theme-toggle></helix-headless-theme-toggle>',
      )) as Toggle
      const button = part(toggle, 'button') as HTMLButtonElement
      let changes = 0
      toggle.addEventListener('change', () => {
        changes += 1
      })
      button.click()
      expect(await transitionStarted()).toBe(true)
      return { box: button.getBoundingClientRect(), changes: () => changes, toggle }
    }

    /** Waits for the color mode's transition to end. */
    const ended = async (): Promise<void> => {
      for (let frame = 0; frame < 120; frame += 1) {
        if (!document.documentElement.hasAttribute('data-helix-color-transition')) {
          return
        }
        await nextFrame()
      }
    }

    test('a click inside the button presses it, and the page turns back', async () => {
      const { box, changes, toggle } = await start()
      clickThrough(box.left + box.width / 2, box.top + box.height / 2)
      await ended()
      await toggle.updateComplete
      expect(document.documentElement.getAttribute('data-color-mode')).toBe('light')
      expect(changes()).toBe(2)
      expect((part(toggle, 'button') as HTMLElement).getAttribute('aria-pressed')).toBe('false')
    })

    test('a click outside the button leaves the transition to finish', async () => {
      const { box, changes, toggle } = await start()
      clickThrough(box.right + 40, box.top + box.height / 2)
      await ended()
      await toggle.updateComplete
      expect(document.documentElement.getAttribute('data-color-mode')).toBe('dark')
      expect(changes()).toBe(1)
    })
  })
}

/* The colors are read off a canvas, which happy-dom does not have. */
describe('a page whose body does not follow the mode', () => {
  test.skipIf(!hasLayout())('is reported in the console after a press', async () => {
    const lines: string[] = []
    const { warn } = console
    console.warn = (line: unknown) => lines.push(String(line))
    const { body, documentElement } = document
    documentElement.setAttribute('data-color-mode', 'light')
    body.style.backgroundColor = '#fff'
    body.style.setProperty('--helix-color-foreground', 'light-dark(#000, #fff)')
    documentElement.style.colorScheme = 'light'
    try {
      const toggle = (await mount(
        '<helix-headless-theme-toggle transition="none"></helix-headless-theme-toggle>',
      )) as Toggle
      await press(toggle, part(toggle, 'button') as HTMLButtonElement)
      await settle()
      await nextFrame()
      expect(lines.join('\n')).toContain('The page is in dark mode and its body is not')
    } finally {
      console.warn = warn
      body.removeAttribute('style')
      documentElement.style.removeProperty('color-scheme')
    }
  })
})
