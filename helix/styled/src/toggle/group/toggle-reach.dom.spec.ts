import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

/* How far a press reaches around a joined segment. Under a mouse the target is
   smaller than the segment, so what the two pointers expect differs, and each
   claim says both. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const markup = (attributes = '', words = ['Bold', 'I', 'Underline']): string =>
  `<helix-toggle-group label="Format" default-value="v0" ${attributes}>${words
    .map((word, at) => `<helix-toggle value="v${at}">${word}</helix-toggle>`)
    .join('')}</helix-toggle-group>`

const itemsOf = (group: Element): HTMLElement[] => [
  ...group.querySelectorAll<HTMLElement>('helix-toggle'),
]

/** A group in a box with room around it, once its row has been read. */
const settled = async (style: string, group = markup()): Promise<HTMLElement> => {
  const box = (await mount(
    `<div style="box-sizing: border-box; padding: 40px; ${style}">${group}</div>`,
  )) as HTMLElement
  const host = box.querySelector('helix-toggle-group') as unknown as Updatable
  for (let frame = 0; frame < 4; frame += 1) {
    await host.updateComplete
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
  for (const mark of ['indicator', 'highlight']) {
    for (const moving of (part(host, mark) as HTMLElement).getAnimations?.() ?? []) {
      moving.finish()
    }
  }
  return host as unknown as HTMLElement
}

const trackOf = (group: HTMLElement): HTMLElement =>
  part(group as unknown as Updatable, 'track') as HTMLElement

/** How many pixels take the press for `item`, through its middle, down and across. */
const reach = (item: HTMLElement): { across: number; down: number } => {
  const box = item.getBoundingClientRect()
  const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
  const mine = (at: number, up: number): boolean => document.elementFromPoint(at, up) === item
  const span = (hit: (by: number) => boolean): number => {
    let [before, after] = [0, 0]
    while (hit(before - 0.5)) {
      before -= 0.5
    }
    while (hit(after + 0.5)) {
      after += 0.5
    }
    return after - before
  }
  return { across: span((by) => mine(x + by, y)), down: span((by) => mine(x, y + by)) }
}

test('the marker and the hover wash stand in the frame, and the items do not', async () => {
  const group = await settled('')
  const frame = part(group as unknown as Updatable, 'frame') as HTMLElement
  expect([...frame.children].map((one) => one.getAttribute('part'))).toEqual([
    'highlight',
    'indicator',
  ])
  expect(frame.querySelector('slot')).toBeNull()
})

test('a segmented group and a column are not marked as one row', async () => {
  expect(trackOf(await settled('')).hasAttribute('data-one-row')).toBe(true)
  for (const attributes of ['marker="segmented"', 'orientation="vertical"']) {
    const track = trackOf(await settled('', markup(attributes)))
    expect(track.hasAttribute('data-one-row')).toBe(false)
  }
})

test('a group whose items stand in a wrapper of the page is not marked', async () => {
  const group = await settled(
    '',
    `<helix-toggle-group label="Format"><span><helix-toggle value="a">A</helix-toggle></span><helix-toggle value="b">B</helix-toggle></helix-toggle-group>`,
  )
  expect(trackOf(group).hasAttribute('data-one-row')).toBe(false)
})

if (hasLayout()) {
  const touch = matchMedia('(pointer: coarse)').matches

  describe('a press on a joined segment', () => {
    for (const [name, attributes] of [
      ['as it comes', ''],
      ['at the small size', 'style="--helix-size-control: var(--helix-size-control-sm)"'],
      ['at one width', 'layout="even"'],
      ['with its label at the start', 'label-placement="start"'],
      ['with several pressed', 'selection-mode="multiple"'],
    ] as const) {
      test(`reaches 44 down on touch, and its own width across, ${name}`, async () => {
        const group = await settled('inline-size: 60rem', markup(attributes))
        if (name === 'at the small size') {
          expect(itemsOf(group)[0]?.getBoundingClientRect().height).toBeLessThan(35)
        }
        for (const item of itemsOf(group)) {
          const box = item.getBoundingClientRect()
          const { across, down } = reach(item)
          expect(Math.abs(down - (touch ? 44 : box.height))).toBeLessThanOrEqual(1)
          expect(Math.abs(across - box.width)).toBeLessThanOrEqual(2)
        }
      })
    }

    test('stays in its own row where the group wrapped, and reaches again once it fits', async () => {
      const words = ['Yesterday', 'Today', 'Tomorrow', 'Next week']
      const group = await settled('inline-size: 280px', markup('', words))
      const track = trackOf(group)
      expect(new Set(itemsOf(group).map((one) => one.offsetTop)).size).toBeGreaterThan(1)
      expect(track.hasAttribute('data-one-row')).toBe(false)
      expect(getComputedStyle(track).overflowY).toBe('clip')
      ;(group.parentElement as HTMLElement).style.inlineSize = '60rem'
      for (let frame = 0; frame < 4; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
      expect(track.hasAttribute('data-one-row')).toBe(true)
    })

    test('leaves the marker cut to the corners of the group', async () => {
      const group = await settled('inline-size: 60rem', `<div dir="rtl">${markup()}</div>`)
      const track = trackOf(group)
      const frame = part(group as unknown as Updatable, 'frame') as HTMLElement
      const cut = touch ? frame : track
      expect(getComputedStyle(cut).overflowX).toBe('clip')
      expect(getComputedStyle(frame).display).toBe(touch ? 'block' : 'contents')
      if (touch) {
        const inside = Number.parseFloat(getComputedStyle(track).borderTopLeftRadius) - 1
        expect(Number.parseFloat(getComputedStyle(frame).borderTopLeftRadius)).toBeCloseTo(inside)
        const corners = itemsOf(group).map((one) => {
          const style = getComputedStyle(part(one as unknown as Updatable, 'item') as HTMLElement)
          return [style.borderTopLeftRadius, style.borderTopRightRadius].map(Number.parseFloat)
        })
        /* Right to left, so the first item's corners are on the right. */
        expect(corners).toEqual([
          [0, inside],
          [0, 0],
          [inside, 0],
        ])
      }
    })
  })
}
