import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Status = Updatable & { label: string; running: boolean }

describe('status', () => {
  test('hides the dot, since the word beside it says the state', async () => {
    const status = await mount('<helix-headless-status>Published</helix-headless-status>')
    expect(part(status, 'mark')?.getAttribute('aria-hidden')).toBe('true')
    expect(part(status, 'mark')?.hasAttribute('role')).toBe(false)
    expect(status.textContent).toBe('Published')
  })

  test('a label makes the dot an image with that name, and taking it away hides it again', async () => {
    const status = (await mount(
      '<helix-headless-status label="Needs attention"></helix-headless-status>',
    )) as Status
    const mark = part(status, 'mark')
    expect(mark?.getAttribute('role')).toBe('img')
    expect(mark?.getAttribute('aria-label')).toBe('Needs attention')
    expect(mark?.hasAttribute('aria-hidden')).toBe(false)
    status.label = ''
    await status.updateComplete
    expect(mark?.hasAttribute('role')).toBe(false)
    expect(mark?.hasAttribute('aria-label')).toBe(false)
    expect(mark?.getAttribute('aria-hidden')).toBe('true')
  })

  test('has a ring for as long as it is running, and keeps its dot', async () => {
    const status = (await mount('<helix-headless-status>Track</helix-headless-status>')) as Status
    expect(part(status, 'ring')).toBeNull()
    status.running = true
    await status.updateComplete
    expect(status.hasAttribute('running')).toBe(true)
    expect(part(status, 'ring')).not.toBeNull()
    expect(part(status, 'dot')).not.toBeNull()
    status.running = false
    await status.updateComplete
    expect(part(status, 'ring')).toBeNull()
  })

  /* The name invites it, and a list of live regions would never be quiet. */
  test('is not a live region', async () => {
    const status = await mount('<helix-headless-status running>Recording</helix-headless-status>')
    for (const element of [status, ...(status.shadowRoot?.querySelectorAll('*') ?? [])]) {
      expect(element.getAttribute('role')).not.toBe('status')
      expect(element.hasAttribute('aria-live')).toBe(false)
    }
  })

  test('an icon takes the place of the dot', async () => {
    const status = await mount(
      '<helix-headless-status><i slot="icon"></i>Weak signal</helix-headless-status>',
    )
    const slot = status.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="icon"]')
    expect(slot?.assignedElements()).toHaveLength(1)
    expect(slot?.querySelector('[part="dot"]')).not.toBeNull()
  })
})

test('a cleared label leaves the dot out of what is read', async () => {
  const status = (await mount(
    '<helix-headless-status label="Live"></helix-headless-status>',
  )) as HTMLElement & { updateComplete: Promise<unknown> }
  status.removeAttribute('label')
  await status.updateComplete
  const mark = status.shadowRoot?.querySelector('[part="mark"]')
  expect(mark?.hasAttribute('role')).toBe(false)
  expect(mark?.getAttribute('aria-hidden')).toBe('true')
})
