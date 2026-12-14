import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Field = Updatable & {
  spacing: number
  size: number
  swell: number
  fade: number
  period: number
  motion?: string
  originX: number
  originY: number
}

describe('dot field', () => {
  test('draws behind its content, which stays readable and reachable', async () => {
    const field = await mount('<helix-dot-field><button>Ask</button></helix-dot-field>')
    const canvas = part(field, 'canvas') as HTMLElement
    expect(canvas.tagName).toBe('CANVAS')
    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    expect(field.querySelector('button')?.textContent).toBe('Ask')
  })

  test('its props rest on the refined defaults and read their attributes', async () => {
    const field = (await mount('<helix-dot-field></helix-dot-field>')) as Field
    expect([
      field.spacing,
      field.size,
      field.swell,
      field.fade,
      field.period,
      field.motion,
      field.originX,
      field.originY,
    ]).toEqual([22, 1.25, 0.5, 0.62, 20_000, undefined, 0.5, 0.46])
    expect(field.hasAttribute('motion')).toBe(false)
    const set = (await mount(
      '<helix-dot-field spacing="18" period="12s" motion="none" origin-x="0.3" origin-y="0.2" fade="x"></helix-dot-field>',
    )) as Field
    expect([set.spacing, set.period, set.motion, set.originX, set.originY, set.fade]).toEqual([
      18,
      12_000,
      'none',
      0.3,
      0.2,
      0.62,
    ])
    expect(set.getAttribute('motion')).toBe('none')
  })

  test('a field that may not move is not moving', async () => {
    const field = (await mount('<helix-dot-field motion="none"></helix-dot-field>')) as Field
    expect(field.matches(':state(moving)')).toBe(false)
  })
})
