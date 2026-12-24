import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { closeDialog, endExit, hidePopover } from './surface-exit.js'

/* What a browser without `overlay` answers, on a DOM that runs no transitions. */
let overlay = false
let reduced = false
let exits: Animation[] = []
let calls: string[] = []
let finish: () => void = () => {}
const stood = new Map<string, PropertyDescriptor | undefined>()

const stand = (name: string, value: unknown): void => {
  stood.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { configurable: true, value, writable: true })
}

/** One running animation on a target, which ends when `finish` is called. */
const exit = (target: Element, endTime = 20): Animation => {
  const finished = new Promise<void>((resolve) => {
    finish = resolve
  })
  const effect = { getComputedTiming: () => ({ endTime }), getTiming: () => ({}), target }
  return { effect, finished } as unknown as Animation
}

/** A popover or a dialog that writes down what is asked of it. */
const surface = (tag: 'dialog' | 'div'): HTMLElement => {
  const element = document.createElement(tag)
  document.body.append(element)
  Object.assign(element, {
    animate: () => calls.push('backdrop'),
    close: () => calls.push('close'),
    getAnimations: () => exits,
    hidePopover: () => calls.push('hide'),
    showPopover: () => calls.push(`show ${element.inert}`),
  })
  const matches = element.matches.bind(element)
  element.matches = ((selector: string) =>
    selector === ':modal' || matches(selector)) as typeof matches
  return element
}

const settle = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

beforeAll(registerDom)

beforeEach(() => {
  overlay = false
  reduced = false
  exits = []
  calls = []
  stand('CSS', { supports: () => overlay })
  stand('matchMedia', () => ({ matches: reduced }))
})

afterEach(() => {
  document.body.replaceChildren()
  for (const [name, found] of stood) {
    if (found) {
      Object.defineProperty(globalThis, name, found)
    } else {
      delete (globalThis as Record<string, unknown>)[name]
    }
  }
  stood.clear()
})

describe('hiding a popover', () => {
  test('waits for its exit, marked as leaving, and is left as it was found', async () => {
    const panel = surface('div')
    exits = [exit(panel)]
    hidePopover(panel)
    expect(calls).toEqual([])
    expect(panel.hasAttribute('data-leaving')).toBe(true)
    finish()
    await settle()
    expect(calls).toEqual(['hide'])
    expect(panel.hasAttribute('data-leaving')).toBe(false)
    expect(panel.style.display).toBe('')
  })

  test('keeps its box where the family has already marked it hidden', () => {
    const panel = surface('div')
    panel.style.display = 'grid'
    panel.hidden = true
    exits = [exit(panel)]
    hidePopover(panel)
    expect(panel.style.display).toBe('grid')
    expect(panel.hidden).toBe(true)
    endExit(panel)
  })

  test('opening again ends the exit, and nothing hides it later', async () => {
    const panel = surface('div')
    exits = [exit(panel)]
    hidePopover(panel)
    endExit(panel)
    expect(calls).toEqual(['hide'])
    finish()
    await settle(150)
    expect(calls).toEqual(['hide'])
  })

  test('is not left up by an animation that never says it finished', async () => {
    const panel = surface('div')
    exits = [exit(panel)]
    hidePopover(panel)
    await settle(150)
    expect(calls).toEqual(['hide'])
  })

  test('waits for nothing inside it, and nothing that never ends', () => {
    const panel = surface('div')
    const spinner = document.createElement('i')
    panel.append(spinner)
    exits = [exit(spinner), exit(panel, Number.POSITIVE_INFINITY)]
    hidePopover(panel)
    expect(calls).toEqual(['hide'])
  })

  test('hides at once under reduced motion, and where the browser keeps it itself', () => {
    const panel = surface('div')
    exits = [exit(panel)]
    reduced = true
    hidePopover(panel)
    reduced = false
    overlay = true
    hidePopover(panel)
    expect(calls).toEqual(['hide', 'hide'])
    expect(panel.hasAttribute('data-leaving')).toBe(false)
  })
})

describe('closing a dialog', () => {
  test('closes it at once, and shows its picture until the exit has run', async () => {
    const dialog = surface('dialog') as HTMLDialogElement
    exits = [exit(dialog)]
    closeDialog(dialog)
    /* Inert as it is shown, so focus stays where closing put it. */
    expect(calls).toEqual(['close', 'show true', 'backdrop'])
    expect(dialog.inert).toBe(false)
    finish()
    await settle()
    expect(calls.at(-1)).toBe('hide')
    expect(dialog.hasAttribute('popover')).toBe(false)
  })

  test('only closes it where nothing is drawn, under reduced motion', () => {
    const dialog = surface('dialog') as HTMLDialogElement
    exits = [exit(dialog)]
    reduced = true
    closeDialog(dialog)
    expect(calls).toEqual(['close'])
  })
})
