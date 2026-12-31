import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/* A Canvas's minimap drawn elsewhere on the page, and what a Stage makes of it. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../stage/index.js')
})

const CARD =
  '<helix-headless-canvas-node name="a" x="0" y="0" width="160" height="64">A</helix-headless-canvas-node>'

const board = async (cards = CARD, controls = 'zoom') => {
  const stage = (await mount(`<helix-headless-stage>
    <helix-headless-canvas id="b" label="Plan" controls="${controls}">${cards}</helix-headless-canvas>
    <helix-headless-canvas-minimap for="b" slot="bottom-end"></helix-headless-canvas-minimap>
  </helix-headless-stage>`)) as Updatable
  const canvas = stage.querySelector('helix-headless-canvas') as Updatable
  const minimap = stage.querySelector('helix-headless-canvas-minimap') as Updatable
  for (let pass = 0; pass < 4; pass++) {
    await settle(canvas)
    await settle(minimap)
  }
  return { canvas, minimap, stage }
}

describe('a minimap outside its board', () => {
  test('draws each card and what is on screen, hidden from screen readers', async () => {
    const { canvas, minimap } = await board()
    const picture = part(minimap, 'minimap') as Element
    expect(picture.getAttribute('aria-hidden')).toBe('true')
    expect(picture.querySelectorAll('[part="minimap-node"]')).toHaveLength(1)
    expect(picture.querySelectorAll('[part="minimap-view"]')).toHaveLength(1)
    expect(part(canvas, 'minimap')).toBeNull()
  })

  test('follows a card the board gains', async () => {
    const { canvas, minimap } = await board()
    canvas.insertAdjacentHTML('beforeend', CARD.replace('"a"', '"c"').replace('x="0"', 'x="400"'))
    await new Promise((resolve) => setTimeout(resolve))
    await settle(canvas)
    await settle(minimap)
    expect(minimap.shadowRoot?.querySelectorAll('[part="minimap-node"]')).toHaveLength(2)
  })

  test('a press moves the board', async () => {
    const { canvas, minimap } = await board()
    const style = () => (part(canvas, 'viewport') as HTMLElement).getAttribute('style')
    const was = style()
    part(minimap, 'minimap')?.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        button: 0,
        buttons: 1,
        clientX: 90,
        clientY: 50,
      }),
    )
    await settle(canvas)
    expect(style()).not.toBe(was)
  })

  test('draws nothing for an empty board', async () => {
    const { minimap } = await board('')
    expect(part(minimap, 'minimap')).toBeNull()
  })
})
