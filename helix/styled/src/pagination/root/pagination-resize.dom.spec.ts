import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, idle, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* Browser only: the loop is the browser's, and happy-dom lays nothing out. */
const run = hasLayout() ? test : (): void => {}

/* **A Pagination that folds in a narrow column raises no resize loop** (round
   23). Folding changes the control's own size, and WebKit raised
   "ResizeObserver loop completed with undelivered notifications" when it
   changed inside the observer's delivery, at 280 and 304 wide. */
describe('a pagination in a narrow column', () => {
  run('folds without a resize loop', async () => {
    const loops: string[] = []
    const heard = (event: ErrorEvent): void => {
      if (String(event.message).includes('ResizeObserver loop')) {
        loops.push(event.message)
      }
    }
    window.addEventListener('error', heard)
    const column = document.createElement('div')
    column.style.inlineSize = '280px'
    column.innerHTML = '<helix-pagination label="Results" pages="12" page="4"></helix-pagination>'
    document.body.append(column)
    for (let frame = 0; frame < 20; frame++) {
      await new Promise((settled) => requestAnimationFrame(settled))
    }
    await idle()
    const folded = column
      .querySelector('helix-pagination')
      ?.shadowRoot?.querySelector('[part="status"]')
    window.removeEventListener('error', heard)
    column.remove()
    expect(loops).toEqual([])
    expect(folded).toBeTruthy()
  })
})
