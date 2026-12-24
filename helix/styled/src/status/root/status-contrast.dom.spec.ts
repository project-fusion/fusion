import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* Browser only: happy-dom resolves no color. */
const drawn = hasLayout() ? test : (): void => {}

/** A color as painted over a ground, as channels from 0 to 255. */
const paint = (color: string): number[] => {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext('2d') as CanvasRenderingContext2D
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
}

const luminance = (channels: number[]): number => {
  const [r = 0, g = 0, b = 0] = channels.map((one) => {
    const s = one / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const ratio = (one: string, other: string): number => {
  const [high = 0, low = 0] = [luminance(paint(one)), luminance(paint(other))].sort((a, b) => b - a)
  return (high + 0.05) / (low + 0.05)
}

const TONES = ['accent', 'danger', 'info', 'neutral', 'primary', 'success', 'warning']

/* A dot says its tone by color, so it holds 3:1, and a word in that tone holds
   4.5:1, on the page and on the grounds a row stands on. */
describe('status contrast', () => {
  for (const mode of ['light', 'dark']) {
    for (const ground of ['background', 'surface', 'surface-sunken']) {
      drawn(`every tone is seen in ${mode} on ${ground}`, async () => {
        const board = (await mount(
          `<div data-color-mode="${mode}"><div style="background: var(--helix-color-${ground})">${TONES.map(
            (tone) => `<helix-status ink="tone" tone="${tone}">Word</helix-status>`,
          ).join('')}</div></div>`,
        )) as HTMLElement
        const under = getComputedStyle(board.firstElementChild as HTMLElement).backgroundColor
        for (const status of board.querySelectorAll<Updatable>('helix-status')) {
          await status.updateComplete
          const tone = status.getAttribute('tone')
          const mark = getComputedStyle(part(status, 'dot') as HTMLElement).backgroundColor
          const word = getComputedStyle(part(status, 'label') as HTMLElement).color
          expect([tone, ratio(mark, under) >= 3]).toEqual([tone, true])
          expect([tone, ratio(word, under) >= 4.5]).toEqual([tone, true])
        }
      })
    }
  }
})
