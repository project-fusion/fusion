import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom } from '@fusion.dev/helix-testing/dom'

/* **Every floating surface takes its theme's material** (the owner, December
   17, 2026): a dialog a page forgot to hand its Glass theme's material drew
   solid. A theme names the material once, and a new floating family that does
   not take it fails here. */

beforeAll(async () => {
  registerDom()
  await import('../../index.js')
})

afterEach(() => {
  document.documentElement.style.removeProperty('--helix-material-default')
})

type Surface = HTMLElement & { material?: string; updateComplete: Promise<unknown> }

/** Every floating family that draws a material, as its own sheet does. */
const FLOATING = ['helix-dialog', 'helix-drawer', 'helix-menu', 'helix-popover', 'helix-tooltip']

describe('a floating surface under a theme that names glass', () => {
  for (const tag of FLOATING) {
    test(`${tag} draws glass with no material of its own`, async () => {
      document.documentElement.style.setProperty('--helix-material-default', 'glass')
      const surface = (await mount(`<${tag}></${tag}>`)) as Surface
      await surface.updateComplete
      expect(surface.material).toBe('glass')
      expect(surface.getAttribute('material')).toBe('glass')
    })

    test(`${tag} keeps the material its author names`, async () => {
      document.documentElement.style.setProperty('--helix-material-default', 'glass')
      const surface = (await mount(`<${tag} material="frosted"></${tag}>`)) as Surface
      await surface.updateComplete
      expect(surface.getAttribute('material')).toBe('frosted')
    })

    test(`${tag} stays solid under a theme that names none`, async () => {
      const surface = (await mount(`<${tag}></${tag}>`)) as Surface
      await surface.updateComplete
      expect(surface.hasAttribute('material')).toBe(false)
    })
  }
})
