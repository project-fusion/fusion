import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { formValue, mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await Promise.all([import('../date-input/index.js'), import('../time-input/index.js')])
})

type Field = HTMLElement & {
  checkValidity(): boolean
  formResetCallback(): void
  updateComplete: Promise<unknown>
  validity: ValidityState
  value: string
}

const field = async (tag: string, attributes = ''): Promise<Field> => {
  const host = (await mount(
    `<helix-headless-${tag} label="L" name="n" mode="multiple" ${attributes}></helix-headless-${tag}>`,
  )) as Field
  await settle(host)
  return host
}

const control = (host: Field): HTMLInputElement => part(host, 'control') as HTMLInputElement

const type = async (host: Field, text: string): Promise<void> => {
  control(host).value = text
  control(host).dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  await settle(host)
}

/** Leaves the text, which is when a browser sends its `change`. */
const leave = async (host: Field): Promise<void> => {
  control(host).dispatchEvent(new Event('change', { bubbles: true }))
  control(host).dispatchEvent(new FocusEvent('blur'))
  await settle(host)
}

/* The text of such a field is what is being added, and its answers are the
   tags beside it, so neither the text nor its emptiness is the value. */
describe.each([
  ['date-input', '2026-01-01', '2026-01-02', '2026-0'],
  ['time-input', '10:00', '11:00', '10:7x'],
])('a %s that holds several', (tag, first, second, half) => {
  test('is answered by the ones it holds, and is missing with none', async () => {
    const host = await field(tag, `required value="${first},${second}"`)
    expect(control(host).required).toBe(false)
    expect(control(host).getAttribute('aria-required')).toBe('true')
    expect(host.checkValidity()).toBe(true)
    host.value = ''
    await settle(host)
    expect(control(host).required).toBe(true)
  })

  test('is still missing one while the text has not been added', async () => {
    const host = await field(tag, 'required')
    await type(host, first)
    expect(host.validity.valueMissing).toBe(true)
    await leave(host)
    expect(host.checkValidity()).toBe(true)
  })

  test('adds what was typed as the reader leaves it, and says so once', async () => {
    const host = await field(tag, `value="${first}"`)
    const heard: string[] = []
    for (const name of ['input', 'change']) {
      host.addEventListener(name, () => heard.push(name))
    }
    await type(host, second)
    await leave(host)
    expect(host.value).toBe(`${first},${second}`)
    expect(control(host).value).toBe('')
    expect((formValue(host) as FormData).getAll('n')).toEqual([first, second])
    expect(heard).toEqual(['input', 'change'])
  })

  test('refuses the form over text it cannot read, which stays to be corrected', async () => {
    const host = await field(tag, `value="${first}"`)
    await type(host, half)
    await leave(host)
    expect(control(host).value).toBe(half)
    expect(host.value).toBe(first)
    expect(host.validity.badInput).toBe(true)
    expect(part(host, 'feedback')?.textContent?.trim()).not.toBe('')
  })

  test('loses the text with a reset', async () => {
    const host = await field(tag)
    await type(host, half)
    host.formResetCallback()
    await settle(host)
    expect(control(host).value).toBe('')
    expect(host.checkValidity()).toBe(true)
  })
})
