import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom } from '@fusion.dev/helix-testing/dom'

/* Clear is for controls over a photo or a video; a surface that holds text
   draws glass in its place (the owner, December 9, 2026). */

beforeAll(async () => {
  registerDom()
  await import('../../index.js')
})

type Updatable = HTMLElement & { material?: string; updateComplete: Promise<unknown> }

describe('material="clear"', () => {
  for (const tag of [
    'helix-menu',
    'helix-popover',
    'helix-tooltip',
    'helix-card',
    'helix-dialog',
  ]) {
    test(`draws glass on ${tag}, which holds text`, async () => {
      const surface = (await mount(`<${tag} material="clear"></${tag}>`)) as Updatable
      await surface.updateComplete
      expect(surface.material).toBe('glass')
      expect(surface.getAttribute('material')).toBe('glass')
    })
  }

  test('stays clear on a control', async () => {
    const button = (await mount(
      '<helix-icon-button label="Play" material="clear"></helix-icon-button>',
    )) as Updatable
    await button.updateComplete
    expect(button.getAttribute('material')).toBe('clear')
  })
})
