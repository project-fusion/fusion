import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Field = HTMLElement & {
  formResetCallback(): void
  updateComplete: Promise<unknown>
  value: string
}

/* A native number field reports `1e`, on the way to `1e5`, as an empty value
   with `badInput`. Writing the empty value back erased the `1e`, so the reader
   ended with 5. The double keeps no such text, so the writes are counted. */
describe('a number that is not finished', () => {
  const typing = async (): Promise<{
    host: Field
    type: (value: string, badInput: boolean) => Promise<void>
    written: string[]
  }> => {
    const host = (await mount(
      '<helix-headless-input label="L" type="number"></helix-headless-input>',
    )) as Field
    await settle(host)
    const control = part(host, 'control') as HTMLInputElement
    const written: string[] = []
    let shown = ''
    let bad = false
    Object.defineProperty(control, 'value', {
      configurable: true,
      get: () => shown,
      set: (next: string) => {
        shown = next
        written.push(next)
      },
    })
    const { validity } = control
    Object.defineProperty(control, 'validity', {
      configurable: true,
      get: () => (bad ? { badInput: true, valid: false } : validity),
    })
    /* A browser refuses a verdict that carries no words. */
    Object.defineProperty(control, 'validationMessage', {
      configurable: true,
      get: () => (bad ? 'Enter a number.' : ''),
    })
    return {
      host,
      type: async (value, badInput) => {
        shown = value
        bad = badInput
        control.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
        await settle(host)
      },
      written,
    }
  }

  test('is not written over', async () => {
    const { host, type, written } = await typing()
    await type('1', false)
    written.length = 0
    await type('', true)
    expect(host.value).toBe('')
    expect(written).toEqual([])
    await type('1e5', false)
    expect(host.value).toBe('1e5')
  })

  test('goes with a reset, and gives way to a value from the page', async () => {
    const { host, type, written } = await typing()
    await type('1', false)
    await type('', true)
    written.length = 0
    host.value = '1'
    await settle(host)
    host.value = ''
    await settle(host)
    expect(written).toContain('')
    await type('', true)
    written.length = 0
    host.formResetCallback()
    await settle(host)
    expect(written).toEqual([''])
  })
})
