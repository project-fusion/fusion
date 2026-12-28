import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Cursor = HTMLElement & {
  name: string
  series: number
  updateComplete: Promise<unknown>
  x: number
  y: number
}

describe('cursor', () => {
  test('moves the pointer to its place, in the color its series names', async () => {
    const cursor = (await mount('<helix-cursor></helix-cursor>')) as Cursor
    cursor.x = 120
    cursor.y = 48
    cursor.series = 23
    cursor.name = 'Ada'
    await cursor.updateComplete
    const pointer = part(cursor, 'pointer') as HTMLElement
    expect(pointer.style.getPropertyValue('--_cursor-x')).toBe('120px')
    expect(pointer.style.getPropertyValue('--_cursor-y')).toBe('48px')
    expect(pointer.style.getPropertyValue('--_cursor-series')).toBe('var(--helix-color-series-3)')
    expect(part(cursor, 'label')?.textContent).toBe('Ada')
  })

  test('is nothing to a screen reader, and draws no label without a name', async () => {
    const cursor = (await mount('<helix-cursor></helix-cursor>')) as Cursor
    expect(part(cursor, 'pointer')?.getAttribute('aria-hidden')).toBe('true')
    expect(part(cursor, 'label')).toBe(null)
  })

  test('stands as a caret of the line it is given', async () => {
    const cursor = (await mount(
      '<helix-cursor caret line-height="28" name="Ada"></helix-cursor>',
    )) as Cursor
    expect(part(cursor, 'arrow')).toBe(null)
    expect(part(cursor, 'caret')).not.toBe(null)
    const pointer = cursor.shadowRoot?.querySelector<HTMLElement>('[part~="pointer-caret"]')
    expect(pointer?.style.getPropertyValue('--_cursor-line')).toBe('28px')
  })

  test('folds a rested name, and shows it again when the cursor moves', async () => {
    const cursor = (await mount('<helix-cursor caret name="Ada"></helix-cursor>')) as Cursor
    const folded = () => cursor.shadowRoot?.querySelector('[part~="label-folded"]') !== null
    expect(folded()).toBe(false)
    await new Promise((done) => setTimeout(done, 2100))
    await cursor.updateComplete
    expect(folded()).toBe(true)
    cursor.x = 40
    await cursor.updateComplete
    expect(folded()).toBe(false)
  })

  test('leaves the name up with keep-name, and on an arrow', async () => {
    const kept = (await mount('<helix-cursor caret keep-name name="Ada"></helix-cursor>')) as Cursor
    const arrow = (await mount('<helix-cursor name="Ada"></helix-cursor>')) as Cursor
    await new Promise((done) => setTimeout(done, 2100))
    for (const cursor of [kept, arrow]) {
      await cursor.updateComplete
      expect(cursor.shadowRoot?.querySelector('[part~="label-folded"]')).toBe(null)
      expect(part(cursor, 'label')?.textContent).toBe('Ada')
    }
  })

  const run = hasLayout() ? test : (): void => {}

  run('keeps a caret name inside its box, at the right edge and on the first line', async () => {
    const box = await mount(
      '<div style="position: relative; inline-size: 200px; block-size: 200px; overflow: hidden"><helix-cursor caret line-height="20" name="Grace Hopper" x="190" y="60"></helix-cursor></div>',
    )
    const cursor = box.querySelector('helix-cursor') as Cursor
    await cursor.updateComplete
    const label = cursor.shadowRoot?.querySelector('[part~="label"]') as HTMLElement
    const inside = () => {
      const edge = box.getBoundingClientRect()
      const drawn = label.getBoundingClientRect()
      return drawn.right <= edge.right + 1 && drawn.left >= edge.left - 1 && drawn.top >= edge.top
    }
    cursor.style.setProperty('--cursor-duration', '0ms')
    await new Promise((done) => setTimeout(done, 300))
    expect(inside()).toBe(true)
    expect(label.getAttribute('part')).toBe('label')
    cursor.y = 0
    await cursor.updateComplete
    await cursor.updateComplete
    await new Promise((done) => setTimeout(done, 300))
    expect(label.getAttribute('part')).toContain('label-below')
    expect(inside()).toBe(true)
    ;(box as HTMLElement).style.inlineSize = '150px'
    cursor.x = 120
    await cursor.updateComplete
    ;(box as HTMLElement).style.inlineSize = '125px'
    await new Promise((done) => setTimeout(done, 300))
    expect(inside()).toBe(true)
  })
})
