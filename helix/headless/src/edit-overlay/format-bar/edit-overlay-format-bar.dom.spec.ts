import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Updatable = HTMLElement & { updateComplete: Promise<unknown> }

interface Bar extends Updatable {
  marks: string
  rect: { height: number; width: number; x: number; y: number }[]
  value: string
}

const mounted: Element[] = []
afterEach(() => {
  for (const one of mounted.splice(0)) {
    one.remove()
  }
})

/** A bar in an overlay, set as properties: happy-dom applies no attribute at upgrade. */
const make = async (marks: string, value = ''): Promise<Bar> => {
  const overlay = (await mount(
    '<helix-headless-edit-overlay><helix-headless-edit-overlay-format-bar></helix-headless-edit-overlay-format-bar></helix-headless-edit-overlay>',
  )) as Updatable
  mounted.push(overlay)
  const bar = overlay.querySelector('helix-headless-edit-overlay-format-bar') as Bar
  Object.assign(bar, { marks, rect: [{ height: 20, width: 100, x: 300, y: 300 }], value })
  await bar.updateComplete
  await bar.updateComplete
  return bar
}

const marks = (bar: Bar): HTMLElement[] => [
  ...(bar.shadowRoot?.querySelectorAll<HTMLElement>('[part~="mark"]') ?? []),
]

describe('the format bar', () => {
  test('offers only the marks the field allows, in its own order', async () => {
    const bar = await make('link italic bold')
    expect(marks(bar).map((mark) => mark.getAttribute('label'))).toEqual(['Bold', 'Italic', 'Link'])
    expect((part(bar, 'controls') as HTMLElement).getAttribute('label')).toBe('Format')
  })

  test('draws nothing for a field that allows no marks, or with no selection', async () => {
    const plain = await make('')
    expect(part(plain, 'controls')).toBeNull()
    const unselected = await make('bold')
    unselected.rect = []
    await unselected.updateComplete
    expect(part(unselected, 'controls')).toBeNull()
  })

  test('says which marks the selection carries', async () => {
    const bar = await make('bold italic', 'italic')
    const [bold, italic] = marks(bar) as [HTMLElement, HTMLElement]
    expect(bold.getAttribute('aria-pressed')).toBe('false')
    expect(italic.getAttribute('aria-pressed')).toBe('true')
    expect(italic.getAttribute('part')).toBe('mark mark-pressed')
  })

  test('a press asks first, then presses the mark and sends change', async () => {
    const bar = await make('bold italic', 'italic')
    const heard: string[] = []
    bar.addEventListener('helix-before-change', (event) =>
      heard.push(`before ${(event as CustomEvent<{ value: string }>).detail.value}`),
    )
    bar.addEventListener('change', () => heard.push(`change ${bar.value}`))
    ;(marks(bar)[0] as HTMLElement).click()
    expect(heard).toEqual(['before bold italic', 'change bold italic'])
  })

  test('a refused press leaves the marks', async () => {
    const bar = await make('bold', '')
    bar.addEventListener('helix-before-change', (event) => event.preventDefault())
    ;(marks(bar)[0] as HTMLElement).click()
    expect(bar.value).toBe('')
  })

  test('sits below the selection where there is no room above it', async () => {
    const bar = await make('bold')
    bar.rect = [{ height: 20, width: 100, x: 300, y: 2 }]
    await bar.updateComplete
    await bar.updateComplete
    expect(hasState(bar, 'below')).toBe(true)
    expect(part(bar, 'controls')?.hasAttribute('data-placed')).toBe(true)
  })
})
