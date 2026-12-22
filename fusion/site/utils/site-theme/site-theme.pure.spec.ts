import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SITE_ACCENT, SITE_BRAND } from '@/utils/theme-defaults/theme-defaults'
import { isChanged, plainCss, SHIPPED, upgraded } from './site-theme'

test('the site as it ships has no brand and nothing to paint', () => {
  expect(SHIPPED.brand).toBe('')
  expect(isChanged(SHIPPED)).toBe(false)
  expect(plainCss(SHIPPED)).toBe('')
})

test('a radius writes the radius and nothing else', () => {
  expect(plainCss({ ...SHIPPED, radius: 150 })).toBe(':root:root { --helix-seed-radii: 1.5rem; }')
})

test('saturation writes the accent and the charts, in the hue they had', () => {
  expect(plainCss({ ...SHIPPED, chromaScale: 50 })).toBe(
    ':root:root { --helix-seed-accent: oklch(0.539 0.095 258); --helix-seed-chroma-scale: 0.5; }',
  )
})

test("the accent it scales is the stylesheet's", () => {
  const sheet = readFileSync(join(import.meta.dir, '../../app/site.css'), 'utf8')
  const { chroma, hue, lightness } = SITE_ACCENT
  expect(sheet).toContain(`--helix-seed-accent: oklch(${lightness} ${chroma} ${hue});`)
})

test('a theme saved with only the radius moved loses the blue nobody picked', () => {
  const kept = upgraded({ css: 'blue', settings: { ...SHIPPED, brand: SITE_BRAND, radius: 0 } })
  expect(kept.settings.brand).toBe('')
  expect(kept.css).toBe(':root:root { --helix-seed-radii: 0rem; }')
})

test('a theme saved with a brand, or with that blue at the shipped radius, is kept', () => {
  for (const settings of [
    { ...SHIPPED, brand: '#0b6e4f', radius: 0 },
    { ...SHIPPED, brand: SITE_BRAND },
    { ...SHIPPED, brand: SITE_BRAND, chromaScale: 50 },
  ]) {
    expect(upgraded({ css: 'theme', settings })).toEqual({ css: 'theme', settings, version: 4 })
  }
})
