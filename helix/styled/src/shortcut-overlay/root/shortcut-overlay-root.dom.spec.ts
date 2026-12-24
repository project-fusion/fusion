import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'
import preview from '../.examples/preview.html' with { type: 'text' }
import sheetKeys from '../.examples/sheet-keys.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../button/index.js')
  await import('../../dialog/index.js')
  await import('../../kbd/index.js')
  await import('../../toolbar/index.js')
})

const frames = async (count: number): Promise<void> => {
  for (let at = 0; at < count; at += 1) {
    await new Promise((done) => requestAnimationFrame(() => done(undefined)))
  }
}

/* An example runs its script only in a browser, so these run there. */
const run = hasLayout() ? test : (): void => {}

describe('the preview example', () => {
  run('shows a badge for each button, with its keys and its name', async () => {
    await example(preview)
    await frames(3)
    const overlay = document.getElementById('overlay') as HTMLElement & {
      updateComplete: Promise<unknown>
    }
    await overlay.updateComplete
    const names = [...(overlay.shadowRoot?.querySelectorAll('[part="badge-name"]') ?? [])].map(
      (name) => name.textContent,
    )
    expect(names).toEqual(['Bold', 'Italic', 'Link'])
  })
})

describe('the example with its own chord', () => {
  run('opens the sheet from the button, and not from a question mark', async () => {
    await example(sheetKeys)
    await frames(3)
    const overlay = document.getElementById('overlay') as HTMLElement & {
      updateComplete: Promise<unknown>
    }
    const sheet = () =>
      overlay.shadowRoot?.querySelector<HTMLElement & { open: boolean }>('[part="sheet"]')
    await overlay.updateComplete
    expect([...(overlay.shadowRoot?.querySelectorAll('[part="name"]') ?? [])]).toHaveLength(2)
    const close = async () => {
      const open = sheet()
      if (open) {
        open.open = false
      }
      await frames(2)
    }
    await close()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: '?' }))
    await frames(2)
    expect(sheet()?.open).toBe(false)
    document.getElementById('sheet-open')?.click()
    await frames(2)
    expect(sheet()?.open).toBe(true)
    await close()
  })
})

describe('shortcut overlay', () => {
  test('opens the sheet in this tier’s dialog', async () => {
    const overlay = (await mount(
      '<helix-shortcut-overlay></helix-shortcut-overlay>',
    )) as HTMLElement & {
      showSheet: () => void
      updateComplete: Promise<unknown>
    }
    overlay.showSheet()
    await overlay.updateComplete
    expect(overlay.shadowRoot?.querySelector('helix-dialog[part="sheet"]')).not.toBeNull()
  })
})
