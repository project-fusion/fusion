import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Field = HTMLElement & { open: boolean; updateComplete: Promise<unknown> }

/** A field in the middle of the window, whose list is taller than either side of it. */
const opened = async (attrs = ''): Promise<{ field: DOMRect; panel: DOMRect }> => {
  const host = (await mount(
    `<helix-time-input
      label="Starts"
      value="14:30"
      style="--time-picker-list-block-size: 200vh; inset-block-start: 45vh; inset-inline-start: 0; position: fixed"
      ${attrs}
    ></helix-time-input>`,
  )) as Field
  host.open = true
  await host.updateComplete
  await new Promise((done) => setTimeout(done, 300))
  return {
    field: (part(host, 'field') as HTMLElement).getBoundingClientRect(),
    panel: (part(host, 'surface') as HTMLElement).getBoundingClientRect(),
  }
}

/* The test DOM lays nothing out, so where the panel stands is a browser's to say. */
const laidOut = hasLayout() ? test : test.skip

describe('the list of a time input', () => {
  /* Measured before this on a phone held on its side: the list slid over the
     field and hid what was typed. */
  laidOut(
    'stands clear of the field and inside the window, where neither side holds it',
    async () => {
      for (const attrs of ['', 'show-now', 'mode="range"']) {
        const { field, panel } = await opened(attrs)
        expect(panel.top >= field.bottom || panel.bottom <= field.top).toBe(true)
        expect(panel.height).toBeGreaterThan(64)
        expect(panel.top).toBeGreaterThanOrEqual(0)
        expect(panel.bottom).toBeLessThanOrEqual(window.innerHeight)
      }
    },
  )
})
