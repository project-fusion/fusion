import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

type Updating = HTMLElement & { updateComplete: Promise<unknown> }

beforeAll(async () => {
  registerDom()
  await import('../../combobox/index.js')
  await import('../../date-input/index.js')
  await import('../../drawer/index.js')
  await import('../../number-input/index.js')
  await import('../../popover/index.js')
  await import('../../select/index.js')
  await import('../../switch/index.js')
  await import('../../time-input/index.js')
  await import('../index.js')
})

/* The three that keep Tab inside, on the one controller. */
const OVERLAYS = {
  dialog: (inside: string) => `<helix-dialog label="Schedule" open>${inside}</helix-dialog>`,
  drawer: (inside: string) => `<helix-drawer label="Schedule" open>${inside}</helix-drawer>`,
  popover: (inside: string) =>
    `<helix-popover label="Schedule" modal open><button slot="trigger">Open</button>${inside}</helix-popover>`,
}

/* None of these delegates focus, so their stops are found only in their shadow roots. */
const FIELDS = {
  'helix-combobox': '<helix-combobox label="Page"></helix-combobox>',
  'helix-date-input': '<helix-date-input label="Date" value="2027-01-04"></helix-date-input>',
  'helix-number-input': '<helix-number-input label="Count" value="1"></helix-number-input>',
  'helix-select': '<helix-select label="Zone"></helix-select>',
  'helix-switch': '<helix-switch>Repeat</helix-switch>',
  'helix-time-input': '<helix-time-input label="Time" value="09:00"></helix-time-input>',
}

/* Drawn as a button and a checkbox, which Safari may pass over, so there the
   overlay moves focus to them itself. */
const PASSED_OVER = ['helix-select', 'helix-switch']

/** The deepest element with focus. */
const active = (): Element | null => {
  let node = document.activeElement
  while (node?.shadowRoot?.activeElement) {
    node = node.shadowRoot.activeElement
  }
  return node
}

const press = (shiftKey: boolean): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    composed: true,
    key: 'Tab',
    shiftKey,
  })
  active()?.dispatchEvent(event)
  return event
}

for (const [name, overlay] of Object.entries(OVERLAYS)) {
  /* The test DOM reads a popover's nested variables until it runs out of stack. */
  const run = name === 'popover' && !hasLayout() ? test.skip : test
  describe(`Tab in a ${name} that keeps it`, () => {
    for (const [tag, field] of Object.entries(FIELDS)) {
      run(`reaches a ${tag} before the first button, from both ends`, async () => {
        const host = (await mount(
          overlay(`${field}<button id="cancel">Cancel</button><button id="save">Save</button>`),
        )) as Updating
        await host.updateComplete
        const control = host.querySelector(tag) as Updating
        await control.updateComplete
        await new Promise((resolve) => setTimeout(resolve, 50))

        ;(host.querySelector('#cancel') as HTMLElement).focus()
        const { onWebKit } = await import('@fusion.dev/helix-core')
        const moved = onWebKit() && PASSED_OVER.includes(tag)
        expect(press(true).defaultPrevented).toBe(moved)
        if (moved) {
          expect(document.activeElement).toBe(control)
        }
        ;(host.querySelector('#save') as HTMLElement).focus()
        expect(press(false).defaultPrevented).toBe(true)
        expect(document.activeElement).toBe(control)
      })
    }
  })
}
