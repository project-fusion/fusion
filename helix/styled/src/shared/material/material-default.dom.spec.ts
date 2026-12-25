import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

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

/** Every floating family that draws a material, and every field whose list floats (December 18, 2026). */
const FLOATING = [
  'helix-color-input',
  'helix-combobox',
  'helix-date-input',
  'helix-dialog',
  'helix-drawer',
  'helix-filter-input',
  'helix-menu',
  'helix-popover',
  'helix-select',
  'helix-suggestions',
  'helix-time-input',
  'helix-tooltip',
]

describe('a floating surface under a theme that names glass', () => {
  for (const tag of FLOATING) {
    /* A computed style that inherits a custom property is the browser's: happy-dom answers none, so this runs in Chromium and WebKit. */
    test.skipIf(!hasLayout())(`${tag} draws glass with no material of its own`, async () => {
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

  test.skipIf(!hasLayout())(
    'reads the theme again as it opens, so a changed theme is the next surface’s',
    async () => {
      document.documentElement.style.setProperty('--helix-material-default', 'glass')
      const dialog = (await mount('<helix-dialog label="Theme"></helix-dialog>')) as Surface & {
        open: boolean
      }
      await dialog.updateComplete
      document.documentElement.style.setProperty('--helix-material-default', 'frosted')
      dialog.open = true
      await dialog.updateComplete
      expect(dialog.getAttribute('material')).toBe('frosted')
      dialog.open = false
      await dialog.updateComplete
    },
  )
})
