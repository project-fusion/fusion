import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Area = HTMLElement & { updateComplete: Promise<unknown> }

/* Where a scroll that reaches the end of the box goes: kept in it on an axis
   it scrolls, and on to the page on an axis it does not. A wheel cannot be
   sent from a spec, so this reads the computed `overscroll-behavior` of each
   axis, which is what the browser decides the chaining from. */
if (hasLayout()) {
  describe('a scroll area keeps a scroll in only on an axis it scrolls', () => {
    const settle = async (host: Area): Promise<void> => {
      await host.updateComplete
      await new Promise((done) => {
        requestAnimationFrame(() => {
          done(undefined)
        })
      })
      await host.updateComplete
    }

    const behavior = (host: Area): { block: string; inline: string } => {
      const style = globalThis.getComputedStyle(part(host, 'viewport') as HTMLElement)
      return {
        block: style.getPropertyValue('overscroll-behavior-block'),
        inline: style.getPropertyValue('overscroll-behavior-inline'),
      }
    }

    test('a wide row with no height of its own lets the wheel reach the page', async () => {
      /* The console's outreach table, measured on December 8, 2026: a scroll
         area around a wide table, which scrolls sideways only, held a vertical
         wheel and the page under the pointer never moved. */
      const host = (await mount(
        `<helix-scroll-area label="Row" style="display:block;inline-size:120px"><div style="display:flex"><span style="flex:0 0 400px">a</span></div></helix-scroll-area>`,
      )) as Area
      await settle(host)
      expect(host.matches(':state(more-inline-end)')).toBe(true)
      expect(behavior(host)).toEqual({ block: 'auto', inline: 'contain' })
    })

    test('a box that scrolls up and down keeps the scroll in, at either end', async () => {
      const body = Array.from({ length: 20 }, (_, at) => `<p>Line ${at}</p>`).join('')
      const host = (await mount(
        `<helix-scroll-area label="Notes" style="display:block;block-size:80px;inline-size:200px">${body}</helix-scroll-area>`,
      )) as Area
      await settle(host)
      expect(behavior(host)).toEqual({ block: 'contain', inline: 'contain' })

      /* At the end, which is where containing matters: the wheel that goes on
         past the last line stays in the box rather than scrolling the page. */
      const view = part(host, 'viewport') as HTMLElement
      view.scrollTop = view.scrollHeight
      view.dispatchEvent(new Event('scroll'))
      await settle(host)
      expect(host.matches(':state(more-block-end)')).toBe(false)
      expect(behavior(host).block).toBe('contain')
    })

    test('a box whose content fits lets the wheel reach the page', async () => {
      const host = (await mount(
        `<helix-scroll-area label="Notes" style="display:block;block-size:200px;inline-size:200px"><p>One line</p></helix-scroll-area>`,
      )) as Area
      await settle(host)
      expect(behavior(host)).toEqual({ block: 'auto', inline: 'contain' })
    })

    test('a horizontal one never keeps a vertical scroll', async () => {
      /* `orientation` takes the block axis away, so there is nothing along it
         to keep a scroll in for, however tall the content. */
      const body = Array.from({ length: 20 }, (_, at) => `<p>Line ${at}</p>`).join('')
      const host = (await mount(
        `<helix-scroll-area label="Row" orientation="horizontal" style="display:block;block-size:80px;inline-size:200px">${body}</helix-scroll-area>`,
      )) as Area
      await settle(host)
      expect(behavior(host).block).toBe('auto')
    })
  })
}
