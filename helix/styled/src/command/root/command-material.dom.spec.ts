import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Dialog = HTMLElement & { material?: string }

describe('command material', () => {
  test('hands its material to the dialog it opens in', async () => {
    const host = await mount('<helix-command label="Commands" material="frosted"></helix-command>')
    const dialog = host.shadowRoot?.querySelector('helix-dialog') as Dialog | null
    expect(dialog?.material).toBe('frosted')
  })

  test('leaves the dialog on its opaque surface where it has none', async () => {
    const host = await mount('<helix-command label="Commands"></helix-command>')
    const dialog = host.shadowRoot?.querySelector('helix-dialog') as Dialog | null
    expect(dialog?.material).toBeUndefined()
  })

  test('follows a change', async () => {
    const host = (await mount(
      '<helix-command label="Commands"></helix-command>',
    )) as HTMLElement & {
      material?: string
      updateComplete: Promise<boolean>
    }
    host.material = 'glass'
    await host.updateComplete
    const dialog = host.shadowRoot?.querySelector('helix-dialog') as Dialog | null
    expect(dialog?.material).toBe('glass')
  })
})

/* **An unset palette keeps the theme's material** (December 17, 2026): the
   palette removed the dialog's material on every update, so the material the
   dialog's controller took from `--helix-material-default` went, and the
   controller read the removal as the author's. */
describe('command under a theme material', () => {
  type Host = HTMLElement & {
    label: string
    material?: string | undefined
    updateComplete: Promise<boolean>
  }

  test('an unset palette leaves the material its dialog already has', async () => {
    const host = (await mount('<helix-command label="Commands"></helix-command>')) as Host
    const dialog = host.shadowRoot?.querySelector('helix-dialog') as Dialog | null
    if (!dialog) {
      throw new Error('helix-command rendered no helix-dialog')
    }
    /* What the dialog's material-default controller writes under a Glass theme. */
    dialog.material = 'glass'
    host.label = 'Commands, renamed'
    await host.updateComplete
    expect(dialog.material).toBe('glass')
  })

  test.skipIf(!hasLayout())('an unset palette opens in the theme material', async () => {
    document.documentElement.style.setProperty('--helix-material-default', 'glass')
    try {
      const host = (await mount('<helix-command label="Commands"></helix-command>')) as Host
      await host.updateComplete
      host.label = 'Commands, renamed'
      await host.updateComplete
      const dialog = host.shadowRoot?.querySelector('helix-dialog') as Dialog | null
      expect(dialog?.getAttribute('material')).toBe('glass')
    } finally {
      document.documentElement.style.removeProperty('--helix-material-default')
    }
  })

  test('a material the author removes goes from the dialog', async () => {
    const host = (await mount(
      '<helix-command label="Commands" material="frosted"></helix-command>',
    )) as Host
    host.material = undefined
    await host.updateComplete
    const dialog = host.shadowRoot?.querySelector('helix-dialog') as Dialog | null
    expect(dialog?.hasAttribute('material')).toBe(false)
  })
})
