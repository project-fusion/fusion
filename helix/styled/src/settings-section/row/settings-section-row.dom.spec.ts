import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Row = Updatable & { description: string; label: string; stacked: boolean }

/* Browser only: happy-dom lays nothing out. */
const geometry = hasLayout() ? test : (): void => {}

const boxOf = (row: HTMLElement, name: string): DOMRect =>
  (part(row, name) as HTMLElement).getBoundingClientRect()

describe('settings section row', () => {
  test('puts its name, its line, and the control in their boxes', async () => {
    const row = (await mount(
      '<helix-settings-section-row label="Mentions" description="In comments."><button>On</button></helix-settings-section-row>',
    )) as Row
    expect(part(row, 'label')?.textContent?.trim()).toBe('Mentions')
    expect(part(row, 'description')?.textContent?.trim()).toBe('In comments.')
    const control = part(row, 'control')?.querySelector('slot') as HTMLSlotElement
    expect(control.assignedElements().map((one) => one.localName)).toEqual(['button'])
  })

  test('draws no empty line where it has no description, and one for a slotted line', async () => {
    const row = (await mount(
      '<helix-settings-section-row label="Mentions"><button>On</button></helix-settings-section-row>',
    )) as Row
    expect(part(row, 'description')?.hasAttribute('hidden')).toBe(true)
    const saved = await mount(
      '<helix-settings-section-row label="Mentions"><span slot="description">Saved</span><button>On</button></helix-settings-section-row>',
    )
    expect(part(saved, 'description')?.hasAttribute('hidden')).toBe(false)
  })

  test('a label in the label slot names the control, and a press on it acts on it', async () => {
    const row = await mount(
      '<helix-settings-section-row><label slot="label" for="row-mentions">Mentions</label><input type="checkbox" id="row-mentions"></helix-settings-section-row>',
    )
    const control = row.querySelector('input') as HTMLInputElement
    expect([...(control.labels ?? [])].map((one) => one.textContent)).toEqual(['Mentions'])
    row.querySelector('label')?.click()
    expect(control.checked).toBe(true)
  })

  geometry('keeps a small control at the end, and moves a wide one under the words', async () => {
    const page = await mount(
      `<div style="inline-size: 300px"><helix-settings-section-row label="Mentions"><i style="display:block;inline-size:40px;block-size:20px"></i></helix-settings-section-row><helix-settings-section-row label="Summary"><i style="display:block;inline-size:200px;block-size:20px"></i></helix-settings-section-row></div>`,
    )
    const [small, wide] = [...page.querySelectorAll('helix-settings-section-row')] as HTMLElement[]
    expect(boxOf(small as HTMLElement, 'control').left).toBeGreaterThan(200)
    expect(Math.round(boxOf(small as HTMLElement, 'control').right)).toBe(
      Math.round(boxOf(small as HTMLElement, 'row').right),
    )
    expect(boxOf(wide as HTMLElement, 'control').top).toBeGreaterThanOrEqual(
      boxOf(wide as HTMLElement, 'text').bottom,
    )
    expect(Math.round(boxOf(wide as HTMLElement, 'control').left)).toBe(
      Math.round(boxOf(wide as HTMLElement, 'text').left),
    )
  })

  geometry('stacked gives the control the whole width under the words', async () => {
    const page = await mount(
      '<div style="inline-size: 600px"><helix-settings-section-row label="Volume" stacked><i style="display:block;block-size:20px"></i></helix-settings-section-row></div>',
    )
    const row = page.querySelector('helix-settings-section-row') as HTMLElement
    expect(Math.round(boxOf(row, 'control').width)).toBe(600)
    expect(boxOf(row, 'control').top).toBeGreaterThanOrEqual(boxOf(row, 'text').bottom)
  })

  geometry('draws a hairline between two rows, midway, and none over the first', async () => {
    const page = await mount(
      '<helix-settings-section heading="Alerts"><helix-settings-section-row label="One"></helix-settings-section-row><helix-settings-section-row label="Two"></helix-settings-section-row></helix-settings-section>',
    )
    const [first, second] = [
      ...page.querySelectorAll('helix-settings-section-row'),
    ] as HTMLElement[]
    const edge = (row: unknown): CSSStyleDeclaration =>
      getComputedStyle(part(row as HTMLElement, 'row') as HTMLElement)
    expect(edge(first).borderTopWidth).toBe('0px')
    expect(edge(second).borderTopWidth).not.toBe('0px')
    const above =
      boxOf(second as HTMLElement, 'row').top - boxOf(first as HTMLElement, 'row').bottom
    expect(Math.round(Number.parseFloat(edge(second).paddingTop))).toBe(Math.round(above))
  })
})
