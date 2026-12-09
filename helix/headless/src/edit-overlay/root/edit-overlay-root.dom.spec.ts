import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

/* The overlay over three blocks, the middle one chosen with its tools. The
   page owns the blocks, so the specs that move one answer `helix-reorder` as a
   page would: by putting the outlines in the new order. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Updatable = HTMLElement & { updateComplete: Promise<unknown> }

interface Box {
  height: number
  width: number
  x: number
  y: number
}

interface Outline extends Updatable {
  addable: boolean
  movable: boolean
  name: string
  rects: Box[]
  kind?: 'block' | 'field'
  status?: string
  tagEdge: string
  value: string
}

interface Overlay extends Updatable {
  blocks: Outline[]
  insetTop: number
  outlines: Outline[]
}

interface Detail {
  from: number
  key: string
  keys: string[]
  to: number
  value: string
}

const overlays: Overlay[] = []
afterEach(() => {
  for (const one of overlays.splice(0)) {
    one.remove()
  }
})

const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()))

const settle = async (overlay: Overlay): Promise<void> => {
  for (let round = 0; round < 3; round += 1) {
    await overlay.updateComplete
    await Promise.all(overlay.outlines.map((outline) => outline.updateComplete))
    const tools = overlay.querySelector('helix-headless-edit-overlay-tools') as Updatable | null
    await tools?.updateComplete
  }
}

/** Three blocks, set as properties: happy-dom applies no attribute at upgrade. */
const make = async (): Promise<Overlay> => {
  const overlay = (await mount(`<helix-headless-edit-overlay>
    <helix-headless-edit-overlay-outline></helix-headless-edit-overlay-outline>
    <helix-headless-edit-overlay-outline>
      <helix-headless-edit-overlay-tools slot="toolbar"></helix-headless-edit-overlay-tools>
    </helix-headless-edit-overlay-outline>
    <helix-headless-edit-overlay-outline></helix-headless-edit-overlay-outline>
  </helix-headless-edit-overlay>`)) as Overlay
  overlays.push(overlay)
  const [hero, facts, photos] = overlay.outlines as [Outline, Outline, Outline]
  Object.assign(hero, {
    name: 'Hero',
    rects: [{ height: 400, width: 1000, x: 0, y: 0 }],
    value: 'hero',
  })
  Object.assign(facts, {
    addable: true,
    movable: true,
    name: 'Facts',
    rects: [{ height: 200, width: 1000, x: 0, y: 400 }],
    status: 'chosen',
    value: 'facts',
  })
  Object.assign(photos, {
    name: 'Photos',
    rects: [{ height: 300, width: 1000, x: 0, y: 600 }],
    value: 'photos',
  })
  await settle(overlay)
  return overlay
}

const press = (target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    composed: true,
    key,
    ...init,
  })
  target.dispatchEvent(event)
  return event
}

const click = (target: Element): void => {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }))
}

/* Words land a frame after the region does. */
const spoken = async (overlay: Overlay): Promise<string> => {
  await frame()
  await overlay.updateComplete
  return part(overlay, 'live')?.textContent ?? ''
}

/** Answers each move as a page would, by putting the outlines in the new order. */
const follow = (overlay: Overlay): Detail[] => {
  const heard: Detail[] = []
  overlay.addEventListener('helix-reorder', (event) => {
    const detail = (event as CustomEvent<Detail>).detail
    heard.push(detail)
    const byKey = new Map(overlay.blocks.map((block) => [block.value, block]))
    overlay.append(...detail.keys.map((key) => byKey.get(key) as Outline))
  })
  return heard
}

const outline = (overlay: Overlay, value: string): Outline =>
  overlay.blocks.find((block) => block.value === value) as Outline

const tag = (block: Outline): HTMLElement => part(block, 'tag') as HTMLElement

describe('an outline', () => {
  test('draws nothing without a status, and still counts as a block', async () => {
    const overlay = await make()
    const hero = outline(overlay, 'hero')
    expect(part(hero, 'outline')).toBeNull()
    expect(overlay.blocks.map((block) => block.value)).toEqual(['hero', 'facts', 'photos'])
  })

  test('draws one outline around the union of its boxes, as facts on the part', async () => {
    const overlay = await make()
    const hero = outline(overlay, 'hero')
    hero.status = 'hover'
    hero.rects = [
      { height: 40, width: 300, x: 100, y: 10 },
      { height: 40, width: 420, x: 40, y: 50 },
    ]
    await settle(overlay)
    const box = part(hero, 'outline') as HTMLElement
    expect(box.style.getPropertyValue('--edit-overlay-outline-x')).toBe('40px')
    expect(box.style.getPropertyValue('--edit-overlay-outline-y')).toBe('10px')
    expect(box.style.getPropertyValue('--edit-overlay-outline-width')).toBe('420px')
    expect(box.style.getPropertyValue('--edit-overlay-outline-height')).toBe('80px')
    expect(hasState(hero, 'hover')).toBe(true)
  })

  test('a movable block has a grip named for it; another block has a tag a reader does not hear', async () => {
    const overlay = await make()
    const facts = outline(overlay, 'facts')
    expect(tag(facts).localName).toBe('button')
    expect(tag(facts).getAttribute('aria-label')).toBe('Move Facts')
    const hero = outline(overlay, 'hero')
    hero.status = 'hover'
    await settle(overlay)
    expect(tag(hero).getAttribute('aria-hidden')).toBe('true')
    expect(tag(hero).textContent).toBe('Hero')
  })

  test('another person shows their name and color; a proposal says it is proposed', async () => {
    const overlay = await make()
    const hero = outline(overlay, 'hero') as Outline & { color: string; person: string }
    Object.assign(hero, { color: 'rgb(200, 40, 40)', person: 'Ana Reyes', status: 'presence' })
    await settle(overlay)
    expect(tag(hero).textContent).toBe('Ana Reyes')
    expect(
      (part(hero, 'outline') as HTMLElement).style.getPropertyValue(
        '--edit-overlay-outline-person-color',
      ),
    ).toBe('rgb(200, 40, 40)')
    hero.status = 'proposed'
    await settle(overlay)
    expect(tag(hero).textContent).toBe('Hero, proposed')
    expect(hasState(hero, 'proposed')).toBe(true)
  })

  test('an addable block adds after itself, at the next place', async () => {
    const overlay = await make()
    const heard: unknown[] = []
    overlay.addEventListener('helix-block-add', (event) =>
      heard.push((event as CustomEvent).detail),
    )
    click(part(outline(overlay, 'facts'), 'add') as Element)
    expect(heard).toEqual([{ index: 2, value: 'facts' }])
    expect(part(outline(overlay, 'facts'), 'add')?.getAttribute('aria-label')).toBe(
      'Add a block after Facts',
    )
  })

  test('a block tag moves to the bottom edge where the fixed header covers the top', async () => {
    const overlay = await make()
    overlay.insetTop = 450
    await settle(overlay)
    await frame()
    await settle(overlay)
    const facts = outline(overlay, 'facts')
    expect(facts.tagEdge).toBe('bottom')
    expect(hasState(facts, 'tag-bottom')).toBe(true)
    expect(
      (part(facts, 'outline') as HTMLElement).style.getPropertyValue(
        '--edit-overlay-outline-obscured',
      ),
    ).toBe('50px')
  })
})

describe('moving a block', () => {
  test('Alt with Down on its tag moves it a place, asking first, and says where', async () => {
    const overlay = await make()
    const asked: Detail[] = []
    overlay.addEventListener('helix-before-reorder', (event) =>
      asked.push((event as CustomEvent<Detail>).detail),
    )
    const heard = follow(overlay)
    const key = press(tag(outline(overlay, 'facts')), 'ArrowDown', { altKey: true })
    expect(key.defaultPrevented).toBe(true)
    expect(asked.map((one) => one.keys)).toEqual([['hero', 'photos', 'facts']])
    expect(heard.map((one) => one.value)).toEqual(['hero,photos,facts'])
    expect(await spoken(overlay)).toBe('Facts moved to position 3 of 3')
  })

  test('a refused move is said as canceled and leaves the order', async () => {
    const overlay = await make()
    overlay.addEventListener('helix-before-reorder', (event) => event.preventDefault())
    const heard = follow(overlay)
    press(tag(outline(overlay, 'facts')), 'ArrowUp', { altKey: true })
    expect(heard).toEqual([])
    expect(await spoken(overlay)).toBe('Canceled')
  })

  test('a press on the tag picks the block up, the arrows mark the gap, and a second press drops it', async () => {
    const overlay = await make()
    const heard = follow(overlay)
    const grip = tag(outline(overlay, 'facts'))
    click(grip)
    await settle(overlay)
    expect(await spoken(overlay)).toBe('Picked up Facts')
    expect(hasState(overlay, 'moving')).toBe(true)
    expect(hasState(outline(overlay, 'facts'), 'dragging')).toBe(true)
    expect(part(overlay, 'insertion')?.hasAttribute('hidden')).toBe(true)
    press(grip, 'ArrowUp')
    await settle(overlay)
    const line = part(overlay, 'insertion') as HTMLElement
    expect(line.hasAttribute('hidden')).toBe(false)
    expect(line.getAttribute('aria-hidden')).toBe('true')
    /* Before Hero, the first block: its top edge. */
    expect(line.style.getPropertyValue('--edit-overlay-insertion-y')).toBe('0px')
    expect(line.style.getPropertyValue('--edit-overlay-insertion-width')).toBe('1000px')
    click(grip)
    await settle(overlay)
    expect(heard.map((one) => one.keys)).toEqual([['facts', 'hero', 'photos']])
    expect(part(overlay, 'insertion')?.hasAttribute('hidden')).toBe(true)
    expect(hasState(overlay, 'moving')).toBe(false)
  })

  test('the line sits halfway across the gap between two blocks', async () => {
    const overlay = await make()
    outline(overlay, 'hero').rects = [{ height: 380, width: 1000, x: 0, y: 0 }]
    const photos = outline(overlay, 'photos')
    Object.assign(photos, { movable: true, status: 'chosen' })
    await settle(overlay)
    click(tag(photos))
    press(tag(photos), 'ArrowUp')
    await settle(overlay)
    /* Before Facts, which starts at 400, after Hero, which ends at 380. */
    expect(
      (part(overlay, 'insertion') as HTMLElement).style.getPropertyValue(
        '--edit-overlay-insertion-y',
      ),
    ).toBe('390px')
  })
})

describe('the block tools', () => {
  const tools = (overlay: Overlay): Updatable =>
    overlay.querySelector('helix-headless-edit-overlay-tools') as Updatable

  test('are a named toolbar of four tools', async () => {
    const overlay = await make()
    const strip = part(tools(overlay), 'controls') as HTMLElement
    expect(strip.localName).toBe('helix-headless-toolbar')
    expect(strip.getAttribute('label')).toBe('Block tools')
    for (const name of ['move-up', 'move-down', 'duplicate', 'hide']) {
      expect(part(tools(overlay), name)).not.toBeNull()
    }
  })

  test('move the block a place, and are disabled at either end', async () => {
    const overlay = await make()
    const heard = follow(overlay)
    click(part(tools(overlay), 'move-up') as Element)
    await settle(overlay)
    await frame()
    await settle(overlay)
    expect(heard.map((one) => one.keys)).toEqual([['facts', 'hero', 'photos']])
    expect(await spoken(overlay)).toBe('Facts moved to position 1 of 3')
    expect(part(tools(overlay), 'move-up')?.hasAttribute('disabled')).toBe(true)
    expect(part(tools(overlay), 'move-down')?.hasAttribute('disabled')).toBe(false)
  })

  test('send duplicate and hide with the block value', async () => {
    const overlay = await make()
    const heard: string[] = []
    for (const name of ['helix-block-duplicate', 'helix-block-hide']) {
      overlay.addEventListener(name, (event) =>
        heard.push(`${event.type} ${(event as CustomEvent<{ value: string }>).detail.value}`),
      )
    }
    click(part(tools(overlay), 'duplicate') as Element)
    click(part(tools(overlay), 'hide') as Element)
    expect(heard).toEqual(['helix-block-duplicate facts', 'helix-block-hide facts'])
  })

  test('draw only the tools named', async () => {
    const overlay = await make()
    const strip = tools(overlay) as Updatable & { tools: string }
    strip.tools = 'duplicate'
    await strip.updateComplete
    expect(part(strip, 'move-up')).toBeNull()
    expect(part(strip, 'duplicate')).not.toBeNull()
  })
})

describe('boxes measured in a frame', () => {
  test('are moved by the overlay origin, and again when it changes', async () => {
    const overlay = (await make()) as Overlay & { originX: number; originY: number }
    const hero = outline(overlay, 'hero')
    hero.status = 'hover'
    overlay.originX = 240
    overlay.originY = 56
    await settle(overlay)
    const box = part(hero, 'outline') as HTMLElement
    expect(box.style.getPropertyValue('--edit-overlay-outline-x')).toBe('240px')
    expect(box.style.getPropertyValue('--edit-overlay-outline-y')).toBe('56px')
    overlay.originY = 0
    await settle(overlay)
    expect(
      (part(hero, 'outline') as HTMLElement).style.getPropertyValue('--edit-overlay-outline-y'),
    ).toBe('0px')
  })
})
