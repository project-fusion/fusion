import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Item = HTMLElement & { current?: string; updateComplete: Promise<unknown> }

const link = (item: Element): HTMLElement | null =>
  part(item as HTMLElement, 'link') as HTMLElement | null

const click = (target: HTMLElement | null, init: MouseEventInit = {}): MouseEvent => {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  })
  target?.dispatchEvent(event)
  return event
}

describe('a megamenu item', () => {
  test('draws a link to its href, with rel and target where given', async () => {
    const item = await mount(
      '<helix-headless-megamenu-item href="#docs" rel="noopener" target="_blank">Docs</helix-headless-megamenu-item>',
    )
    expect(link(item)?.tagName).toBe('A')
    expect(link(item)?.getAttribute('href')).toBe('#docs')
    expect(link(item)?.getAttribute('rel')).toBe('noopener')
    expect(link(item)?.getAttribute('target')).toBe('_blank')
  })

  test('draws its words with no link where it has no href', async () => {
    const item = await mount('<helix-headless-megamenu-item>Docs</helix-headless-megamenu-item>')
    expect(link(item)?.tagName).toBe('SPAN')
  })

  test('says it is current on its link, and reads a bare current as true', async () => {
    const item = (await mount(
      '<helix-headless-megamenu-item current="page" href="#docs">Docs</helix-headless-megamenu-item>',
    )) as Item
    expect(link(item)?.getAttribute('aria-current')).toBe('page')
    const bare = await mount(
      '<helix-headless-megamenu-item current href="#a">A</helix-headless-megamenu-item>',
    )
    expect(link(bare)?.getAttribute('aria-current')).toBe('true')
    const off = await mount(
      '<helix-headless-megamenu-item current="false" href="#a">A</helix-headless-megamenu-item>',
    )
    expect(link(off)?.hasAttribute('aria-current')).toBe(false)
  })

  test('says which regions hold something', async () => {
    const item = (await mount(
      '<helix-headless-megamenu-item href="#a"><span slot="icon">*</span>A<span slot="description">About A</span></helix-headless-megamenu-item>',
    )) as Item
    await item.updateComplete
    expect(hasState(item, 'has-icon')).toBe(true)
    expect(hasState(item, 'has-description')).toBe(true)
    const plain = (await mount(
      '<helix-headless-megamenu-item href="#a">A</helix-headless-megamenu-item>',
    )) as Item
    await plain.updateComplete
    expect(hasState(plain, 'has-icon')).toBe(false)
    expect(hasState(plain, 'has-description')).toBe(false)
  })

  test('sends helix-before-select with its href on a plain press, and a refusal keeps the browser', async () => {
    const item = await mount(
      '<helix-headless-megamenu-item href="#docs">Docs</helix-headless-megamenu-item>',
    )
    const told: unknown[] = []
    item.addEventListener('helix-before-select', (event) =>
      told.push((event as CustomEvent).detail.value),
    )
    item.addEventListener('helix-select', (event) =>
      told.push(`select ${(event as CustomEvent).detail.value}`),
    )
    expect(click(link(item)).defaultPrevented).toBe(false)
    expect(told).toEqual(['#docs', 'select #docs'])
    item.addEventListener('helix-before-select', (event) => event.preventDefault(), { once: true })
    expect(click(link(item)).defaultPrevented).toBe(true)
  })

  test('sends nothing for a press with a modifier', async () => {
    const item = await mount(
      '<helix-headless-megamenu-item href="#docs">Docs</helix-headless-megamenu-item>',
    )
    const told: unknown[] = []
    item.addEventListener('helix-before-select', () => told.push(true))
    item.addEventListener('click', (event) => event.preventDefault())
    click(link(item), { metaKey: true })
    expect(told).toEqual([])
  })
})
