import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Updatable = HTMLElement & { updateComplete: Promise<unknown> }

/* The stylesheet the set adopts, as text. happy-dom resolves no cascade, so
   what can be held here is that a rule exists rather than that it applied. */
const sheet = (tag: string): string => {
  const declared = (customElements.get(tag) as unknown as { styles: unknown }).styles
  return (Array.isArray(declared) ? declared : [declared])
    .flat(Number.POSITIVE_INFINITY)
    .map((one) => String((one as { cssText?: string }).cssText ?? ''))
    .join('\n')
}

const strip = `
  <helix-tabs default-active="one" dismiss-marks="hover" emphasis="subtle" label="Pages">
    <helix-tab dismissible value="one">One</helix-tab>
    <helix-tab dismissible value="two">Two</helix-tab>
  </helix-tabs>`

/** A strip as Hartley's Terminal draws it, for a press target of one size. */
const tight = (target: string): string =>
  `--helix-size-target: ${target}; --tabs-tab-padding-inline: var(--helix-space-xs)`

/** How far the strip's end fades, as the browser resolves it. */
const fade = (row: HTMLElement): string =>
  getComputedStyle(row).getPropertyValue('--_tabs-fade-end').trim()

/** Two frames, which a scroll timeline takes to answer a scroll. */
const frames = (): Promise<unknown> =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))

/* Tabs inside a pane's header: a quiet mark, and close marks that wait to be
   wanted, which a browser's tabs have and Tabs drew neither of. */
describe('a strip of tabs', () => {
  test('emphasis and dismiss-marks reflect, and rest on nothing', async () => {
    const host = (await mount('<helix-tabs label="Pages"></helix-tabs>')) as Updatable & {
      dismissMarks?: string
      emphasis?: string
    }
    expect(host.hasAttribute('emphasis')).toBe(false)
    expect(host.hasAttribute('dismiss-marks')).toBe(false)
    host.emphasis = 'subtle'
    host.dismissMarks = 'hover'
    await host.updateComplete
    expect(host.getAttribute('emphasis')).toBe('subtle')
    expect(host.getAttribute('dismiss-marks')).toBe('hover')
  })

  test('subtle draws the mark as a tint, with no edge or shadow', () => {
    const css = sheet('helix-tabs')
    expect(css).toContain(':host([emphasis="subtle"]:not([marker])) [part="indicator"]')
    expect(css).toContain(
      '--_indicator-color: var(--tabs-indicator-color, var(--helix-color-selected))',
    )
    expect(css).toContain('--_indicator-shadow: none')
    expect(css).toContain(':host([dismiss-marks="hover"]) {--_tabs-dismiss-rest: 0}')
  })

  /* A segmented control across a phone: the strip fills its row and the tabs
     share it, under `width="full"` and not otherwise. */
  test('width="full" fills the row and shares it among the tabs', async () => {
    const host = (await mount('<helix-tabs label="Pages"></helix-tabs>')) as Updatable & {
      width?: string
    }
    expect(host.hasAttribute('width')).toBe(false)
    host.width = 'full'
    await host.updateComplete
    expect(host.getAttribute('width')).toBe('full')
    const css = sheet('helix-tabs').replace(/\s+/g, ' ')
    expect(css).toContain(':host([width="full"]:not([orientation="vertical"])) [part="tabs"]')
    expect(css).toContain(
      ':host([width="full"]:not([orientation="vertical"])) ::slotted(helix-tab)',
    )
    expect(css).toMatch(/::slotted\(helix-tab\) ?\{ ?--_tab-inline-size: ?100%; ?flex: ?1 1 0/)
  })

  if (hasLayout()) {
    test('in a browser, width="full" gives each tab an even share of a segmented row', async () => {
      const host = await mount(`<helix-tabs label="Pages" marker="segmented" width="full"
        style="inline-size: 30rem">
        <helix-tab value="one">One</helix-tab>
        <helix-tab value="two">A longer label</helix-tab>
      </helix-tabs>`)
      await (host as Updatable).updateComplete
      const strip = (part(host, 'tabs') as HTMLElement).getBoundingClientRect()
      const tabs = [...host.querySelectorAll('helix-tab')].map((tab) => tab.getBoundingClientRect())
      expect(Math.round(strip.width)).toBe(Math.round(host.getBoundingClientRect().width))
      expect(Math.abs((tabs[0]?.width ?? 0) - (tabs[1]?.width ?? 0))).toBeLessThan(1)
    })
  }

  test("a tab's text and its close mark follow what the set asks", () => {
    const css = sheet('helix-tab')
    expect(css).toContain('font-size: var(--tabs-tab-font-size, var(--helix-text-control))')
    expect(css).toContain('opacity: var(--_tabs-dismiss-rest, 1)')
  })

  if (hasLayout()) {
    test('only the current tab shows its close mark at rest, and every tab keeps its room', async () => {
      const host = (await mount(strip)) as Updatable
      await host.updateComplete
      const [current, other] = [...host.querySelectorAll('helix-tab')] as HTMLElement[]
      const mark = (tab: HTMLElement) => part(tab, 'dismiss') as HTMLElement
      await new Promise((done) => setTimeout(done, 400))
      expect(getComputedStyle(mark(current as HTMLElement)).opacity).toBe('1')
      expect(getComputedStyle(mark(other as HTMLElement)).opacity).toBe('0')
      expect(mark(other as HTMLElement).getBoundingClientRect().width).toBeGreaterThan(0)
    })
  }

  if (hasLayout()) {
    for (const names of [['l'], ['One', 'l']]) {
      test(`a last tab of ${names.length}, narrower than its press target, makes the strip neither scroll nor fade`, async () => {
        const host = (await mount(`
          <helix-tabs label="Shells" style="--tabs-tab-padding-inline: 0px; inline-size: max-content">
            ${names.map((name) => `<helix-tab value="${name}">${name}</helix-tab>`).join('')}
          </helix-tabs>`)) as Updatable
        await host.updateComplete
        const row = part(host, 'tabs') as HTMLElement
        const last = host.querySelector('helix-tab:last-of-type') as HTMLElement
        expect(last.getBoundingClientRect().width).toBeLessThan(24)
        expect(row.scrollWidth).toBe(row.clientWidth)
        expect(getComputedStyle(row).getPropertyValue('--_tabs-fade-end').trim()).toMatch(/^(0|$)/)
      })
    }

    /* A press box is as wide as the target, which is 24px for a mouse and 44px
       for a finger, and the close mark's starts at the mark. Both passed the
       end of a strip as wide as its tabs. */
    for (const target of ['24px', '44px']) {
      for (const direction of ['ltr', 'rtl']) {
        for (const marker of ['', 'marker="segmented"', 'marker="underlined"']) {
          test(`tabs that fit neither scroll nor fade, for a ${target} target, ${direction} ${marker}`, async () => {
            const region = await mount(`
              <div data-density="sm" dir="${direction}" style="display: flex; gap: 1rem">
                <helix-tabs label="One shell" ${marker} style="${tight(target)}">
                  <helix-tab value="sh">sh</helix-tab>
                </helix-tabs>
                <helix-tabs label="Shells" ${marker} style="${tight(target)}">
                  <helix-tab dismissible value="zsh">zsh</helix-tab>
                  <helix-tab dismissible value="sh">sh</helix-tab>
                </helix-tabs>
              </div>`)
            for (const host of region.querySelectorAll('helix-tabs')) {
              await (host as Updatable).updateComplete
              const row = part(host as HTMLElement, 'tabs') as HTMLElement
              expect(row.scrollWidth).toBe(row.clientWidth)
              expect(fade(row)).toMatch(/^(0|$)/)
            }
          })
        }
      }
    }

    test('a strip narrower than its tabs scrolls to the end of the last one, and fades there', async () => {
      const host = (await mount(`
        <helix-tabs label="Shells" style="${tight('44px')}; inline-size: 6rem">
          ${['zsh', 'node', 'vim', 'sh'].map((name) => `<helix-tab dismissible value="${name}">${name}</helix-tab>`).join('')}
        </helix-tabs>`)) as Updatable
      await host.updateComplete
      const row = part(host, 'tabs') as HTMLElement
      const last = host.querySelector('helix-tab:last-of-type') as HTMLElement
      const past = last.getBoundingClientRect().right - row.getBoundingClientRect().right
      expect(past).toBeGreaterThan(20)
      expect(Math.abs(row.scrollWidth - row.clientWidth - past)).toBeLessThan(1.5)
      if (CSS.supports('animation-timeline: scroll()')) {
        await frames()
        expect(fade(row)).not.toMatch(/^(0|$)/)
        row.scrollLeft = row.scrollWidth
        await frames()
        expect(fade(row)).toMatch(/^(0|$)/)
      }
    })

    /* A strip that fills its row keeps its size as a tab before the last one is
       renamed, and so does the last tab, which only moves. */
    test('the last press box takes the room after its tab, as a tab is renamed, added, and closed', async () => {
      const host = (await mount(`
        <helix-tabs label="Shells" style="${tight('44px')}; inline-size: 12rem">
          <helix-tab dismissible value="a">sh</helix-tab>
          <helix-tab dismissible value="b">sh</helix-tab>
        </helix-tabs>`)) as Updatable
      const row = part(host, 'tabs') as HTMLElement
      const first = host.querySelector('helix-tab') as HTMLElement
      const end = (): DOMRect =>
        (host.querySelector('helix-tab:last-of-type') as HTMLElement).getBoundingClientRect()
      const room = (): number => row.getBoundingClientRect().right - end().right
      /** How far past its end the last tab answers a press. */
      const reach = async (): Promise<number> => {
        await frames()
        expect(row.scrollWidth).toBe(row.clientWidth)
        const { bottom, right, top } = end()
        let past = 0
        while (
          document.elementFromPoint(right + past + 0.5, (top + bottom) / 2) ===
          host.querySelector('helix-tab:last-of-type')
        ) {
          past += 1
        }
        return past
      }
      const whole = await reach()
      expect(whole).toBeGreaterThan(15)
      const width = first.getBoundingClientRect().width + room()
      for (const spare of [whole + 2, 10, 0]) {
        first.style.inlineSize = `${width - spare}px`
        expect(Math.abs((await reach()) - Math.min(spare, whole))).toBeLessThanOrEqual(1)
      }
      first.style.removeProperty('inline-size')
      expect(await reach()).toBe(whole)
      /* A letter at a time, since a name's width differs by system. */
      while (room() >= whole) {
        first.textContent += 'n'
      }
      expect(await reach()).toBeLessThan(whole)
      first.textContent = 'sh'
      expect(await reach()).toBe(whole)
      const added = document.createElement('helix-tab')
      host.append(added)
      await frames()
      while (room() >= whole) {
        added.textContent += 'n'
      }
      expect(await reach()).toBeLessThan(whole)
      added.remove()
      expect(await reach()).toBe(whole)
    })

    /* Only the end of the box made the strip scroll. Its start lies over the tab
       before it, and clipping the tab took that away as well. */
    for (const direction of ['ltr', 'rtl']) {
      test(`the last tab of a tight strip still answers a press before its start, ${direction}`, async () => {
        const region = await mount(`
          <div dir="${direction}">
            <helix-tabs label="Shells" style="${tight('44px')}; inline-size: max-content">
              <helix-tab value="a">a</helix-tab>
              <helix-tab value="b">b</helix-tab>
            </helix-tabs>
          </div>`)
        const row = part(region.querySelector('helix-tabs') as HTMLElement, 'tabs') as HTMLElement
        const last = region.querySelector('helix-tab:last-of-type') as HTMLElement
        await frames()
        const { bottom, left, right, top } = last.getBoundingClientRect()
        const before = direction === 'rtl' ? right + 8 : left - 8
        expect(right - left).toBeLessThan(28)
        expect(document.elementFromPoint(before, (top + bottom) / 2)).toBe(last)
        expect(row.scrollWidth).toBe(row.clientWidth)
      })
    }

    /* With no padding the mark passes the tab's end by the margin it takes back,
       into the track's own inset, and clipping the tab cut the end of its X. */
    test('the last close mark is whole in a segmented strip whose tabs have no padding', async () => {
      const host = (await mount(`
        <helix-tabs label="Shells" marker="segmented" style="--tabs-tab-padding-inline: 0px">
          <helix-tab dismissible value="zsh">zsh</helix-tab>
          <helix-tab dismissible value="sh">sh</helix-tab>
        </helix-tabs>`)) as Updatable
      await frames()
      const last = host.querySelector('helix-tab:last-of-type') as HTMLElement
      const dismiss = part(last, 'dismiss') as HTMLElement
      const mark = dismiss.getBoundingClientRect()
      expect(mark.right).toBeGreaterThan(last.getBoundingClientRect().right + 2)
      const at = last.shadowRoot?.elementFromPoint(mark.right - 1, mark.top + mark.height / 2)
      expect(at?.closest('[part="dismiss"]')).toBe(dismiss)
    })

    /* A preview or an embed drawn at a scale. The room is read from drawn
       boxes and used in the page's own pixels. */
    for (const direction of ['ltr', 'rtl']) {
      for (const scale of [0.95, 1.5]) {
        test(`reads the room after the last tab in a box drawn at ${scale}, ${direction}`, async () => {
          const region = await mount(`
            <div dir="${direction}" style="transform: scale(${scale}); transform-origin: 0 0">
              ${`<helix-tabs label="Shells" style="${tight('44px')}; inline-size: max-content">
                <helix-tab dismissible value="zsh">zsh</helix-tab>
                <helix-tab dismissible value="sh">sh</helix-tab>
              </helix-tabs>`.repeat(3)}
            </div>`)
          const [snug, roomy, hidden] = [
            ...region.querySelectorAll<HTMLElement>('helix-tabs'),
          ] as HTMLElement[] as [HTMLElement, HTMLElement, HTMLElement]
          roomy.style.inlineSize = `${snug.offsetWidth + 60}px`
          hidden.style.display = 'none'
          await frames()
          const read = (host: HTMLElement): number =>
            Number.parseFloat(
              (part(host, 'tabs') as HTMLElement).style.getPropertyValue('--_tabs-last-room'),
            )
          const row = part(snug, 'tabs') as HTMLElement
          expect(row.scrollWidth).toBe(row.clientWidth)
          expect(read(snug)).toBeLessThanOrEqual(1)
          expect(Math.abs(read(roomy) - read(snug) - 60)).toBeLessThanOrEqual(1)
          expect(read(hidden)).toBe(0)
        })
      }
    }

    test('tabs a page lets shrink still shrink to the strip', async () => {
      const host = (await mount(`
        <helix-tabs label="Shells" style="inline-size: 8rem">
          ${['Overview', 'Activity', 'Settings'].map((name) => `<helix-tab style="min-inline-size: 0" value="${name}">${name}</helix-tab>`).join('')}
        </helix-tabs>`)) as Updatable
      await host.updateComplete
      const row = part(host, 'tabs') as HTMLElement
      expect(row.scrollWidth).toBe(row.clientWidth)
      expect(fade(row)).toMatch(/^(0|$)/)
    })

    test("a strip with room to spare keeps the last close mark's whole press target", async () => {
      const host = (await mount(`
        <helix-tabs label="Shells" style="${tight('44px')}; inline-size: 30rem">
          <helix-tab dismissible value="zsh">zsh</helix-tab>
          <helix-tab dismissible value="sh">sh</helix-tab>
        </helix-tabs>`)) as Updatable
      await host.updateComplete
      const last = host.querySelector('helix-tab:last-of-type') as HTMLElement
      const mark = (part(last, 'dismiss') as HTMLElement).getBoundingClientRect()
      const at = document.elementFromPoint(mark.left + 36, mark.top + mark.height / 2)
      expect(mark.left + 36).toBeGreaterThan(last.getBoundingClientRect().right)
      expect(at).toBe(last)
    })
  }
})

/* A page's title can run long, and a tab with one pushed the strip's plus out
   of a pane's header. */
describe("a tab's label", () => {
  test('is a part that shortens with an ellipsis once the tab is capped', () => {
    const css = sheet('helix-tab')
    expect(css).toContain('max-inline-size: var(--tabs-tab-max-inline-size, none)')
    expect(css).toContain('text-overflow: ellipsis')
  })

  if (hasLayout()) {
    test('a capped tab is no wider than its cap, however long its label', async () => {
      const host = (await mount(`
        <helix-tabs label="Pages" style="--tabs-tab-max-inline-size: 8rem">
          <helix-tab value="one">A page whose title runs much longer than any tab should be</helix-tab>
        </helix-tabs>`)) as Updatable
      await host.updateComplete
      const tab = host.querySelector('helix-tab') as HTMLElement
      expect(tab.getBoundingClientRect().width).toBeLessThanOrEqual(128.5)
      const label = part(tab, 'label') as HTMLElement
      expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    })
  }
})

/* The owner asked whether "Contrast" was centered in its tab, October 15, 2026:
   its capitals sat 1.26px above the middle in Chromium and 1.51px in WebKit,
   from the transparent edge along the bottom, a button's own padding, and a
   line box centered in place of the capitals. */
describe("a tab's label, in the middle of its tab", () => {
  const PROBE =
    '<span data-probe style="block-size: 1cap; display: inline-block; inline-size: 0"></span>'

  for (const density of ['sm', 'md', 'lg']) {
    for (const marker of ['', 'segmented', 'underlined']) {
      if (hasLayout()) {
        test(`is centered on its capitals at ${density}${marker ? `, ${marker}` : ''}`, async () => {
          const region = await mount(`
            <div data-density="${density}">
              <helix-tabs label="The audit"${marker ? ` marker="${marker}"` : ''}>
                <helix-tab value="contrast">Contrast${PROBE}</helix-tab>
                <helix-tab value="collisions">Collisions</helix-tab>
              </helix-tabs>
            </div>`)
          const host = region.querySelector('helix-tabs') as Updatable
          await host.updateComplete
          const tab = host.querySelector('helix-tab') as Updatable
          await tab.updateComplete
          await document.fonts.ready
          const box = (part(tab, 'tab') as HTMLElement).getBoundingClientRect()
          const capitals = (
            tab.querySelector('[data-probe]') as HTMLElement
          ).getBoundingClientRect()
          const middle = capitals.bottom - capitals.height / 2
          expect(Math.abs(middle - (box.top + box.height / 2))).toBeLessThan(0.1)
        })
      }
    }
  }
})

/* The keyline rule of December 18, 2026, as Toggle Group draws it: under
   `bleed` the segmented thumb starts 12px before the strip's edge, the track
   that and its inset further out, and the first tab's words land on the edge.
   The thumb's corner is the track's less that inset, so the two nest. */
describe('segmented tabs with `bleed`', () => {
  test('bleed reflects, and rests on nothing', async () => {
    const host = (await mount('<helix-tabs label="Pages"></helix-tabs>')) as Updatable & {
      bleed: boolean
    }
    expect(host.hasAttribute('bleed')).toBe(false)
    host.bleed = true
    await host.updateComplete
    expect(host.hasAttribute('bleed')).toBe(true)
  })

  if (hasLayout()) {
    test('hang the thumb 12px, nest it in the track, and set the first label on the edge', async () => {
      const region = (await mount(
        `<div style="padding: 2rem"><helix-tabs bleed default-active="one" label="Pages" marker="segmented">
          <helix-tab value="one">One</helix-tab>
          <helix-tab value="two">Two</helix-tab>
        </helix-tabs></div>`,
      )) as HTMLElement
      const tabs = region.querySelector('helix-tabs') as Updatable
      await tabs.updateComplete
      await new Promise((resolve) => setTimeout(resolve, 400))
      const edge = tabs.getBoundingClientRect().left
      const track = part(tabs, 'tabs') as HTMLElement
      const thumb = part(tabs, 'indicator') as HTMLElement
      const style = getComputedStyle(track)
      const inset =
        Number.parseFloat(style.borderInlineStartWidth) +
        Number.parseFloat(style.paddingInlineStart)
      expect(edge - thumb.getBoundingClientRect().left).toBeCloseTo(12, 0)
      expect(edge - track.getBoundingClientRect().left).toBeCloseTo(12 + inset, 0)
      expect(Number.parseFloat(style.borderStartStartRadius)).toBeCloseTo(
        Number.parseFloat(getComputedStyle(thumb).borderStartStartRadius) + inset,
        1,
      )
      const range = document.createRange()
      range.selectNodeContents(region.querySelector('helix-tab')?.firstChild as Node)
      expect(range.getBoundingClientRect().left).toBeCloseTo(edge, 0)
    })
  }
})
