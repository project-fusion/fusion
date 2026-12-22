import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await Promise.all([
    import('../checkbox/index.js'),
    import('../input/index.js'),
    import('../radio/index.js'),
    import('../switch/index.js'),
  ])
})

type Control = HTMLElement & {
  disabled: boolean
  feedback: string
  reportValidity(): boolean
  updateComplete: Promise<unknown>
}

/* A native control that is disabled is barred from validation. A page that
   disables a question another answer made moot left its error on show. */
describe('an error the browser gave', () => {
  test.each(['checkbox', 'input', 'radio-group', 'switch'])(
    'goes as a %s is disabled, and returns with it',
    async (tag) => {
      const host = (await mount(
        `<helix-headless-${tag} label="L" required></helix-headless-${tag}>`,
      )) as Control
      await settle(host)
      host.reportValidity()
      host.dispatchEvent(new Event('change'))
      await settle(host)
      expect(hasState(host, 'invalid')).toBe(true)
      host.disabled = true
      await settle(host)
      expect(hasState(host, 'invalid')).toBe(false)
      expect(part(host, 'feedback')).toBeNull()
      host.disabled = false
      await settle(host)
      expect(hasState(host, 'invalid')).toBe(true)
    },
  )

  test("is not the page's own, which stays", async () => {
    const host = (await mount(
      '<helix-headless-checkbox label="L" disabled feedback="Closed."></helix-headless-checkbox>',
    )) as Control
    await settle(host)
    expect(part(host, 'feedback')?.textContent?.trim()).toBe('Closed.')
  })
})
