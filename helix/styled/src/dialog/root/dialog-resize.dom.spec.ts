import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

/**
 * An open dialog moves to the height of what it holds.
 *
 * The move puts the panel back at its old height inside a `ResizeObserver`
 * report. While the panel was still watched then, the page was sent a
 * `ResizeObserver loop` error each time, such as when a field in the dialog
 * showed its message.
 */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* happy-dom has no layout, so there is no height to move between. */
const run = hasLayout() ? test : (): void => {}

const pause = (time: number): Promise<void> => new Promise((done) => setTimeout(done, time))

/** Longer than the panel takes to arrive or to move. */
const REST = 600

const errors: string[] = []
const hear = (event: ErrorEvent): void => {
  errors.push(event.message)
}

afterEach(() => {
  document.body.innerHTML = ''
  globalThis.removeEventListener('error', hear)
  errors.length = 0
})

describe('an open dialog whose content grows', () => {
  run('moves there each time, and sends the page no error', async () => {
    globalThis.addEventListener('error', hear)
    document.body.innerHTML =
      '<helix-dialog label="Order" open><div style="block-size: 100px"></div></helix-dialog>'
    const host = document.querySelector('helix-dialog') as Updatable
    await host.updateComplete
    const surface = part(host, 'surface') as HTMLElement
    const held = host.firstElementChild as HTMLElement
    const moves = (): number =>
      surface.getAnimations().filter((one) => !(one instanceof CSSTransition)).length
    await pause(REST)
    const before = surface.getBoundingClientRect().height

    held.style.blockSize = '200px'
    await pause(50)
    expect(moves()).toBe(1)
    await pause(REST)
    expect(surface.getBoundingClientRect().height).toBeCloseTo(before + 100, 0)

    /* Watched again once the first move ended. */
    held.style.blockSize = '150px'
    await pause(50)
    expect(moves()).toBe(1)
    await pause(REST)
    expect(surface.getBoundingClientRect().height).toBeCloseTo(before + 50, 0)
    expect(errors).toEqual([])
  })

  run('goes on to a height that changes again while it moves', async () => {
    globalThis.addEventListener('error', hear)
    document.body.innerHTML =
      '<helix-dialog label="Order" open><div style="block-size: 60px"></div></helix-dialog>'
    const host = document.querySelector('helix-dialog') as Updatable
    await host.updateComplete
    const surface = part(host, 'surface') as HTMLElement
    const held = host.firstElementChild as HTMLElement
    await pause(REST)
    const before = surface.getBoundingClientRect().height

    held.style.blockSize = '160px'
    await pause(80)
    held.style.blockSize = '300px'
    await pause(REST * 2)
    expect(surface.getBoundingClientRect().height).toBeCloseTo(before + 240, 0)
    expect(errors).toEqual([])
  })
})
