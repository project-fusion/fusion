import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

describe('styled stage', () => {
  test('draws its sheet with the styled Drawer', async () => {
    const stage = await mount(`<helix-stage presentation="sheet">
      <div></div>
      <helix-stage-panel label="Layers" slot="start">Roads</helix-stage-panel>
    </helix-stage>`)
    expect(part(stage, 'sheet')?.localName).toBe('helix-drawer')
  })

  test('a panel takes a material', async () => {
    const panel = await mount(
      '<helix-stage-panel label="Key" material="glass">On time</helix-stage-panel>',
    )
    expect(panel.getAttribute('material')).toBe('glass')
    expect(part(panel, 'surface')?.getAttribute('role')).toBe('region')
  })
})
