import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, registerDom, settled } from '@fusion.dev/helix-testing/dom'
import canvas from '../.examples/canvas.html' with { type: 'text' }
import graph from '../.examples/graph.html' with { type: 'text' }
import map from '../.examples/map.html' with { type: 'text' }
import preview from '../.examples/preview.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../canvas/index.js')
  await import('../../graph/index.js')
  await import('../../map/index.js')
  await import('../../tag/index.js')
  await import('../../text/index.js')
})

/* Browser only: the stage measures laid-out panels. */
const run = hasLayout() ? test : (): void => {}

interface Stage extends HTMLElement {
  insets: { bottom: number; start: number; top: number }
}

describe('the preview example', () => {
  run('the tools take the top, the layers the start, and the status line the foot', async () => {
    await example(preview)
    await idle()
    const stage = document.querySelector('helix-stage') as Stage
    expect(stage.insets.top).toBeGreaterThan(0)
    expect(stage.insets.start).toBeGreaterThan(0)
    expect(stage.insets.bottom).toBeGreaterThan(0)
  })
})

/** A box on screen, for the overlap checks. */
type Box = { bottom: number; left: number; right: number; top: number }

const overlap = (one: Box, other: Box): boolean =>
  one.left < other.right &&
  other.left < one.right &&
  one.top < other.bottom &&
  other.top < one.bottom

/** Every panel the stage draws, in a region or in the sheet. */
const panelBoxes = (stage: HTMLElement): Box[] => {
  const sheet = stage.shadowRoot
    ?.querySelector('[part="sheet"]')
    ?.shadowRoot?.querySelector('[part~="panel"]')
  const inSheet = new Set(
    [...(stage.shadowRoot?.querySelectorAll('[part="sheet"] slot') ?? [])].flatMap((slot) =>
      (slot as HTMLSlotElement).assignedElements(),
    ),
  )
  return [
    ...[...stage.querySelectorAll('helix-stage-panel')]
      .filter((panel) => !inSheet.has(panel))
      .map((panel) => panel.getBoundingClientRect()),
    ...(sheet ? [sheet.getBoundingClientRect()] : []),
  ].filter((box) => box.width > 0 && box.height > 0)
}

/** The map's controls and its credit, once their moves have finished. */
const chromeBoxes = async (frame: HTMLElement): Promise<Box[]> => {
  const parts = [
    ...(frame.shadowRoot?.querySelectorAll('[part="controls"], [part="attribution"]') ?? []),
  ]
  for (const part of parts) {
    await settled(part)
  }
  return parts.map((part) => part.getBoundingClientRect()).filter((box) => box.width > 0)
}

/** Lays the stage out at a width and a direction, and waits for it to measure and move. */
const layOut = async (stage: HTMLElement, width: number, dir: 'ltr' | 'rtl'): Promise<void> => {
  stage.style.inlineSize = `${width}px`
  stage.style.blockSize = '640px'
  stage.setAttribute('dir', dir)
  for (let turn = 0; turn < 4; turn += 1) {
    await idle()
  }
}

describe('the map example', () => {
  run("keeps the map's buttons in their own corner, which no panel takes", async () => {
    await example(map)
    await idle()
    const stage = document.querySelector('helix-stage') as Stage
    const controls = document
      .querySelector('helix-map')
      ?.shadowRoot?.querySelector('[part="controls"]')
      ?.getBoundingClientRect()
    const from = (controls?.top ?? 0) - stage.getBoundingClientRect().top
    expect(stage.insets.top).toBeGreaterThan(0)
    expect(from).toBeGreaterThan(0)
    expect(from).toBeLessThan(stage.insets.top)
  })

  for (const width of [1440, 768, 390, 375]) {
    for (const dir of ['ltr', 'rtl'] as const) {
      run(`no control or credit lies over a panel at ${width} pixels, ${dir}`, async () => {
        await example(map)
        const stage = document.querySelector('helix-stage') as HTMLElement
        await layOut(stage, width, dir)
        const frame = stage.querySelector('helix-map') as HTMLElement
        const panels = panelBoxes(stage)
        for (const chrome of await chromeBoxes(frame)) {
          for (const panel of panels) {
            expect(overlap(chrome, panel)).toBe(false)
          }
        }
      })
    }
  }

  for (const corner of ['top-start', 'top-end', 'bottom-start', 'bottom-end'] as const) {
    run(`buttons in the ${corner} corner lie over no panel`, async () => {
      await example(map)
      const stage = document.querySelector('helix-stage') as HTMLElement
      const frame = stage.querySelector('helix-map') as HTMLElement
      frame.setAttribute('controls-placement', corner)
      await layOut(stage, 1024, 'ltr')
      const panels = panelBoxes(stage)
      for (const chrome of await chromeBoxes(frame)) {
        for (const panel of panels) {
          expect(overlap(chrome, panel)).toBe(false)
        }
      }
    })
  }

  run('a panel that grows moves the buttons it reaches, and shrinking puts them back', async () => {
    await example(map)
    const stage = document.querySelector('helix-stage') as HTMLElement & {
      cornerInsets: Record<string, { block: number; inline: number }>
    }
    const frame = stage.querySelector('helix-map') as HTMLElement
    await layOut(stage, 1024, 'ltr')
    const status = stage.querySelector('helix-stage-panel[slot="bottom"]') as HTMLElement
    const before = stage.cornerInsets['bottom-end']
    status.style.setProperty('--stage-panel-inline-size', '980px')
    await layOut(stage, 1024, 'ltr')
    expect(stage.cornerInsets['bottom-end']?.block).toBeGreaterThan(0)
    for (const chrome of await chromeBoxes(frame)) {
      expect(overlap(chrome, status.getBoundingClientRect())).toBe(false)
    }
    status.style.removeProperty('--stage-panel-inline-size')
    await layOut(stage, 1024, 'ltr')
    expect(stage.cornerInsets['bottom-end']).toEqual(before)
  })

  run('hands the map a safe area held to half of each axis, and sends the corners', async () => {
    await example(map)
    const stage = document.querySelector('helix-stage') as HTMLElement
    const sent: { corners?: unknown }[] = []
    stage.addEventListener('helix-stage-insets', (event) => {
      sent.push((event as CustomEvent).detail)
    })
    await layOut(stage, 1024, 'ltr')
    const frame = stage.querySelector('helix-map') as HTMLElement & {
      safeArea: { bottom: number; left: number; right: number; top: number } | null
    }
    expect(frame.safeArea?.left).toBeGreaterThan(0)
    expect((frame.safeArea?.top ?? 0) + (frame.safeArea?.bottom ?? 0)).toBeLessThanOrEqual(320)
    expect((frame.safeArea?.left ?? 0) + (frame.safeArea?.right ?? 0)).toBeLessThanOrEqual(512)
    expect(sent.at(-1)?.corners).toBeDefined()
  })
})

/** The rows of a Graph's notes, by name, in the order drawn. */
const noteNames = (notes: Element): string[] =>
  [...(notes.shadowRoot?.querySelectorAll('[part~="note-name"]') ?? [])].map(
    (name) => name.textContent ?? '',
  )

describe('the graph example', () => {
  for (const width of [1440, 390]) {
    run(`a press on a note selects it at ${width} pixels, and the list alone scrolls`, async () => {
      await example(graph)
      const stage = document.querySelector('helix-stage') as HTMLElement
      await layOut(stage, width, 'ltr')
      const notes = stage.querySelector('helix-graph-notes') as HTMLElement
      const frame = stage.querySelector('helix-graph') as HTMLElement & { active: string }
      expect(noteNames(notes)[0]).toBe('Roadmap')
      expect(frame.shadowRoot?.querySelector('[part="list"]')).toBeNull()
      const row = [
        ...(notes.shadowRoot?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
      ].find((option) => option.textContent?.includes('Pricing'))
      row?.click()
      await idle()
      expect(frame.active).toBe('pricing')
      const surface = stage
        .querySelector('helix-stage-panel[slot="end"]')
        ?.shadowRoot?.querySelector('[part="surface"]') as HTMLElement
      expect(surface.scrollHeight).toBeLessThanOrEqual(surface.clientHeight + 1)
      const list = notes.shadowRoot?.querySelector('[part="list"]') as HTMLElement
      expect(list.clientHeight).toBeGreaterThan(80)
      /* Down to the panel's foot, with no band under it. */
      const foot = surface.getBoundingClientRect().top + surface.clientTop + surface.clientHeight
      expect(Math.abs(list.getBoundingClientRect().bottom - foot)).toBeLessThan(2)
      expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
    })
  }

  run('F6 from the search field goes on to the next stop', async () => {
    await example(graph)
    const stage = document.querySelector('helix-stage') as HTMLElement
    await layOut(stage, 1440, 'ltr')
    const notes = stage.querySelector('helix-graph-notes') as HTMLElement
    const field = notes.shadowRoot?.querySelector('[part="search-field"]') as HTMLElement
    field.focus()
    expect(document.activeElement).toBe(notes)
    field.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: 'F6' }),
    )
    expect(document.activeElement).not.toBe(notes)
  })
})

describe('the canvas example', () => {
  for (const width of [1440, 390]) {
    run(`the minimap lies over no panel and no button at ${width} pixels`, async () => {
      await example(canvas)
      const stage = document.querySelector('helix-stage') as HTMLElement
      await layOut(stage, width, 'ltr')
      const minimap = stage.querySelector('helix-canvas-minimap') as HTMLElement
      const box = minimap.getBoundingClientRect()
      expect(box.width).toBeGreaterThan(0)
      const controls = stage
        .querySelector('helix-canvas')
        ?.shadowRoot?.querySelector('[part="controls"]') as HTMLElement
      await settled(controls)
      for (const other of [...panelBoxes(stage), controls.getBoundingClientRect()]) {
        expect(overlap(box, other)).toBe(false)
      }
    })
  }

  run('F6 passes over the minimap', async () => {
    await example(canvas)
    const stage = document.querySelector('helix-stage') as HTMLElement
    await layOut(stage, 1440, 'ltr')
    const card = stage.querySelector('helix-canvas-node[name="plan"]') as HTMLElement
    card.shadowRoot?.querySelector<HTMLElement>('[part~="node"]')?.focus()
    expect(document.activeElement).toBe(card)
    const reached: (string | null | undefined)[] = []
    for (let press = 0; press < 3; press += 1) {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key: 'F6',
        }),
      )
      reached.push(
        document.activeElement?.getAttribute('label') ?? document.activeElement?.localName,
      )
    }
    expect(reached).toEqual(['Key', 'Release plan', 'helix-canvas-node'])
  })
})

describe('a map outside any stage', () => {
  run('moves its buttons by the edge figures a page sets by hand', async () => {
    await example(map)
    const frame = document.querySelector('helix-map') as HTMLElement
    document.body.append(frame)
    document.querySelector('helix-stage')?.remove()
    frame.style.setProperty('--viewport-inset-top', '50px')
    frame.style.setProperty('--viewport-inset-end', '30px')
    await idle()
    const controls = frame.shadowRoot?.querySelector('[part="controls"]') as HTMLElement
    await settled(controls)
    const style = getComputedStyle(controls)
    expect(style.marginBlockStart).toBe('50px')
    expect(style.marginInlineEnd).toBe('30px')
  })
})
