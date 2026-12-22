import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Field = HTMLElement & { updateComplete: Promise<unknown>; value: string }

/* The arrows and the scrub refused a read-only field, and leaving it did not:
   150 with a `max` of 100 became 100, with `input` and `change`, when a reader
   tabbed through it. */
describe('a number field a reader cannot change', () => {
  test.each(['readonly', 'disabled'])('keeps its value as focus leaves, %s', async (attribute) => {
    const host = (await mount(
      `<helix-headless-number-input label="L" value="150" max="100" ${attribute}></helix-headless-number-input>`,
    )) as Field
    await settle(host)
    const heard: string[] = []
    for (const name of ['helix-before-change', 'input', 'change']) {
      host.addEventListener(name, () => heard.push(name))
    }
    const control = part(host, 'control') as HTMLInputElement
    control.dispatchEvent(new FocusEvent('focus'))
    control.dispatchEvent(new FocusEvent('blur'))
    control.dispatchEvent(new KeyboardEvent('keypress', { bubbles: true, key: 'Enter' }))
    await settle(host)
    expect(host.value).toBe('150')
    expect(heard).toEqual([])
  })
})
