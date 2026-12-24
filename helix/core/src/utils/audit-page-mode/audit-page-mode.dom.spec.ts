import '@fusion.dev/helix-testing/dom/register'
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { watchPageMode } from './audit-page-mode.js'

/* happy-dom has no canvas, so one that reads `rgb()` stands in for it. The
   colors themselves are read in a browser by Theme Toggle's spec. */
const pen = {
  bytes: [0, 0, 0, 255],
  clearRect: () => {},
  fillRect: () => {},
  set fillStyle(value: string) {
    const [red = 0, green = 0, blue = 0, alpha = 1] = (value.match(/[\d.]+/g) ?? []).map(Number)
    this.bytes = value === 'transparent' ? [0, 0, 0, 0] : [red, green, blue, alpha * 255]
  },
  getImageData() {
    return { data: this.bytes }
  },
}

const root = (): HTMLElement => document.documentElement
let printed: ReturnType<typeof spyOn>
let getContext: HTMLCanvasElement['getContext']

beforeAll(() => {
  registerDom()
  getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = (() => pen) as never
  root().setAttribute('data-color-mode', 'light')
  printed = spyOn(console, 'warn').mockImplementation(() => {})
  watchPageMode()
})

afterEach(() => {
  printed.mockClear()
  document.body.removeAttribute('style')
})

afterAll(() => {
  printed.mockRestore()
  HTMLCanvasElement.prototype.getContext = getContext
  root().removeAttribute('data-color-mode')
})

/** What the console was told about the body, among whatever another audit on the page says. */
const told = (): string[] =>
  (printed.mock.calls as unknown[][])
    .map((call) => String(call[0]))
    .filter((line) => line.includes('its body is not'))

/** Turns the page to a mode whose text is `ink`, over `background`. */
const turn = async (mode: 'dark' | 'light', ink: string, background: string): Promise<void> => {
  document.body.style.setProperty('--helix-color-foreground', ink)
  document.body.style.backgroundColor = background
  /* The initial value, which happy-dom reads as an empty string. */
  document.body.style.backgroundImage = 'none'
  root().setAttribute('data-color-mode', mode)
  await new Promise((resolve) => setTimeout(resolve, 5))
}

describe('a page whose body does not follow its color mode', () => {
  test('is silent where the text can be read, or the body is see-through', async () => {
    await turn('dark', 'rgb(255, 255, 255)', 'rgb(10, 10, 10)')
    await turn('light', 'rgb(0, 0, 0)', 'rgb(13, 110, 253)')
    await turn('dark', 'rgb(255, 255, 255)', 'transparent')
    await turn('light', 'rgb(0, 0, 0)', 'rgb(255, 255, 255)')
    expect(told()).toEqual([])
  })

  test('is reported once for each mode, naming the rule to remove', async () => {
    await turn('dark', 'rgb(255, 255, 255)', 'rgb(255, 255, 255)')
    expect(told()).toHaveLength(1)
    expect(told()[0]).toContain('text measures 1.00:1')
    expect(told()[0]).toContain('`background` on `body`')
    await turn('light', 'rgb(0, 0, 0)', 'rgb(255, 255, 255)')
    await turn('dark', 'rgb(255, 255, 255)', 'rgb(255, 255, 255)')
    expect(told()).toHaveLength(1)
  })
})
