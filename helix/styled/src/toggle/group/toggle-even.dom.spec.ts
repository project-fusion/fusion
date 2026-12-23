import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/** Four words of four lengths, so nothing here is even by luck. */
const markup = (attributes = 'layout="even"'): string =>
  `<helix-toggle-group label="Showing" default-value="b" ${attributes}>
    <helix-toggle value="a">Controls</helix-toggle>
    <helix-toggle value="b">All</helix-toggle>
    <helix-toggle value="c">Depth</helix-toggle>
    <helix-toggle value="d">Surfaces</helix-toggle>
  </helix-toggle-group>`

const boxed = async (style: string, group = markup(), attributes = ''): Promise<HTMLElement> =>
  (await mount(`<div style="${style}" ${attributes}>${group}</div>`)) as HTMLElement

/** Two boxes of one width at once, since a second mount clears the first: unset, then even. */
const pair = async (
  attributes = '',
): Promise<{ boxes: HTMLElement[]; even: Updatable; own: Updatable }> => {
  const both = (await mount(
    `<div>${[attributes, `layout="even" ${attributes}`]
      .map((one) => `<div style="inline-size: 60rem">${markup(one)}</div>`)
      .join('')}</div>`,
  )) as HTMLElement
  const boxes = [...both.children] as HTMLElement[]
  const [own, even] = boxes.map(groupIn) as [Updatable, Updatable]
  await settle(own)
  await settle(even)
  return { boxes, even, own }
}

const groupIn = (box: Element): Updatable =>
  box.querySelector('helix-toggle-group') as unknown as Updatable

const itemsOf = (group: Updatable): HTMLElement[] => [
  ...(group as unknown as HTMLElement).querySelectorAll<HTMLElement>('helix-toggle'),
]

/* Two frames: the observer reports after the first layout, and the row is
   measured in the frame after that. A third is for the layout it makes. */
const settle = async (group: Updatable): Promise<void> => {
  await group.updateComplete
  await Promise.all(itemsOf(group).map((item) => (item as unknown as Updatable).updateComplete))
  for (let frame = 0; frame < 3; frame += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

const widths = (group: Updatable): number[] =>
  itemsOf(group).map((item) => item.getBoundingClientRect().width)

const spread = (group: Updatable): number => Math.max(...widths(group)) - Math.min(...widths(group))

const rows = (group: Updatable): number =>
  new Set(itemsOf(group).map((item) => Math.round(item.getBoundingClientRect().top))).size

test('`layout` is on the host only when it is written', async () => {
  const plain = (await mount(markup(''))) as HTMLElement
  expect(plain.hasAttribute('layout')).toBe(false)
  const even = (await mount(markup())) as HTMLElement
  expect(even.getAttribute('layout')).toBe('even')
})

if (hasLayout()) {
  describe('an even row', () => {
    test('gives every item the width of the widest, and is no wider than that', async () => {
      const { even, own } = await pair()
      expect(spread(own)).toBeGreaterThan(10)
      expect(spread(even)).toBeLessThan(0.1)
      expect(rows(even)).toBe(1)
      /* The widest item keeps the width it had, give or take a joined edge. */
      expect(Math.abs(Math.max(...widths(even)) - Math.max(...widths(own)))).toBeLessThan(1.5)
    })

    test('shares the row equally where the group is stretched', async () => {
      const box = await boxed('display: grid; inline-size: 40rem')
      await settle(groupIn(box))
      expect(spread(groupIn(box))).toBeLessThan(0.1)
      expect(widths(groupIn(box))[0]).toBeGreaterThan(150)
    })

    test('keeps the marker on the chosen item', async () => {
      const group = groupIn(await boxed('inline-size: 60rem'))
      await settle(group)
      const marker = part(group, 'indicator') as HTMLElement
      for (const moving of marker.getAnimations()) {
        moving.finish()
      }
      const chosen = itemsOf(group)[1]?.getBoundingClientRect() as DOMRect
      expect(chosen.width).toBeGreaterThan(0)
      expect(Math.abs(marker.getBoundingClientRect().left - chosen.left)).toBeLessThan(1)
      expect(Math.abs(marker.getBoundingClientRect().width - chosen.width)).toBeLessThan(1)
    })

    for (const marker of ['', 'marker="segmented"']) {
      for (const direction of ['ltr', 'rtl']) {
        test(`keeps a label on the track's line at its own width, ${direction} ${marker}`, async () => {
          const box = await boxed(
            'inline-size: 60rem',
            markup(`layout="even" label-placement="start" ${marker}`),
            `dir="${direction}"`,
          )
          const group = groupIn(box)
          await settle(group)
          expect(spread(group)).toBeLessThan(0.1)
          expect(rows(group)).toBe(1)
          const label = (part(group, 'label') as HTMLElement).getBoundingClientRect()
          const first = itemsOf(group)[0]?.getBoundingClientRect() as DOMRect
          const last = itemsOf(group)[3]?.getBoundingClientRect() as DOMRect
          expect(label.width).toBeGreaterThan(20)
          if (direction === 'rtl') {
            expect(label.left).toBeGreaterThan(first.right)
            expect(first.left).toBeGreaterThan(last.right - 1)
          } else {
            expect(label.right).toBeLessThan(first.left)
            expect(first.right).toBeLessThan(last.left + 1)
          }
        })
      }
    }

    /* A page may clip the label for a phone, as fusion.dev's home page does. */
    test('draws no item in the place of a label a page takes out of the row', async () => {
      const box = await boxed('inline-size: 60rem', markup('layout="even" label-placement="start"'))
      const group = groupIn(box)
      const label = part(group, 'label') as HTMLElement
      label.style.position = 'absolute'
      const track = part(group, 'track') as HTMLElement
      const rule = document.createElement('style')
      rule.textContent = '[part="track"]::before { display: none !important }'
      track.after(rule)
      await settle(group)
      expect(spread(group)).toBeLessThan(0.1)
    })
  })

  describe('an even row with no room', () => {
    test('is the row an unset `layout` draws, at every width', async () => {
      const { boxes, even, own } = await pair()
      const needed = (even as unknown as HTMLElement).getBoundingClientRect().width
      let wrapped = 0
      for (const width of [needed - 2, needed - 20, needed - 60, needed - 120, needed / 2]) {
        for (const box of boxes) {
          box.style.inlineSize = `${width}px`
        }
        await settle(even)
        const was = widths(own)
        for (const [at, one] of widths(even).entries()) {
          expect(Math.abs(one - (was[at] as number))).toBeLessThan(0.1)
        }
        expect(rows(even)).toBe(rows(own))
        wrapped = Math.max(wrapped, rows(even))
        expect(boxes[1]?.scrollWidth).toBeLessThanOrEqual(Math.ceil(width))
      }
      expect(wrapped).toBeGreaterThan(1)
    })

    test('is even again once there is room, in a parent of a width and in one that hugs it', async () => {
      for (const inner of ['', 'display: inline-block', 'display: flex']) {
        const box = await boxed('inline-size: 60rem', `<div style="${inner}">${markup()}</div>`)
        const group = groupIn(box)
        await settle(group)
        expect(spread(group)).toBeLessThan(0.1)
        box.style.inlineSize = '15rem'
        await settle(group)
        expect(spread(group)).toBeGreaterThan(1)
        box.style.inlineSize = '60rem'
        await settle(group)
        expect(spread(group)).toBeLessThan(0.1)
      }
    })

    test('measures again after it is moved to another parent', async () => {
      const box = await boxed(
        'display: grid; gap: 1rem',
        `<div style="inline-size: 60rem">${markup()}</div><div style="inline-size: 15rem"></div>`,
      )
      const group = groupIn(box)
      await settle(group)
      const [wide, narrow] = [...box.children] as [HTMLElement, HTMLElement]
      narrow.append(group as unknown as HTMLElement)
      await settle(group)
      expect(spread(group)).toBeGreaterThan(1)
      narrow.style.inlineSize = '60rem'
      await settle(group)
      expect(spread(group)).toBeLessThan(0.1)
      wide.append(group as unknown as HTMLElement)
      await settle(group)
      expect(spread(group)).toBeLessThan(0.1)
    })

    test('does not hold its parent open', async () => {
      const box = await boxed('display: flex; inline-size: 10rem', `<div>${markup()}</div>`)
      await settle(groupIn(box))
      expect(box.scrollWidth).toBeLessThanOrEqual(160)
    })

    test('raises no resize loop as it falls back and returns', async () => {
      const raised: string[] = []
      const heard = (event: ErrorEvent): void => {
        raised.push(event.message)
      }
      window.addEventListener('error', heard)
      const box = await boxed('inline-size: 60rem')
      for (const width of ['15rem', '60rem', '9rem', '24rem', '60rem']) {
        box.style.inlineSize = width
        await settle(groupIn(box))
      }
      window.removeEventListener('error', heard)
      expect(raised).toEqual([])
    })

    test('measures again when an item takes a longer word', async () => {
      const box = await boxed('inline-size: 22rem')
      const group = groupIn(box)
      await settle(group)
      expect(spread(group)).toBeLessThan(0.1)
      const item = itemsOf(group)[1] as HTMLElement
      item.textContent = 'Everything at once'
      await settle(group)
      expect(spread(group)).toBeGreaterThan(1)
      item.textContent = 'All'
      await settle(group)
      expect(spread(group)).toBeLessThan(0.1)
    })
  })

  test('a column is one width whatever `layout` says', async () => {
    const { even, own } = await pair('orientation="vertical"')
    expect(widths(own)[0]).toBeGreaterThan(0)
    expect(widths(even)).toEqual(widths(own))
    expect(rows(even)).toBe(4)
  })
}
