import { describe, expect, test } from 'bun:test'
import { dressedIn, floatingMaterialOf, materialNote } from './preview-material'

const FLOATING = ['helix-map', 'helix-menu', 'helix-stage-panel']

const SOURCE = `<helix-stage>
  <helix-map fill label="Vans"></helix-map>
  <helix-stage-panel label="Fleet" slot="top-start"></helix-stage-panel>
  <helix-stage-panel label="Key" material="frosted" slot="bottom-end"></helix-stage-panel>
  <helix-card data-preview-material label="Not floating"></helix-card>
</helix-stage>`

describe('the floating surfaces a source writes', () => {
  test('are the floating tags with no material of their own, each once, in order', () => {
    expect(dressedIn(SOURCE, FLOATING)).toEqual(['helix-map', 'helix-stage-panel'])
  })

  test('skip a tag whose every instance names a material', () => {
    expect(dressedIn('<helix-menu material="glass"></helix-menu>', FLOATING)).toEqual([])
  })

  test('read JSX as they read HTML', () => {
    expect(dressedIn('<helix-menu label={label}>{items}</helix-menu>', FLOATING)).toEqual([
      'helix-menu',
    ])
  })
})

describe('the note under the code', () => {
  test('is absent for solid, the example as written', () => {
    expect(materialNote('solid', SOURCE, FLOATING)).toBeNull()
  })

  test('names the attribute and the tags it was set on', () => {
    expect(materialNote('glass', SOURCE, FLOATING)).toBe(
      'Preview only: material="glass" on <helix-map> and <helix-stage-panel>.',
    )
    expect(materialNote('frosted', '<helix-menu></helix-menu>', FLOATING)).toBe(
      'Preview only: material="frosted" on <helix-menu>.',
    )
  })

  test('says liquid sets the root as well', () => {
    expect(materialNote('liquid', SOURCE, FLOATING)).toBe(
      'Preview only: data-glass="liquid" on the root, and material="glass" on <helix-map> and <helix-stage-panel>.',
    )
    expect(materialNote('liquid', '<p>Plain</p>', FLOATING)).toBe(
      'Preview only: data-glass="liquid" on the root.',
    )
  })

  test('names clear as itself', () => {
    expect(materialNote('clear', '<helix-menu></helix-menu>', FLOATING)).toBe(
      'Preview only: material="clear" on <helix-menu>.',
    )
  })

  test('is absent for glass where nothing floats', () => {
    expect(materialNote('glass', '<helix-card></helix-card>', FLOATING)).toBeNull()
  })

  test('lists three with commas', () => {
    expect(
      materialNote(
        'glass',
        '<helix-map></helix-map><helix-menu></helix-menu><helix-stage-panel></helix-stage-panel>',
        FLOATING,
      ),
    ).toContain('on <helix-map>, <helix-menu>, and <helix-stage-panel>.')
  })
})

describe('what a preview element is sent', () => {
  test('is nothing for solid and the material for the rest', () => {
    expect(floatingMaterialOf('solid')).toBeUndefined()
    expect(floatingMaterialOf('liquid')).toBe('liquid')
  })
})
