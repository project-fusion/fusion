import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Stepping = HTMLElement & { showStep(step: number): void; stepNeeded: number }

const FIGURES = ['$1,284,567.89', '99.99%', '48,120']
const WIDTHS = [900, 440, 300, 200, 120]

const stats = FIGURES.map(
  (figure) => `<helix-stat><span slot="label">Label</span>${figure}</helix-stat>`,
).join('')

/** Long enough for the observers to hear a change and for what they do to be heard in turn. */
const settle = async (): Promise<void> => {
  for (let frame = 0; frame < 4; frame += 1) {
    await new Promise((done) => requestAnimationFrame(done))
  }
}

/** The step each figure takes, and the height they come to. */
const read = (host: Element): string => {
  const steps = [...host.querySelectorAll<Stepping>('helix-stat')].map((stat) => stat.stepNeeded)
  return `${steps.join('')} ${Math.round(host.getBoundingClientRect().height)}`
}

/** What a stat's figure is drawn in, which a plain span is given to be measured. */
const FACE = [
  'fontFamily',
  'fontFeatureSettings',
  'fontSize',
  'fontVariantNumeric',
  'fontWeight',
  'letterSpacing',
] as const

/**
 * The step each figure should take: the first whose size fits the stat on one
 * line, from a plain span in the same face. A step written down as a number
 * holds in one font only, and each system draws the figures in its own.
 */
const fitting = (host: Element): string =>
  [...host.querySelectorAll<Stepping>('helix-stat')]
    .map((stat, index) => {
      const value = stat.shadowRoot?.querySelector('[part="value"]') as Element
      const room = stat.clientWidth - Number.parseFloat(getComputedStyle(stat).columnGap)
      const span = document.createElement('span')
      span.textContent = FIGURES[index] as string
      span.style.cssText = 'position: absolute; white-space: nowrap'
      document.body.append(span)
      const shown = stat.stepNeeded
      const widths = [0, 1, 2].map((step) => {
        stat.showStep(step)
        const drawn = getComputedStyle(value)
        for (const name of FACE) {
          span.style[name] = drawn[name]
        }
        return span.getBoundingClientRect().width
      })
      stat.showStep(shown)
      span.remove()
      const first = widths.findIndex((width) => width <= room + 0.5)
      return first === -1 ? 2 : first
    })
    .join('')

const open = async (style: string, inside: string): Promise<HTMLElement> => {
  const host = (await mount(`<div style="${style}">${inside}</div>`)) as HTMLElement
  await document.fonts.ready
  await settle()
  return host
}

/* A figure that stepped down never stepped back up, because a stat that flows
   is as wide as its figure, and a group that grew told no stat. So the layout
   at a width depended on the widths before it. */
describe('a stat group whose stats flow, resized', () => {
  for (const divided of ['', ' divided']) {
    const group = `<helix-stat-group${divided}>${stats}</helix-stat-group>`

    test.skipIf(!hasLayout())(
      `comes to what a fresh load at that width does${divided && ', with rules between'}`,
      async () => {
        const fresh = new Map<number, string>()
        for (const width of WIDTHS) {
          const host = await open(`inline-size: ${width}px`, group)
          fresh.set(width, read(host))
          host.remove()
        }
        // The widths have to disagree, or a group that never measured would pass.
        expect(new Set(fresh.values()).size).toBeGreaterThan(2)

        const host = await open('inline-size: 900px', group)
        for (const width of [120, 900, 200, 440, 120, 300, 200, 900]) {
          host.style.inlineSize = `${width}px`
          await settle()
          expect(`${width}: ${read(host)}`).toBe(`${width}: ${fresh.get(width)}`)
        }
      },
    )
  }

  /* A figure's step changes the width of a parent like these, which the group
     hears, so each pass could have asked for another. */
  for (const [size, columns] of [
    ['fit-content', ''],
    ['min-content', ''],
    ['max-content', ''],
    ['auto', ''],
    ['auto', ' columns="3"'],
  ]) {
    test.skipIf(!hasLayout())(`settles in a parent sized by ${size}${columns}`, async () => {
      const loops: string[] = []
      const hear = (event: ErrorEvent): void => {
        if (event.message.includes('ResizeObserver')) {
          loops.push(event.message)
        }
      }
      window.addEventListener('error', hear)
      try {
        const host = await open(
          'inline-size: 900px',
          `<div style="inline-size: ${size}"><helix-stat-group${columns}>${stats}</helix-stat-group></div>`,
        )
        for (const width of [120, 200, 900, 300, 120, 900]) {
          host.style.inlineSize = `${width}px`
          await settle()
          const after = read(host)
          let changes = 0
          const watch = new MutationObserver((records) => {
            changes += records.length
          })
          for (const stat of host.querySelectorAll('helix-stat')) {
            const value = stat.shadowRoot?.querySelector('[part="value"]') as Element
            watch.observe(value, { attributeFilter: ['style'], attributes: true })
          }
          await settle()
          watch.disconnect()
          expect(`${width}: ${changes} ${read(host)}`).toBe(`${width}: 0 ${after}`)
        }
        expect(loops).toEqual([])
      } finally {
        window.removeEventListener('error', hear)
      }
    })
  }
})

/* These are what a stat came to before the group was changed. */
describe('a stat outside a group', () => {
  test.skipIf(!hasLayout())('steps down in a narrow parent and back up in a wide one', async () => {
    const host = await open('inline-size: 900px', stats)
    const wide = read(host)
    expect(wide).toMatch(/^000 /)
    host.style.inlineSize = '120px'
    await settle()
    const narrow = read(host).split(' ')[0]
    expect(narrow).not.toContain('0')
    expect(narrow).toBe(fitting(host))
    await settle()
    host.style.inlineSize = '900px'
    await settle()
    expect(read(host)).toBe(wide)
  })
})
