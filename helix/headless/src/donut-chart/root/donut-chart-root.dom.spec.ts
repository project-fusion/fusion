import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  currentReading,
  internalsOf,
  mount,
  part,
  registerDom,
} from '@fusion.dev/helix-testing/dom'

/** How long the readout waits for the keys to rest, read from core once the DOM is up. */
let speakAfter = 0

/** Waits for the keys to rest, which is when the readout says the reading. */
const rested = async (host: Element): Promise<void> => {
  await new Promise((done) => setTimeout(done, speakAfter))
  await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
}

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  speakAfter = (await import('@fusion.dev/helix-core')).SPEAK_AFTER
})

/* The radius follows the thickness so the outer edge always lands at 40, so a
   ring of the resting thickness is drawn at `40 - 16 / 2`. Written out rather
   than imported, because a spec that derives its expectation the same way the
   code does asserts only that the code agrees with itself. */
const CIRCUMFERENCE = 2 * Math.PI * 32

/* The seam each slice leaves between it and the next, along the ring. */
const SEAM = 0.8

const TRAFFIC = `<table id="traffic">
  <caption>Sessions by source</caption>
  <thead><tr><th scope="col">Source</th><th scope="col">Share</th></tr></thead>
  <tbody>
    <tr><th scope="row">Direct</th><td data-value="50">50</td></tr>
    <tr><th scope="row">Search</th><td data-value="30">30</td></tr>
    <tr><th scope="row">Social</th><td data-value="20">20</td></tr>
  </tbody>
</table>`

const NEGATIVE = `<table id="negative">
  <thead><tr><th scope="col">Source</th><th scope="col">Share</th></tr></thead>
  <tbody>
    <tr><th scope="row">Direct</th><td data-value="75">75</td></tr>
    <tr><th scope="row">Refunds</th><td data-value="-10">-10</td></tr>
    <tr><th scope="row">Search</th><td data-value="25">25</td></tr>
  </tbody>
</table>`

const chart = async (table: string, attributes = ''): Promise<HTMLElement> => {
  await mount(
    `<div>${table}<helix-headless-donut-chart ${attributes}></helix-headless-donut-chart></div>`,
  )
  const host = document.querySelector('helix-headless-donut-chart') as HTMLElement & {
    updateComplete: Promise<unknown>
  }
  await host.updateComplete
  return host
}

const segments = (host: HTMLElement): Element[] => [
  ...(host.shadowRoot?.querySelectorAll('[part~="segment"]') ?? []),
]

/** The drawn length of a slice, which is the first number of its dash. */
const drawn = (one: Element | undefined): number =>
  Number(one?.getAttribute('stroke-dasharray')?.split(' ')[0] ?? 0)

describe('donut chart', () => {
  test('reads the table it names and draws one slice per row', async () => {
    expect(segments(await chart(TRAFFIC, 'for="traffic"'))).toHaveLength(3)
  })

  test('each slice takes its share of the circumference, less a seam', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    const [a, b, c] = segments(host)
    expect(drawn(a)).toBeCloseTo(CIRCUMFERENCE * 0.5 - SEAM, 2)
    expect(drawn(b)).toBeCloseTo(CIRCUMFERENCE * 0.3 - SEAM, 2)
    expect(drawn(c)).toBeCloseTo(CIRCUMFERENCE * 0.2 - SEAM, 2)
  })

  test('the slices and their seams close the ring exactly, with nothing lost to rounding', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    const total = segments(host).reduce((sum, one) => sum + drawn(one), 0)
    expect(total + SEAM * 3).toBeCloseTo(CIRCUMFERENCE, 6)
  })

  test('each slice begins where the last one ended', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    const offsets = segments(host).map((one) =>
      Math.abs(Number(one.getAttribute('stroke-dashoffset'))),
    )
    expect(offsets[0]).toBeCloseTo(SEAM / 2, 6)
    expect(offsets[1]).toBeCloseTo(CIRCUMFERENCE * 0.5 + SEAM / 2, 2)
    expect(offsets[2]).toBeCloseTo(CIRCUMFERENCE * 0.8 + SEAM / 2, 2)
  })

  test('drops a negative row rather than drawing it backwards', async () => {
    /* A share of a whole cannot be less than nothing. An arc for a negative
       either runs backwards over its neighbors or vanishes, and the total it
       was counted in is wrong either way. The remaining two are 75 and 25 of a
       hundred, not of ninety. */
    const host = await chart(NEGATIVE, 'for="negative"')
    const drawnLengths = segments(host).map(drawn)
    expect(drawnLengths[0]).toBeCloseTo(CIRCUMFERENCE * 0.75 - SEAM, 2)
    expect(drawnLengths[1]).toBe(0)
    expect(drawnLengths[2]).toBeCloseTo(CIRCUMFERENCE * 0.25 - SEAM, 2)
  })

  test('takes the palette in order, so a legend beside it agrees', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    expect(segments(host).map((one) => one.getAttribute('data-series'))).toEqual(['1', '2', '3'])
  })

  test('draws a track under the slices, so a partial ring is still a ring', async () => {
    expect(part(await chart(TRAFFIC, 'for="traffic"'), 'track')).not.toBeNull()
  })

  test('keeps its aspect ratio, alone among the charts', async () => {
    /* The others stretch to their box and rescue the stroke with
       `vector-effect`, which rescues strokes and not geometry. A ring drawn that
       way is an ellipse. */
    const host = await chart(TRAFFIC, 'for="traffic"')
    const svg = host.shadowRoot?.querySelector('svg')
    expect(svg?.getAttribute('preserveAspectRatio')).toBeNull()
    expect(svg?.getAttribute('viewBox')).toBe('0 0 100 100')
  })

  test('the drawing is hidden, because the table it read is the readable one', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    expect(host.shadowRoot?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  /* The plot was hidden whole, and the middle with it: a total slotted there,
     which the table does not hold, reached no screen reader. */
  test('and the middle is not, since a total there is not in the table', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    const center = part(host, 'center')
    expect(center?.closest('[aria-hidden="true"]')).toBeNull()
  })

  test('the summary names the chart and gives each slice its share', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    expect(part(host, 'summary')?.textContent?.trim()).toBe(
      'Sessions by source: Direct 50%, Search 30%, Social 20%.',
    )
  })

  /* **No `title` on the plot, and so nothing here asserting one.** On an element
     that is `aria-hidden="true"` a `title` is a mouse tooltip and not an
     accessible name, so no assistive technology ever hears it, and the table it
     was drawn from is the readable form by design.

     What the caption fallback does is asserted in
     `mixin-chart-source.dom.spec.ts`, where the one implementation lives rather
     than in each family. */

  test('a whole of nothing draws no slices rather than dividing by zero', async () => {
    const empty = `<table id="empty">
      <thead><tr><th scope="col">Source</th><th scope="col">Share</th></tr></thead>
      <tbody><tr><th scope="row">None</th><td data-value="0">0</td></tr></tbody>
    </table>`
    expect(segments(await chart(empty, 'for="empty"'))).toHaveLength(0)
  })

  test('the middle takes whatever is slotted into it', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    expect(part(host, 'center')?.querySelector('slot')).not.toBeNull()
  })
})

describe('donut chart tooltip', () => {
  const hover = async (host: HTMLElement, index: number): Promise<void> => {
    segments(host)[index]?.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
  }

  test('a slice says which reading it is, rather than x deciding', async () => {
    /* The donut turns the pointer controller's tracking off. Its slices are
       real elements at every angle, and x alone would give the same reading for
       three o'clock and nine o'clock, which are opposite sides of the ring. */
    const host = await chart(TRAFFIC, 'for="traffic"')
    await hover(host, 1)
    /* Queried in the chart's own shadow root rather than through `part="surface"`.
       The bubble is `Tooltip`'s now and reaches a consumer through `exportparts`;
       what the chart still owns is the content it slots into it. */
    expect(host.shadowRoot?.querySelector('[part="tooltip-label"]')?.textContent).toBe('Search')
  })

  /* A touch has no hover: heard, it opened the bubble under the finger and
     left it there after the finger lifted, which the other charts never do. */
  test('a touch does not open it', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    segments(host)[1]?.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }))
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    expect(host.shadowRoot?.querySelector('[part="tooltip-label"]')).toBeNull()
  })

  test('nothing is shown until a pointer is on a slice', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    expect(host.shadowRoot?.querySelector('helix-headless-tooltip')).toBeNull()
  })

  /* **A ring's series are its rows and not its columns.** The bubble is about
     one slice, so its cells belong to that slice's color. Keyed by column every
     slice's bubble came out series one, the first slice's own, beside a ring
     painting the third slice something else, which is the fault the dot exists
     to prevent. */
  test('the reading wears the color of the slice it is about', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    await hover(host, 2)
    const cell = host.shadowRoot?.querySelector('[part="tooltip-cell"]')
    expect(cell?.getAttribute('data-series')).toBe('3')
    await hover(host, 0)
    expect(
      host.shadowRoot?.querySelector('[part="tooltip-cell"]')?.getAttribute('data-series'),
    ).toBe('1')
  })

  test('the slice under the pointer is marked, so the ring says which one too', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    await hover(host, 2)
    expect(segments(host).map((one) => one.hasAttribute('data-active'))).toEqual([
      false,
      false,
      true,
    ])
  })

  test('and it is a part of its own, so a stylesheet outside can thicken it too', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    await hover(host, 2)
    expect(segments(host).map((one) => one.getAttribute('part'))).toEqual([
      'segment',
      'segment',
      'segment segment-active',
    ])
    await hover(host, 0)
    expect(segments(host).map((one) => one.getAttribute('part'))).toEqual([
      'segment segment-active',
      'segment',
      'segment',
    ])
  })
})

describe('donut chart hole', () => {
  const radius = (host: HTMLElement): number => Number(segments(host)[0]?.getAttribute('r') ?? 0)

  test('the outer edge holds at 40 whatever the thickness, so nothing clips', async () => {
    /* A fixed `r=40` with the stroke astride it grows outward as well as
       inward, so a thickness past 20 crosses the view box and is cut with
       nothing to say so. Derived, `r + thickness / 2` is 40 for every value. */
    for (const [hole, thickness] of [
      ['small', 26],
      ['', 16],
      ['large', 8],
      ['none', 40],
    ] as const) {
      const host = await chart(TRAFFIC, `for="traffic" ${hole ? `hole="${hole}"` : ''}`)
      expect(radius(host) + thickness / 2).toBeCloseTo(40, 6)
    }
  })

  test('`none` closes the hole entirely, which is a pie', async () => {
    const host = await chart(TRAFFIC, 'for="traffic" hole="none"')
    /* Inner edge at the center: `r - thickness / 2` is zero, which solves to
       `r = EDGE / 2` and not to `r = 0`. A radius of zero draws nothing. */
    expect(radius(host)).toBeCloseTo(20, 6)
    expect(radius(host) - 40 / 2).toBeCloseTo(0, 6)
  })

  test('a pie renders no middle, since there is nowhere to slot anything', async () => {
    /* A slot nobody can see is worse than one that is not there: a consumer
       fills it and nothing happens. */
    expect(part(await chart(TRAFFIC, 'for="traffic" hole="none"'), 'center')).toBeNull()
    expect(part(await chart(TRAFFIC, 'for="traffic"'), 'center')).not.toBeNull()
  })

  test('the dash follows the radius, so the slices still close the ring', async () => {
    const host = await chart(TRAFFIC, 'for="traffic" hole="large"')
    const total = segments(host).reduce((sum, one) => sum + drawn(one), 0)
    expect(total + SEAM * 3).toBeCloseTo(2 * Math.PI * radius(host), 6)
  })
})

/* `sweep` shipped publicly in `arc.html` and was asserted on neither tier, so
   the three things it changes were each held up only by the example rendering.
   They are the three the property's own docblock names. */
describe('donut chart sweep', () => {
  const frame = (host: HTMLElement): string | null | undefined =>
    host.shadowRoot?.querySelector('svg')?.getAttribute('viewBox')

  test('spreads the same shares over half the circle', async () => {
    const host = await chart(TRAFFIC, 'for="traffic" sweep="half"')
    const [a, b, c] = segments(host)
    expect(drawn(a)).toBeCloseTo(CIRCUMFERENCE * 0.5 * 0.5 - SEAM, 2)
    expect(drawn(b)).toBeCloseTo(CIRCUMFERENCE * 0.3 * 0.5 - SEAM, 2)
    expect(drawn(c)).toBeCloseTo(CIRCUMFERENCE * 0.2 * 0.5 - SEAM, 2)
  })

  test('the track is half a ring too, so the shares sit on something', async () => {
    /* A full track under a half arc is the quiet version of this going wrong:
       the drawing reads as a ring three quarters empty rather than as an arc. */
    const host = await chart(TRAFFIC, 'for="traffic" sweep="half"')
    const track = host.shadowRoot?.querySelector('[part="track"]')
    const length = Number(track?.getAttribute('stroke-dasharray')?.split(' ')[0] ?? 0)
    expect(length).toBeCloseTo(CIRCUMFERENCE * 0.5, 6)
  })

  test('the box is cropped to what is drawn, or a quarter of it is empty', async () => {
    /* Down from the top of the ring to the center line, plus the half stroke
       the flat ends hang below it: 40 of radius and 8 of the resting 16. */
    expect(frame(await chart(TRAFFIC, 'for="traffic" sweep="half"'))).toBe('0 10 100 48')
    expect(frame(await chart(TRAFFIC, 'for="traffic" sweep="half" hole="large"'))).toBe(
      '0 10 100 44',
    )
    expect(frame(await chart(TRAFFIC, 'for="traffic"'))).toBe('0 0 100 100')
  })

  test('a half ring turns on a right-to-left page and a whole one does not', async () => {
    /* `core` flips a drawing marked `data-mirror` there. A half ring is read
       across, so its first slice belongs where a line of text starts; a whole
       ring's bearing is a clock's, and a clock does not run backwards in Arabic
       or Hebrew. */
    const half = await chart(TRAFFIC, 'for="traffic" sweep="half"')
    expect(half.shadowRoot?.querySelector('svg')?.hasAttribute('data-mirror')).toBe(true)
    const whole = await chart(TRAFFIC, 'for="traffic"')
    expect(whole.shadowRoot?.querySelector('svg')?.hasAttribute('data-mirror')).toBe(false)
  })
})

/* A row that does not parse has no slice. The tooltip counted slices against
   the table's rows, so every slice after it named the row before its own. */
describe('a row that does not parse', () => {
  const GAP = `<table id="gap">
    <tbody>
      <tr><th>Direct</th><td>40</td></tr>
      <tr><th>Email</th><td>n/a</td></tr>
      <tr><th>Search</th><td>30</td></tr>
      <tr><th>Social</th><td>30</td></tr>
    </tbody>
  </table>`

  test('leaves each later slice naming its own row in the tooltip', async () => {
    const host = (await chart(GAP, 'for="gap"')) as HTMLElement & {
      pointer: { set: (at: number) => void }
      updateComplete: Promise<unknown>
    }
    expect(segments(host)).toHaveLength(3)
    const named: (string | null | undefined)[] = []
    for (const at of [0, 1, 2]) {
      host.pointer.set(at)
      await host.updateComplete
      named.push(host.shadowRoot?.querySelector('[part="tooltip-label"]')?.textContent)
    }
    expect(named).toEqual(['Direct', 'Search', 'Social'])
  })
})

describe('reading by key', () => {
  /* A ring has one series, so every arrow walks the slices. */
  test('every arrow moves from slice to slice, and the readout says it', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    const plot = part(host, 'plot')
    expect([plot?.getAttribute('role'), plot?.getAttribute('aria-label')]).toEqual([
      'application',
      'Sessions by source',
    ])
    for (const key of ['ArrowDown', 'ArrowDown']) {
      plot?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
    }
    await (host as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    await rested(host)
    expect(currentReading(host)).toBe('Search: Share 30 (30%) (2 of 3)')
    expect(segments(host).map((one) => one.getAttribute('part'))).toEqual([
      'segment',
      'segment segment-active',
      'segment',
    ])
  })
})

/* Labels on slices, which every peer charting library draws and this one did
   not: the shares were in the summary and the tooltip only. */
describe('slice labels', () => {
  const labels = (host: HTMLElement): Element[] => [
    ...(host.shadowRoot?.querySelectorAll('[part="slice-label"]') ?? []),
  ]

  test('absent writes none', async () => {
    expect(labels(await chart(TRAFFIC, 'for="traffic"'))).toHaveLength(0)
  })

  test('write each share on its slice, hidden from a reader who hears the summary', async () => {
    const host = await chart(TRAFFIC, 'for="traffic" slice-labels locale="en"')
    const all = labels(host)
    expect(all.length).toBeGreaterThan(0)
    expect(all[0]?.getAttribute('aria-hidden')).toBe('true')
    expect(all.every((one) => /^\d+%$/.test(one.textContent ?? ''))).toBe(true)
    expect(all[0]?.getAttribute('style')).toContain('left:')
  })

  test('a slice under a twentieth of the whole takes none', async () => {
    const tiny = `<table id="tiny"><tbody><tr><th>Big</th><td>98</td></tr><tr><th>Small</th><td>2</td></tr></tbody></table>`
    const host = await chart(tiny, 'for="tiny" slice-labels locale="en"')
    expect(labels(host).map((one) => one.textContent)).toEqual(['98%'])
  })
})

/* A negative row was left out of the ring and still listed in the summary as
   0%, against the docs. */
describe('a row the ring leaves out', () => {
  test('is left out of the summary too', async () => {
    const host = await chart(NEGATIVE, 'for="negative" label="Revenue"')
    expect(part(host, 'summary')?.textContent?.trim()).toBe('Revenue: Direct 75%, Search 25%.')
  })
})

/* A donut with no table drew a focusable application described by a summary
   it had not rendered, and said nothing about having no readings. */
describe('a donut with nothing to draw', () => {
  test('says so in the plot, keeps its name, and takes no focus', async () => {
    const host = await chart('', 'label="Share of sessions"')
    const plot = part(host, 'plot')
    expect(part(host, 'empty')?.textContent?.trim()).toBe('No readings')
    expect(plot?.getAttribute('role')).toBe('group')
    expect(plot?.getAttribute('aria-label')).toBe('Share of sessions')
    expect(plot?.hasAttribute('tabindex')).toBe(false)
    expect(plot?.hasAttribute('aria-describedby')).toBe(false)
    expect(part(host, 'summary')).toBeNull()
  })

  test('says it is loading while loading is set', async () => {
    const host = await chart('', 'loading')
    expect(part(host, 'empty')).toBeNull()
    expect(part(host, 'loading')?.textContent?.trim()).toBe('Loading readings')
  })
})

/* A page could not hear which slice a reader was on, or that one was pressed. */
describe('the slice, heard by the page', () => {
  test('is sent as it moves, by its own row, and when Enter presses it', async () => {
    const GAP = `<table id="gap"><tbody>
      <tr><th>Direct</th><td>40</td></tr>
      <tr><th>Email</th><td>n/a</td></tr>
      <tr><th>Search</th><td>30</td></tr>
    </tbody></table>`
    const host = (await chart(GAP, 'for="gap"')) as HTMLElement & {
      updateComplete: Promise<unknown>
    }
    const heard: [string, { index: number; label: string; pointerType: string }][] = []
    for (const type of ['helix-reading-change', 'helix-reading-press']) {
      host.addEventListener(type, (event) => {
        const { index, label, pointerType } = (event as CustomEvent).detail
        heard.push([type, { index, label, pointerType }])
      })
    }
    segments(host)[1]?.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    await host.updateComplete
    const plot = part(host, 'plot')
    plot?.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'Enter',
      }),
    )
    expect(heard).toEqual([
      ['helix-reading-change', { index: 2, label: 'Search', pointerType: 'mouse' }],
      ['helix-reading-press', { index: 2, label: 'Search', pointerType: 'keyboard' }],
    ])
  })

  test('a tap on a slice shows it', async () => {
    const host = (await chart(TRAFFIC, 'for="traffic"')) as HTMLElement & {
      updateComplete: Promise<unknown>
    }
    segments(host)[2]?.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }),
    )
    await host.updateComplete
    expect(host.shadowRoot?.querySelector('[part="tooltip-label"]')?.textContent).toBe('Social')
  })
})

/* The slice shown and the empty ring could not be styled from outside: no
   state said either. happy-dom has no `ElementInternals.states`, so the set
   is supplied, as `field-invalid.dom.spec.ts` reads it. */
describe('the states a stylesheet reads', () => {
  const states = (host: HTMLElement): Set<string> => {
    const internals = internalsOf(host)
    if (!('states' in internals)) {
      Object.defineProperty(internals, 'states', { value: new Set<string>() })
    }
    return internals.states as unknown as Set<string>
  }

  test('are active while a slice is shown, and empty with nothing to draw', async () => {
    const host = (await chart(TRAFFIC, 'for="traffic"')) as HTMLElement & {
      pointer: { set: (at: number) => void }
      updateComplete: Promise<unknown>
    }
    const set = states(host)
    host.pointer.set(1)
    await host.updateComplete
    expect([...set]).toEqual(['active'])
    host.pointer.set(-1)
    await host.updateComplete
    expect([...set]).toEqual([])
    const empty = (await chart('', '')) as HTMLElement & {
      requestUpdate: () => void
      updateComplete: Promise<unknown>
    }
    const none = states(empty)
    empty.requestUpdate()
    await empty.updateComplete
    expect([...none]).toEqual(['empty'])
  })
})

/* A screen reader heard "application" and nothing about which keys did
   anything. */
describe('the plot, to a screen reader', () => {
  test('is called a chart, and is described by what the keys do', async () => {
    const host = await chart(TRAFFIC, 'for="traffic"')
    const plot = part(host, 'plot') as HTMLElement
    expect(plot.getAttribute('role')).toBe('application')
    expect(plot.getAttribute('aria-roledescription')).toBe('chart')
    expect(plot.getAttribute('aria-describedby')?.split(' ')).toContain('helix-chart-keys')
    const keys = part(host, 'keys') as HTMLElement
    expect(keys.id).toBe('helix-chart-keys')
    expect(keys.hidden).toBe(true)
    expect(keys.textContent).not.toBe('')
  })
})
