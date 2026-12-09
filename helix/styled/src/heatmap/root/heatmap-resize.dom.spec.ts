import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, idle, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* Browser only: the loop is the browser's, and happy-dom lays nothing out. */
const run = hasLayout() ? test : (): void => {}

const LOOP = 'ResizeObserver loop'

/* **A resize that toggles a scrollbar does not loop** (round 22). A page that
   answers `helix-resize` by growing brings in a scrollbar, which changes the
   grid's width while the browser is still delivering notices, and the grid
   measured again in the same frame: "ResizeObserver loop completed with
   undelivered notifications". Headless browsers hide scrollbars, so the width
   change a scrollbar makes is made here directly, on the first event. */
describe('a heatmap whose resize toggles a scrollbar', () => {
  run('settles without a resize loop', async () => {
    const loops: string[] = []
    const heard = (event: ErrorEvent): void => {
      if (String(event.message).includes(LOOP)) {
        loops.push(event.message)
      }
    }
    window.addEventListener('error', heard)
    const scroller = document.createElement('div')
    scroller.style.cssText = 'inline-size: 320px; block-size: 160px; overflow: auto'
    const rows = Array.from(
      { length: 60 },
      (_, day) => `<tr><th scope="row">Day ${day + 1}</th><td>${day % 5}</td></tr>`,
    ).join('')
    scroller.innerHTML = `<helix-heatmap for="days" label="Days"><table id="days" data-hidden-visually><tbody>${rows}</tbody></table></helix-heatmap>`
    const heatmap = scroller.firstElementChild as HTMLElement
    let toggled = false
    heatmap.addEventListener('helix-resize', () => {
      if (!toggled) {
        toggled = true
        scroller.style.inlineSize = '256px'
      }
    })
    document.body.append(scroller)
    const frames = async (count: number): Promise<void> => {
      for (let frame = 0; frame < count; frame++) {
        await new Promise((settled) => requestAnimationFrame(settled))
      }
    }
    await frames(10)
    /* Narrower, so the grid shows fewer cells and says so. */
    scroller.style.inlineSize = '240px'
    for (let frame = 0; frame < 30; frame++) {
      await new Promise((settled) => requestAnimationFrame(settled))
    }
    await idle()
    window.removeEventListener('error', heard)
    scroller.remove()
    expect(loops).toEqual([])
  })
})
