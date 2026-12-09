import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  hasLayout,
  hasState,
  mount,
  nextFrame,
  part,
  registerDom,
  slotted,
} from '@fusion.dev/helix-testing/dom'

/* A canvas with panels docked over it: the regions, the sheet on a narrow
   stage, F6 between panels, and the space the panels take. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

interface Stage extends HTMLElement {
  insets: { bottom: number; end: number; left: number; right: number; start: number; top: number }
  presentation?: string
  updateComplete: Promise<unknown>
}

const page = async (attributes = ''): Promise<Stage> =>
  (await mount(`<helix-headless-stage ${attributes}>
    <div id="canvas" style="block-size: 100%">canvas</div>
    <helix-headless-stage-panel id="tools" label="Tools" slot="top-start">
      <button>Pan</button>
    </helix-headless-stage-panel>
    <helix-headless-stage-panel id="layers" label="Layers" slot="start">
      <button>Roads</button>
    </helix-headless-stage-panel>
    <helix-headless-stage-panel id="status" label="Status" slot="bottom">Updated</helix-headless-stage-panel>
  </helix-headless-stage>`)) as Stage

/* Browser only: happy-dom lays nothing out, so no panel has a box. */
const run = hasLayout() ? test : (): void => {}

describe('stage', () => {
  test('lays out eight regions in reading order, the canvas between start and end', async () => {
    const stage = await page()
    const order = [
      ...(stage.shadowRoot?.querySelectorAll('[part~="region"], [part="canvas"]') ?? []),
    ].map((one) => one.getAttribute('data-region') ?? 'canvas')
    expect(order).toEqual([
      'top-start',
      'top',
      'top-end',
      'start',
      'canvas',
      'end',
      'bottom-start',
      'bottom',
      'bottom-end',
    ])
  })

  test('the default slot is the canvas, and each panel takes its region', async () => {
    const stage = await page()
    expect(slotted(stage).map((one) => one.id)).toEqual(['canvas'])
    expect(slotted(stage, 'start').map((one) => one.id)).toEqual(['layers'])
    expect(slotted(stage, 'bottom').map((one) => one.id)).toEqual(['status'])
  })

  test('writes no space before it has measured', async () => {
    const stage = await page()
    expect(stage.insets.top).toBe(0)
    expect(part(stage, 'canvas')?.getAttribute('style')).toContain('--stage-inset-top: 0px')
  })

  test('presentation="sheet" moves the lower panels into a sheet, bottom row first', async () => {
    const stage = await page('presentation="sheet"')
    const sheet = part(stage, 'sheet')
    expect(sheet?.localName).toBe('helix-headless-drawer')
    expect([...(sheet?.querySelectorAll('slot') ?? [])].map((one) => one.name)).toEqual([
      'bottom-start',
      'bottom',
      'bottom-end',
      'start',
      'end',
    ])
    expect(part(stage, 'start')?.querySelector('slot')).toBeNull()
    expect(part(stage, 'top-start')?.querySelector('slot')).not.toBeNull()
    expect(hasState(stage, 'sheet')).toBe(true)
  })

  test('docked by default and at a wide width under auto', async () => {
    const stage = await page()
    expect(part(stage, 'sheet')).toBeNull()
    expect(hasState(stage, 'sheet')).toBe(false)
  })

  run('F6 moves from panel to panel and through the canvas, and Shift+F6 back', async () => {
    const stage = await page()
    const press = (shiftKey = false) =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'F6', shiftKey }),
      )
    ;(stage.querySelector('#tools button') as HTMLElement).focus()
    press()
    expect(document.activeElement?.textContent).toBe('Roads')
    press()
    expect(document.activeElement?.id).toBe('canvas')
    press()
    expect(document.activeElement?.id).toBe('status')
    press(true)
    expect(document.activeElement?.id).toBe('canvas')
  })

  run('reports the space the panels take, and sends it', async () => {
    const stage = await page('style="block-size: 400px; inline-size: 800px"')
    const sent = new Promise<CustomEvent>((done) =>
      stage.addEventListener('helix-stage-insets', (event) => done(event as CustomEvent), {
        once: true,
      }),
    )
    await nextFrame()
    const { detail } = await sent
    expect(detail.top).toBeGreaterThan(0)
    expect(detail.start).toBeGreaterThan(0)
    expect(detail.bottom).toBeGreaterThan(0)
    const { corners, ...edges } = detail
    expect(stage.insets).toEqual(edges)
    expect(Object.keys(corners).sort()).toEqual([
      'bottom-end',
      'bottom-start',
      'top-end',
      'top-start',
    ])
  })

  /* A sheet dragged open and let go rests at its open snap, and the canvas
     keeps clear of what it covers there. The Drawer writes where its panel
     rests on the panel's style, which is what the stage watches, and the
     panel is drawn in an update of the Drawer's own, after the stage's: the
     stage looked for it too early and never watched it, so a 390 by 800
     stage kept clear of the 174 pixels the resting sheet covers while the
     open one covered 512. */
  run('keeps clear of the sheet where it comes to rest, open as well as resting', async () => {
    const stage = await page('presentation="sheet" style="block-size: 800px; inline-size: 390px"')
    const panel = (): HTMLElement | null | undefined =>
      part(stage, 'sheet')?.shadowRoot?.querySelector<HTMLElement>('[part~="panel"]')
    for (let frame = 0; frame < 10 && !(stage.insets.bottom > 0); frame += 1) {
      await nextFrame()
    }
    const resting = stage.insets.bottom
    expect(resting).toBeGreaterThan(0)
    const sheet = panel()
    expect(sheet).toBeTruthy()

    /* What the Drawer writes when the sheet snaps fully open: nothing. */
    sheet?.style.removeProperty('--drawer-swipe-y')
    for (let frame = 0; frame < 5 && stage.insets.bottom === resting; frame += 1) {
      await nextFrame()
    }
    expect(stage.insets.bottom).toBeGreaterThan(resting)
    expect(Math.abs(stage.insets.bottom - (sheet?.offsetHeight ?? 0))).toBeLessThanOrEqual(1)
  })
})
