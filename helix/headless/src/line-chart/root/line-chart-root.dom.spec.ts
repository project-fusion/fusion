import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { currentReading, hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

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

/**
 * The readings in a path, as `[x, y]` pairs.
 *
 * **Anchor points, not every coordinate.** A cubic segment carries two control
 * points before the reading it lands on, so a pattern like `/[ML]x,y/` matches
 * the first reading of a smooth curve and nothing else, and it fails silently:
 * `Math.max` of a one-element array is that element, so a scale assertion built
 * on it agrees with itself about nothing.
 *
 * The anchor is the last pair of whatever command drew the segment, which is
 * the same point whichever curve is in use.
 */
const anchors = (path: string): Array<[number, number]> =>
  [...path.matchAll(/([MLC])([^MLCHVZ]*)/g)].map((command) => {
    const [x, y] = ((command[2] ?? '').trim().split(/\s+/).at(-1) ?? '').split(',')
    return [Number(x), Number(y)]
  })

/** A series that never approaches zero, which is what the range rule is about. */
const SESSIONS = `<table id="sessions">
  <caption>Sessions a month</caption>
  <thead><tr><th scope="col">Month</th><th scope="col">Sessions</th></tr></thead>
  <tbody>
    <tr><th scope="row">Jan</th><td data-value="980">980</td></tr>
    <tr><th scope="row">Feb</th><td data-value="1000">1000</td></tr>
    <tr><th scope="row">Mar</th><td data-value="1020">1020</td></tr>
  </tbody>
</table>`

const CHANNELS = `<table id="channels">
  <caption>Sessions by channel</caption>
  <thead><tr><th scope="col">Month</th><th scope="col">Direct</th><th scope="col">Referral</th></tr></thead>
  <tbody>
    <tr><th scope="row">Jan</th><td data-value="10">10</td><td data-value="4">4</td></tr>
    <tr><th scope="row">Feb</th><td data-value="20">20</td><td data-value="8">8</td></tr>
  </tbody>
</table>`

/** A series that crosses zero, so the baseline has somewhere to sit. */
const SWING = `<table id="swing">
  <thead><tr><th scope="col">Month</th><th scope="col">Change</th></tr></thead>
  <tbody>
    <tr><th scope="row">Jan</th><td data-value="-5">-5</td></tr>
    <tr><th scope="row">Feb</th><td data-value="5">5</td></tr>
  </tbody>
</table>`

/* A chart with no axis and no rules, whose readings fill the box from the
   lowest to the highest, for the specs that measure the drawing's arithmetic.
   The default raises the top to a numbered level above the highest reading. */
const BARE = 'gridlines="none" value-axis="none"'

const chart = async (table: string, attributes = ''): Promise<HTMLElement> => {
  await mount(
    `<div>${table}<helix-headless-line-chart ${attributes}></helix-headless-line-chart></div>`,
  )
  const host = document.querySelector('helix-headless-line-chart') as HTMLElement & {
    updateComplete: Promise<unknown>
  }
  await host.updateComplete
  return host
}

const lines = (host: HTMLElement): Element[] => [
  ...(host.shadowRoot?.querySelectorAll('[part="line"]') ?? []),
]

const d = (one: Element | null | undefined): string => one?.getAttribute('d') ?? ''

const termini = (host: HTMLElement): Element[] => [
  ...(host.shadowRoot?.querySelectorAll('[part="terminus"]') ?? []),
]

/**
 * The mark on where each series ends.
 *
 * **One per series rather than one per chart**, which is the difference from
 * `Sparkline` and the whole of why the shared sheet needed a second reader: the
 * shapes are the same sheet's either way, and only the count and the color are
 * this component's.
 */
describe('termini', () => {
  test('say when their line jumped to a new shape, with a reading more, and not when it moved', async () => {
    const more = (id: string, value: number): string =>
      CHANNELS.replace('id="channels"', `id="${id}"`).replace(
        '</tbody>',
        `<tr><th scope="row">Mar</th><td data-value="${value}">${value}</td><td data-value="9">9</td></tr></tbody>`,
      )
    await mount(`<div>${CHANNELS}${more('longer', 30)}${more('moved', 25)}</div>`)
    const host = document.createElement('helix-headless-line-chart') as HTMLElement & {
      for: string
      updateComplete: Promise<unknown>
    }
    host.for = 'channels'
    document.body.querySelector('div')?.append(host)
    await host.updateComplete
    expect(termini(host).some((one) => one.hasAttribute('data-jumped'))).toBe(false)
    host.for = 'longer'
    await host.updateComplete
    expect(termini(host).every((one) => one.hasAttribute('data-jumped'))).toBe(true)
    host.for = 'moved'
    await host.updateComplete
    expect(termini(host).some((one) => one.hasAttribute('data-jumped'))).toBe(false)
  })

  test('one per series, absent meaning a dot', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    expect(termini(host)).toHaveLength(2)
    expect(host.hasAttribute('terminus')).toBe(false)
  })

  /**
   * Every series here shares an x-axis, so they all end at the same reading and
   * the marks form a column. That column is the useful thing, and a mark drifting
   * off it would mean the x was computed per series rather than from the axis.
   */
  test('they sit in one column, because the series share an axis', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    const xs = termini(host).map(
      (one) => /--chart-terminus-x:\s*([^;]+)/.exec(one.getAttribute('style') ?? '')?.[1],
    )
    expect(new Set(xs).size).toBe(1)
  })

  test('each takes its own series color, so a mark matches its line', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    const series = termini(host).map(
      (one) => /--chart-series:\s*var\(([^)]+)\)/.exec(one.getAttribute('style') ?? '')?.[1],
    )
    expect(series).toEqual(['--chart-series-1', '--chart-series-2'])
  })

  test('`none` draws none of them', async () => {
    const host = await chart(CHANNELS, 'for="channels" terminus="none"')
    expect(termini(host)).toHaveLength(0)
  })

  /** A mark on the end of something with no length is a mark on nothing. */
  test('a series of one reading gets no mark', async () => {
    const single = `<table id="single">
      <caption>One</caption>
      <tbody><tr><th scope="row">Jan</th><td data-value="5">5</td></tr></tbody>
    </table>`
    const host = await chart(single, 'for="single"')
    expect(termini(host)).toHaveLength(0)
  })

  /**
   * The hole a ring leaves is cut out of the drawing, so the stroke stops at the
   * ring's inner edge rather than running to the reading at its center. One layer
   * per series: a single `mask-image` would only ever cut the last one, which is
   * what `mask-composite: intersect` in the stylesheet is for.
   */
  test('`ring` asks the drawing for one hole per series', async () => {
    const host = await chart(CHANNELS, 'for="channels" terminus="ring"')
    const holes = part(host, 'plot')?.getAttribute('style') ?? ''
    expect(holes.match(/radial-gradient/g)).toHaveLength(2)
  })

  test('and no other shape asks the drawing for anything', async () => {
    for (const shape of ['', 'terminus="square"', 'terminus="triangle"', 'terminus="none"']) {
      const host = await chart(CHANNELS, `for="channels" ${shape}`)
      expect(part(host, 'plot')?.getAttribute('style') ?? '').not.toContain('radial-gradient')
    }
  })
})

describe('line chart', () => {
  test('reads the table it names and draws one line per series', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    expect(lines(host)).toHaveLength(2)
  })

  test('takes the palette in order, so a legend beside it agrees', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    expect(lines(host).map((one) => one.getAttribute('data-series'))).toEqual(['1', '2'])
  })

  test('names each reading beside the drawing, not inside it', async () => {
    /* Inside, they would scale with the box: an `<svg>` filling its container
       scales type along with everything else, and there is no non-scaling-font
       to answer it the way `vector-effect` answers a stroke. */
    const host = await chart(SESSIONS, 'for="sessions"')
    const names = [...(host.shadowRoot?.querySelectorAll('[part="label"]') ?? [])].map((one) =>
      one.textContent?.trim(),
    )
    expect(names).toEqual(['Jan', 'Feb', 'Mar'])
  })

  test('a reading sits in the middle of its slot, so its name lines up under it', async () => {
    /* Spanning the full box is the obvious version and it puts the readings on
       the gridlines *between* the label columns, which are equal shares of the
       width. Measured in a browser before this: the first name centered at a
       twelfth of the width with its point at zero, every label off by half a
       slot. Inset, all six centers landed on their vertices exactly.
     *
       Three readings, so the slots are a third each and the centers are at
       16.67, 50 and 83.33. */
    const host = await chart(SESSIONS, 'for="sessions"')
    const xs = anchors(d(lines(host)[0])).map(([x]) => x)
    expect(xs[0]).toBeCloseTo(100 / 6, 1)
    expect(xs[1]).toBeCloseTo(50, 1)
    expect(xs[2]).toBeCloseTo(100 - 100 / 6, 1)
  })

  test('measures from its own range, so a flat-looking series keeps its shape', async () => {
    /* The rule that is the opposite of the bar chart's, and on purpose. Forcing
       zero into 980..1020 puts every reading within four percent of the top of
       the box, which is a rule rather than a line. */
    const host = await chart(SESSIONS, `for="sessions" ${BARE}`)
    const path = d(lines(host)[0])
    const ys = anchors(path).map(([, y]) => y)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(90)
  })

  test('`zero` forces it in, for where the distance from nothing is the point', async () => {
    const host = await chart(SESSIONS, 'for="sessions" zero')
    const path = d(lines(host)[0])
    const ys = anchors(path).map(([, y]) => y)
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(10)
  })

  test('draws the zero rule only when zero is inside the range', async () => {
    /* A rule at the foot of a chart whose lowest reading is 980 is the bottom
       of the box wearing the zero line's clothes, and a reader takes it for
       one. */
    expect(part(await chart(SESSIONS, 'for="sessions"'), 'baseline')).toBeNull()
    expect(part(await chart(SWING, 'for="swing"'), 'baseline')).not.toBeNull()
  })

  test('one scale across every series, since two scales is two charts', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    const [first, second] = lines(host)
    const low = (one: Element | undefined): number => Math.max(...anchors(d(one)).map(([, y]) => y))
    /* The smaller series sits nearer the floor, the lowest reading of all at
       84 of 100, clear of the floor as `headroom` lowers it; on its own scale
       the first series' lowest would stand there too. */
    expect(low(second)).toBeGreaterThan(low(first))
    expect(low(second)).toBeCloseTo(84, 0)
  })

  test('the curve changes the path and nothing else about the reading', async () => {
    const resting = d(lines(await chart(SESSIONS, 'for="sessions"'))[0])
    const straight = d(lines(await chart(SESSIONS, 'for="sessions" curve="straight"'))[0])
    const smooth = d(lines(await chart(SESSIONS, 'for="sessions" curve="smooth"'))[0])
    const step = d(lines(await chart(SESSIONS, 'for="sessions" curve="step"'))[0])
    // Saying nothing gets the smooth curve; `straight` is what opts out of it.
    expect(resting).toBe(smooth)
    expect(smooth).not.toBe(straight)
    expect(step).not.toBe(straight)
    expect(smooth).toContain('C')
    expect(straight).not.toContain('C')
    // And the curve is the only thing that moved: every reading lands where it
    // did, which is the half of this test's name that was never asserted.
    expect(anchors(smooth)).toEqual(anchors(straight))
  })

  test('`area` adds a wash that closes along the floor, and absent adds none', async () => {
    expect(part(await chart(SESSIONS, 'for="sessions"'), 'area')).toBeNull()
    const washed = await chart(SESSIONS, 'for="sessions" area')
    const wash = d(part(washed, 'area'))
    expect(wash).toContain(d(lines(washed)[0]))
    expect(wash.endsWith('Z')).toBe(true)
  })

  test('the drawing is hidden, because the table it read is the readable one', async () => {
    const host = await chart(SESSIONS, 'for="sessions"')
    const plot = part(host, 'plot')
    expect(plot?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect([plot?.getAttribute('role'), plot?.getAttribute('aria-label')]).toEqual([
      'application',
      'Sessions a month',
    ])
  })

  /* **No chart carries `title` on its plot.** On an element that is
     `aria-hidden="true"` it is a mouse tooltip and not an accessible name, so
     nothing reading the page with assistive technology hears it, and the table
     it was drawn from is the readable form by design.

     What the caption fallback does is asserted in
     `mixin-chart-source.dom.spec.ts`, where the one implementation lives rather
     than in each family. */

  test('naming nothing draws nothing rather than throwing', async () => {
    const host = await chart(SESSIONS, '')
    expect(lines(host)).toHaveLength(0)
  })

  test('the line really is in the SVG namespace, and really draws', async () => {
    /* A nested Lit template is parsed on its own, so a `<path>` written in one
       lands in the XHTML namespace and draws nothing. Every sparkline spec
       passed on exactly that for a while, because they asserted markup rather
       than rendering. `getBBox` throws on anything that is not SVG. */
    if (!hasLayout()) {
      return
    }
    const host = await chart(SESSIONS, 'for="sessions"')
    const line = lines(host)[0] as SVGGraphicsElement
    expect(line.getBBox().width).toBeGreaterThan(0)
  })
})

/* A blank keeps its place. Counted by position, a blank in the first data
   column took Feb off the axis and Referral's Feb value stood under Mar. */
describe('a blank cell', () => {
  const GAP = `<table id="gap">
    <thead><tr><th>Month</th><th>Direct</th><th>Referral</th></tr></thead>
    <tbody>
      <tr><th>Jan</th><td>10</td><td>4</td></tr>
      <tr><th>Feb</th><td></td><td>8</td></tr>
      <tr><th>Mar</th><td>30</td><td>6</td></tr>
      <tr><th>Apr</th><td>40</td><td>2</td></tr>
    </tbody>
  </table>`

  const labels = (host: HTMLElement): string[] =>
    [...(host.shadowRoot?.querySelectorAll('[part="label"]') ?? [])].map(
      (one) => one.textContent?.trim() ?? '',
    )

  test('keeps its reading on the axis', async () => {
    const host = await chart(GAP, 'for="gap"')
    expect(labels(host)).toEqual(['Jan', 'Feb', 'Mar', 'Apr'])
  })

  test('breaks the line, and the readings after it stay over their own names', async () => {
    const host = await chart(GAP, 'for="gap" curve="straight"')
    const [direct, referral] = lines(host)
    // Four slots of 25, so the readings sit at 12.5, 37.5, 62.5 and 87.5.
    expect(d(direct).match(/M/g)).toHaveLength(1)
    expect(anchors(d(direct)).map(([x]) => x)).toEqual([62.5, 87.5])
    expect(anchors(d(referral)).map(([x]) => x)).toEqual([12.5, 37.5, 62.5, 87.5])
  })

  test('and the tooltip and the drawing describe the same row', async () => {
    const host = (await chart(GAP, 'for="gap"')) as HTMLElement & {
      pointer: { set: (at: number) => void }
      updateComplete: Promise<unknown>
    }
    host.pointer.set(1)
    await host.updateComplete
    expect(host.shadowRoot?.querySelector('[part="tooltip-label"]')?.textContent).toBe('Feb')
    /* Moved by `translate`, so a stylesheet can glide it to the next. */
    const guide = host.shadowRoot?.querySelector('[part="guide"]')
    expect(guide?.getAttribute('style')).toBe('translate: 37.5px 0')
    expect(guide?.getAttribute('x1')).toBe('0')
  })
})

/* `label` and the caption were documented to name the chart and did nothing:
   the drawing is hidden, and nothing else was rendered. */
describe('the summary', () => {
  test('names the chart and gives each series its latest reading', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    expect(part(host, 'summary')?.textContent?.trim()).toBe(
      'Sessions by channel, Feb: Direct 20, Referral 8.',
    )
  })

  test('and says where a series ended when the last row is blank for it', async () => {
    const table = `<table id="ended">
      <thead><tr><th>Month</th><th>Direct</th><th>Referral</th></tr></thead>
      <tbody>
        <tr><th>Jan</th><td>10</td><td>4</td></tr>
        <tr><th>Feb</th><td>20</td><td></td></tr>
      </tbody>
    </table>`
    const host = await chart(table, 'for="ended" label="Sessions"')
    expect(part(host, 'summary')?.textContent?.trim()).toBe(
      'Sessions, Feb: Direct 20; Jan: Referral 4.',
    )
  })
})

/* The plot is read by key: it takes focus, the arrows move the reading the
   tooltip shows, and the readout says it in words. No peer charting library
   ships this, so it is asserted per chart rather than assumed from the
   controller. */
describe('reading by key', () => {
  const press = (host: HTMLElement, key: string): void => {
    part(host, 'plot')?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
    )
  }

  test('the arrows move the reading, and the readout says it', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    expect(currentReading(host)).toBe('')
    press(host, 'End')
    await (host as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    await rested(host)
    expect(currentReading(host)).toBe('Feb: Direct 20, Referral 8 (2 of 2)')
    expect(part(host, 'tooltip-label')?.textContent).toBe('Feb')
  })

  /* The reading a key moves to is the plot's active descendant at once, so a
     screen reader says each as the keys reach it, and stops one when the
     next arrives. A polite region queued every reading of a held arrow and
     said them after the keys had stopped. */
  test('each press makes the reading it reaches the active descendant, with a new id', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    const plot = part(host, 'plot') as HTMLElement
    const said: string[] = []
    const ids: string[] = []
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'End']) {
      press(host, key)
      await (host as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
      said.push(currentReading(host))
      ids.push(plot.getAttribute('aria-activedescendant') ?? '')
    }
    expect(said).toEqual([
      'Jan: Direct 10, Referral 4 (1 of 2)',
      'Feb: Direct 20, Referral 8 (2 of 2)',
      'Jan: Direct 10, Referral 4 (1 of 2)',
      'Feb: Direct 20, Referral 8 (2 of 2)',
    ])
    expect(ids).toEqual([
      'helix-chart-reading-0-all',
      'helix-chart-reading-1-all',
      'helix-chart-reading-0-all',
      'helix-chart-reading-1-all',
    ])
    /* The polite region, a fallback for a reader that does not follow the
       active descendant, says the burst once, after the keys rest. */
    expect(part(host, 'live')?.textContent).toBe('')
    await rested(host)
    expect(part(host, 'live')?.textContent).toBe('Feb: Direct 20, Referral 8 (2 of 2)')
    expect(part(host, 'tooltip-label')?.textContent).toBe('Feb')
    press(host, 'Escape')
    await (host as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    expect(plot.hasAttribute('aria-activedescendant')).toBe(false)
  })
})

describe('reading one series by key', () => {
  test('the down arrow rests on a series, and the readout says that cell alone', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    const plot = part(host, 'plot')
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowDown']) {
      plot?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
    }
    await (host as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    await rested(host)
    expect(currentReading(host)).toBe('Jan, Referral 4 (1 of 2)')
    expect(part(host, 'tooltip-cell-current')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Referral 4',
    )
  })
})

/* A legend hides a series through the table the two share. A hidden line is
   not drawn, so it is not said either: not in the summary, not in a reading
   said whole, and the series keys pass over it. */
describe('a series a legend hid', () => {
  test('is left out of the summary, the readout and the series keys', async () => {
    await import('../../legend/index.js')
    await mount(
      `<div>${CHANNELS}<helix-headless-line-chart for="channels"></helix-headless-line-chart><helix-headless-legend for="channels" hidden-series="Direct"></helix-headless-legend></div>`,
    )
    const host = document.querySelector('helix-headless-line-chart') as HTMLElement & {
      updateComplete: Promise<boolean>
    }
    const legend = document.querySelector('helix-headless-legend') as typeof host
    await legend.updateComplete
    await host.updateComplete
    expect(part(host, 'summary')?.textContent?.trim()).toBe('Sessions by channel, Feb: Referral 8.')
    const press = async (key: string): Promise<void> => {
      part(host, 'plot')?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
      await host.updateComplete
    }
    await press('ArrowRight')
    await rested(host)
    expect(currentReading(host)).toBe('Jan: Referral 4 (1 of 2)')
    /* One series is left, so the up and down arrows walk the readings, as
       they do on a chart of one series, and never rest on the hidden one. */
    await press('ArrowDown')
    await rested(host)
    expect(currentReading(host)).toBe('Feb: Referral 8 (2 of 2)')
  })

  /* Hidden after it was drawn, its line and its mark stay where they stood,
     hidden, so a stylesheet can fade them out while the scale fits the rest.
     The summary says what is shown at once. */
  test('stays where it was drawn, hidden, while the scale fits the rest', async () => {
    await import('../../legend/index.js')
    await mount(
      `<div>${CHANNELS}<helix-headless-line-chart for="channels"></helix-headless-line-chart><helix-headless-legend for="channels"></helix-headless-legend></div>`,
    )
    const host = document.querySelector('helix-headless-line-chart') as HTMLElement & {
      updateComplete: Promise<boolean>
    }
    const legend = document.querySelector('helix-headless-legend') as typeof host & {
      hiddenSeries: string
    }
    await legend.updateComplete
    await host.updateComplete
    const all = (name: string): Element[] => [
      ...(host.shadowRoot?.querySelectorAll(`[part~="${name}"]`) ?? []),
    ]
    const direct = all('line').find((one) => one.getAttribute('data-series') === '1')
    const before = direct?.getAttribute('d')
    const top = all('tick').at(-1)?.textContent
    legend.hiddenSeries = 'Direct'
    await legend.updateComplete
    await host.updateComplete
    await host.updateComplete
    expect(part(host, 'summary')?.textContent?.trim()).toBe('Sessions by channel, Feb: Referral 8.')
    const hidden = all('line-hidden')
    expect(hidden).toEqual([direct as Element])
    expect(direct?.getAttribute('d')).toBe(before as string)
    expect(direct?.getAttribute('visibility')).toBe('hidden')
    const end = all('terminus-hidden')
    expect(end).toHaveLength(1)
    expect((end[0] as HTMLElement).hidden).toBe(true)
    /* The axis fits Referral, and the numbers it dropped stay hidden for
       their fade. */
    const leaving = all('tick-leaving') as HTMLElement[]
    expect(leaving.map((one) => one.textContent)).toContain(top as string)
    expect(leaving.every((one) => one.hidden)).toBe(true)
    expect(
      all('gridline-leaving').every((one) => one.getAttribute('visibility') === 'hidden'),
    ).toBe(true)
    /* Shown again, it is the same line, drawn on the scale of the moment. */
    legend.hiddenSeries = ''
    await legend.updateComplete
    await host.updateComplete
    await host.updateComplete
    expect(all('line-hidden')).toHaveLength(0)
    expect(all('line').find((one) => one.getAttribute('data-series') === '1')).toBe(
      direct as Element,
    )
    expect(direct?.hasAttribute('visibility')).toBe(false)
  })
})

/* A page names an element with `aria-label`, and the chart is a generic
   around its plot, so the name has to reach the plot to reach anybody. */
describe('naming and placing a reading', () => {
  test('an `aria-label` on the chart names its plot, before `label` and the caption', async () => {
    const host = await chart(CHANNELS, 'for="channels" label="Ignored" aria-label="Visits"')
    expect(part(host, 'plot')?.getAttribute('aria-label')).toBe('Visits')
    host.setAttribute('aria-label', 'Sessions')
    await (host as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    expect(part(host, 'plot')?.getAttribute('aria-label')).toBe('Sessions')
  })

  test('`position-label` words where a reading stands, in `locale`, and empty says none', async () => {
    const host = (await chart(
      CHANNELS,
      'for="channels" position-label="{position} von {count}" locale="ar-EG"',
    )) as HTMLElement & { positionLabel: string; updateComplete: Promise<boolean> }
    const press = async (key: string): Promise<void> => {
      part(host, 'plot')?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
      await host.updateComplete
    }
    await press('End')
    await rested(host)
    expect(currentReading(host)).toBe('Feb: Direct 20, Referral 8 (٢ von ٢)')
    host.positionLabel = ''
    await press('Home')
    await rested(host)
    expect(currentReading(host)).toBe('Jan: Direct 10, Referral 4')
  })
})

describe('markers', () => {
  const marks = (host: HTMLElement): Element[] => [
    ...(host.shadowRoot?.querySelectorAll('[part~="marker"]') ?? []),
  ]

  /** The points a marks path draws a dot at, each a stroke of no length. */
  const dots = (one: Element | undefined): string[] =>
    [...(one?.getAttribute('d') ?? '').matchAll(/M([^h]+)h0/g)].map((dot) => dot[1] ?? '')

  test('absent draws none on a line of readings', async () => {
    expect(marks(await chart(CHANNELS, 'for="channels"'))).toHaveLength(0)
  })

  test('`markers` draws one on every reading, in its series color, at its place', async () => {
    const host = await chart(CHANNELS, `for="channels" markers ${BARE}`)
    const all = marks(host)
    expect(all).toHaveLength(2)
    expect(all[0]?.getAttribute('style')).toContain('--chart-series: var(--chart-series-1)')
    expect(dots(all[0])).toEqual(['25,62.5', '75,0'])
    expect(dots(all[1])).toHaveLength(2)
  })

  /* An element per mark cost an element per reading: 10,000 readings under
     `markers` built 10,000 of them. */
  test('draws every mark of a series in one path, however many readings there are', async () => {
    const rows = Array.from(
      { length: 1000 },
      (_, at) => `<tr><th>${at}</th><td>${at % 7}</td><td>${at % 5}</td></tr>`,
    ).join('')
    const host = await chart(
      `<table id="long"><thead><tr><th>At</th><th>A</th><th>B</th></tr></thead><tbody>${rows}</tbody></table>`,
      'for="long" markers',
    )
    expect(marks(host)).toHaveLength(2)
    expect(dots(marks(host)[0])).toHaveLength(1000)
    expect(host.shadowRoot?.querySelectorAll('[part="marker-ring"]')).toHaveLength(2)
  })

  /* A reading with a blank on either side is a run of one, which no line can
     draw: it was in the table and nowhere in the picture. */
  test('a reading no line reaches takes a lone mark without being asked', async () => {
    const table = `<table id="lone">
      <thead><tr><th>Month</th><th>Visits</th></tr></thead>
      <tbody>
        <tr><th>Jan</th><td>4</td></tr><tr><th>Feb</th><td>6</td></tr>
        <tr><th>Mar</th><td></td></tr><tr><th>Apr</th><td>8</td></tr><tr><th>May</th><td></td></tr>
      </tbody>
    </table>`
    const host = await chart(table, `for="lone" ${BARE}`)
    expect(marks(host).map((one) => one.getAttribute('part'))).toEqual(['marker marker-lone'])
    expect(dots(marks(host)[0])).toEqual(['70,0'])
  })
})

/* A forecast beside its readings could only be told apart by color; no line
   took a hook of its own. */
describe('dashed', () => {
  const drawn = (host: HTMLElement): Element[] => [
    ...(host.shadowRoot?.querySelectorAll('[part~="line"]') ?? []),
  ]
  test('marks the lines of the series it names, matched as a heading is', async () => {
    const host = await chart(CHANNELS, 'for="channels" dashed=" referral "')
    expect(drawn(host).map((one) => one.getAttribute('part'))).toEqual(['line', 'line line-dashed'])
  })

  test('marks none where it names nothing', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    expect(drawn(host).every((one) => one.getAttribute('part') === 'line')).toBe(true)
  })

  /* A heading is words a page translates, and a translated heading turned
     `dashed="Referral"` off with no warning. A key stays. */
  test('marks a series by the key its heading carries, and by its heading', async () => {
    const keyed = CHANNELS.replace(
      '<th scope="col">Referral</th>',
      '<th scope="col" data-key="ref">Empfehlung</th>',
    )
    const byKey = await chart(keyed, 'for="channels" dashed="ref"')
    expect(drawn(byKey).map((one) => one.getAttribute('part'))).toEqual([
      'line',
      'line line-dashed',
    ])
    const byHeading = await chart(keyed, 'for="channels" dashed="Empfehlung"')
    expect(drawn(byHeading).map((one) => one.getAttribute('part'))).toEqual([
      'line',
      'line line-dashed',
    ])
  })
})

/* A page could not hear which reading a reader was on, or that one was pressed. */
describe('the reading, heard by the page', () => {
  test('is sent as it moves, and when Enter presses it', async () => {
    const host = (await chart(CHANNELS, 'for="channels"')) as HTMLElement & {
      updateComplete: Promise<unknown>
    }
    const heard: string[] = []
    for (const name of ['helix-reading-change', 'helix-reading-press']) {
      host.addEventListener(name, (event) => {
        const { index, label, pointerType } = (event as CustomEvent).detail
        heard.push(`${name} ${index} ${label} ${pointerType}`)
      })
    }
    const key = (name: string): void => {
      part(host, 'plot')?.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key: name,
        }),
      )
    }
    key('End')
    await host.updateComplete
    key('Enter')
    const at = heard[0]?.split(' ')[1] ?? ''
    expect(heard).toEqual([
      `helix-reading-change ${at} Feb keyboard`,
      `helix-reading-press ${at} Feb keyboard`,
    ])
  })
})

/* A reading could be measured only from the tooltip: the drawing had no numbers
   beside it. Drawn by default since November 3, 2026, the owner's decision. */
describe('the value axis', () => {
  const ticks = (host: HTMLElement): string[] =>
    [...(host.shadowRoot?.querySelectorAll('[part="tick"]') ?? [])].map(
      (one) => one.textContent ?? '',
    )
  const rules = (host: HTMLElement): number =>
    host.shadowRoot?.querySelectorAll('[part="gridline"]').length ?? 0

  /* A page could not pin the scale across several charts or to a known
     range: only `zero` moved it. */
  test('`min` and `max` set the ends of the scale, exactly', async () => {
    const host = await chart(SESSIONS, 'for="sessions" min="900" max="1100"')
    expect(ticks(host).at(0)).toBe('900')
    expect(ticks(host).at(-1)).toBe('1,100')
    const floor = await chart(SESSIONS, 'for="sessions" min="0"')
    expect(ticks(floor).at(0)).toBe('0')
  })

  test("draws the scale's numbers beside the plot by default, at the levels the grid rules", async () => {
    const host = await chart(SESSIONS, 'for="sessions"')
    expect(part(host, 'axis')?.getAttribute('aria-hidden')).toBe('true')
    /* 1,020 is the highest, and the top is raised to the next level, 1,030;
       980 is the lowest, and the floor is lowered to the next, 970. */
    expect(ticks(host)).toEqual(['970', '980', '990', '1,000', '1,010', '1,020', '1,030'])
    expect(rules(host)).toBe(7)
  })

  test('the highest reading stands clear of the top edge', async () => {
    const host = await chart(SESSIONS, 'for="sessions"')
    const ys = anchors(d(lines(host)[0])).map(([, y]) => y)
    /* 1,020 of 970 to 1,030 is a sixth of the box below the top. */
    expect(Math.min(...ys)).toBeCloseTo(16.67, 1)
  })

  test('`none` draws no axis, and `gridlines="none"` no rules, so the line fills the box', async () => {
    const host = await chart(SESSIONS, `for="sessions" ${BARE}`)
    expect(host.shadowRoot?.querySelector('[part="axis"]')).toBeNull()
    expect(rules(host)).toBe(0)
    const ys = anchors(d(lines(host)[0])).map(([, y]) => y)
    expect(Math.min(...ys)).toBe(0)
  })

  test('the host carries no attribute nobody wrote', async () => {
    const host = await chart(SESSIONS, 'for="sessions"')
    expect(host.hasAttribute('value-axis')).toBe(false)
    expect(host.hasAttribute('gridlines')).toBe(false)
  })
})

/* An empty table drew a blank plot at full height, which reads as a chart that
   failed, and a chart waiting for its readings drew the same. */
describe('with nothing to draw', () => {
  const EMPTY = `<table id="none"><thead><tr><th scope="col">Month</th><th scope="col">Sessions</th></tr></thead><tbody></tbody></table>`
  const FULL = `<table id="some"><thead><tr><th scope="col">Month</th><th scope="col">Sessions</th></tr></thead><tbody><tr><th scope="row">Jan</th><td>3</td></tr><tr><th scope="row">Feb</th><td>5</td></tr></tbody></table>`

  const host = async (table: string, attributes: string, inside = ''): Promise<HTMLElement> => {
    await mount(
      `<div>${table}<helix-headless-line-chart ${attributes}>${inside}</helix-headless-line-chart></div>`,
    )
    const chart = document.querySelector('helix-headless-line-chart') as HTMLElement & {
      updateComplete: Promise<boolean>
    }
    await chart.updateComplete
    await chart.updateComplete
    return chart
  }

  test('says it has no readings, in words a page can set or slot', async () => {
    const chart = await host(EMPTY, 'for="none"')
    const empty = part(chart, 'empty')
    expect(empty?.closest('[part~="plot"]')).not.toBeNull()
    expect(empty?.textContent?.trim()).toBe('No readings')
    const worded = await host(EMPTY, 'for="none" empty-text="Nothing sold yet"')
    expect(part(worded, 'empty')?.textContent?.trim()).toBe('Nothing sold yet')
    const linked = await host(EMPTY, 'for="none"', '<a slot="empty" href="#add">Add a reading</a>')
    const slot = part(linked, 'empty')?.querySelector('slot[name="empty"]') as HTMLSlotElement
    expect(slot.assignedElements().map((one) => one.textContent)).toEqual(['Add a reading'])
  })

  test('says it is loading while loading is set, and keeps drawing readings it has', async () => {
    const waiting = await host(EMPTY, 'for="none" loading')
    expect(part(waiting, 'empty')).toBeNull()
    expect(part(waiting, 'loading')?.textContent?.trim()).toBe('Loading readings')
    const refreshing = await host(FULL, 'for="some" loading')
    expect(part(refreshing, 'loading')).toBeNull()
    expect(part(refreshing, 'svg') ?? part(refreshing, 'plot')?.querySelector('svg')).not.toBeNull()
  })

  /* A chart had empty and loading words and none for readings that did not
     load, which Table, Listbox, and Select each have. */
  test('says its readings did not load while error-text is set, over the loading words', async () => {
    const failed = await host(EMPTY, 'for="none" loading error-text="The sessions did not load"')
    const error = part(failed, 'error')
    expect(error?.textContent?.trim()).toBe('The sessions did not load')
    expect(error?.getAttribute('role')).toBe('alert')
    expect(part(failed, 'loading')).toBeNull()
    expect(part(failed, 'empty')).toBeNull()
    const retry = await host(
      EMPTY,
      'for="none" error-text="The sessions did not load"',
      '<button slot="error">Try again</button>',
    )
    const slot = part(retry, 'error')?.querySelector('slot[name="error"]') as HTMLSlotElement
    expect(slot.assignedElements().map((one) => one.textContent)).toEqual(['Try again'])
    ;(retry as HTMLElement & { errorText: string }).errorText = ''
    await (retry as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    expect(part(retry, 'error')).toBeNull()
    expect(part(retry, 'empty')?.textContent?.trim()).toBe('No readings')
  })
})

/* A chart read only a table by id, where a page whose numbers arrive as data
   had to write a table to draw one. */
describe('from data', () => {
  const DATA = {
    caption: 'Sessions by channel',
    columns: ['Month', 'Direct', 'Referral'],
    rows: [
      ['Jan', 10, 4],
      ['Feb', 20, 8],
      ['Mar', 15, 6],
    ],
  }

  test('draws the readings, named by the caption, where no table is named', async () => {
    const chart = (await mount(
      '<helix-headless-line-chart></helix-headless-line-chart>',
    )) as HTMLElement & {
      data: unknown
      readings: number
      updateComplete: Promise<boolean>
    }
    chart.data = DATA
    await chart.updateComplete
    expect(chart.readings).toBe(3)
    expect(part(chart, 'plot')?.getAttribute('aria-label')).toBe('Sessions by channel')
    expect(part(chart, 'summary')?.textContent).toContain('Sessions by channel')
    expect(part(chart, 'empty')).toBeNull()
    chart.data = { columns: ['Month', 'Direct', 'Referral'], rows: [] }
    await chart.updateComplete
    expect(part(chart, 'empty')?.textContent?.trim()).toBe('No readings')
  })

  /* A page with live data could not hear that the readings changed: the
     summary is a description, which is read when the plot takes focus. */
  test('says its summary when the readings change, under `announce-changes`', async () => {
    const chart = (await mount(
      '<helix-headless-line-chart announce-changes></helix-headless-line-chart>',
    )) as HTMLElement & { data: unknown; updateComplete: Promise<boolean> }
    chart.data = DATA
    await chart.updateComplete
    await chart.updateComplete
    expect(part(chart, 'live')?.textContent).toBe('')
    chart.data = { ...DATA, rows: [['Apr', 30, 12]] }
    await chart.updateComplete
    await chart.updateComplete
    expect(part(chart, 'live')?.textContent).toBe(
      `Readings changed. ${part(chart, 'summary')?.textContent?.trim()}`,
    )
  })

  test('and says nothing when the readings change without it', async () => {
    const chart = (await mount(
      '<helix-headless-line-chart></helix-headless-line-chart>',
    )) as HTMLElement & {
      data: unknown
      updateComplete: Promise<boolean>
    }
    chart.data = DATA
    await chart.updateComplete
    chart.data = { ...DATA, rows: [['Apr', 30, 12]] }
    await chart.updateComplete
    await chart.updateComplete
    expect(part(chart, 'live')?.textContent).toBe('')
  })

  test('a table named by for wins over data', async () => {
    await mount(
      `<div><table id="t"><caption>From the table</caption><thead><tr><th>Month</th><th>Direct</th></tr></thead><tbody><tr><th>Jan</th><td>3</td></tr></tbody></table><helix-headless-line-chart for="t"></helix-headless-line-chart></div>`,
    )
    const chart = document.querySelector('helix-headless-line-chart') as HTMLElement & {
      data: unknown
      readings: number
      updateComplete: Promise<boolean>
    }
    chart.data = DATA
    await chart.updateComplete
    expect(chart.readings).toBe(1)
    expect(part(chart, 'plot')?.getAttribute('aria-label')).toBe('From the table')
  })
})

/* A chart drawn from data built its hidden table whole: four elements a
   reading, 40,000 for 10,000 readings, before the first frame, and a table a
   screen reader would take an afternoon to read. */
describe('the table drawn from data', () => {
  const rows = (count: number): Array<[string, number]> =>
    Array.from({ length: count }, (_, at): [string, number] => [`p${at}`, at % 9])

  const drawn = async (
    count: number,
  ): Promise<HTMLElement & { updateComplete: Promise<boolean> }> => {
    const host = (await mount(
      '<helix-headless-line-chart></helix-headless-line-chart>',
    )) as HTMLElement & {
      data: unknown
      updateComplete: Promise<boolean>
    }
    host.data = { caption: 'Load', columns: ['At', 'Load'], rows: rows(count) }
    await host.updateComplete
    return host
  }

  const shown = (host: HTMLElement): string[] =>
    [...(part(host, 'table')?.querySelectorAll('tbody tr') ?? [])].map(
      (row) => row.querySelector('th')?.textContent ?? '',
    )

  test('holds every reading where there are a page of them or fewer', async () => {
    const host = await drawn(200)
    expect(shown(host)).toHaveLength(200)
    expect(part(host, 'table')?.hasAttribute('aria-rowcount')).toBe(false)
    expect(part(host, 'table-pages')).toBeNull()
  })

  test('holds a page past that, and says how many rows there are and where each stands', async () => {
    const host = await drawn(450)
    const table = part(host, 'table')
    expect(shown(host)).toHaveLength(200)
    expect(table?.getAttribute('aria-rowcount')).toBe('451')
    expect(table?.querySelector('thead tr')?.getAttribute('aria-rowindex')).toBe('1')
    expect(table?.querySelector('tbody tr')?.getAttribute('aria-rowindex')).toBe('2')
    const status = part(host, 'table-pages')?.querySelector('[role="status"]')
    expect(status?.textContent?.trim()).toBe('Readings 1 to 200 of 450')
    expect(table?.getAttribute('aria-describedby')).toBe(status?.id)
  })

  test('turns its pages by buttons a screen reader presses, out of the tab order', async () => {
    const host = await drawn(450)
    const [previous, next] = [...(part(host, 'table-pages')?.querySelectorAll('button') ?? [])]
    expect([previous?.textContent, next?.textContent]).toEqual([
      'Previous readings',
      'Next readings',
    ])
    expect([previous?.getAttribute('tabindex'), next?.getAttribute('tabindex')]).toEqual([
      '-1',
      '-1',
    ])
    expect(previous?.getAttribute('aria-disabled')).toBe('true')
    next?.click()
    await host.updateComplete
    expect(shown(host)[0]).toBe('p200')
    expect(part(host, 'table')?.querySelector('tbody tr')?.getAttribute('aria-rowindex')).toBe(
      '202',
    )
    expect(part(host, 'table-pages')?.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      'Readings 201 to 400 of 450',
    )
    next?.click()
    await host.updateComplete
    expect(shown(host)).toHaveLength(50)
    expect(next?.getAttribute('aria-disabled')).toBe('true')
    next?.click()
    await host.updateComplete
    expect(shown(host)[0]).toBe('p400')
    previous?.click()
    await host.updateComplete
    expect(shown(host)[0]).toBe('p200')
  })

  /* The scale guard: what a chart builds is bounded by what it can show, and
     not by how many readings it was given. */
  test('builds as many elements for 20,000 readings as for 2,000', async () => {
    const count = async (readings: number): Promise<number> => {
      const host = (await mount(
        '<helix-headless-line-chart markers gridlines="both"></helix-headless-line-chart>',
      )) as HTMLElement & { data: unknown; updateComplete: Promise<boolean> }
      host.data = {
        columns: ['At', 'Load', 'Errors'],
        rows: Array.from({ length: readings }, (_, at) => [`p${at}`, at % 9, at % 4]),
      }
      await host.updateComplete
      return host.shadowRoot?.querySelectorAll('*').length ?? 0
    }
    const few = await count(2000)
    expect(few).toBeLessThan(2000)
    expect(await count(20_000)).toBe(few)
  })
})

/** The level a wash is closed along: the y of the last `L` before its `Z`. */
const closedAt = (path: string): number => {
  const closing = [...path.matchAll(/L([^LZ]+)Z/g)].at(-1)?.[1] ?? ''
  return Number(closing.split(',')[1])
}

/* The wash was closed along the floor of the box, so a reading of -40 was
   washed from the bottom up to it like a reading of +40. */
describe('the wash under a line', () => {
  test('is closed along zero where the scale has zero, which is where the baseline is', async () => {
    const host = await chart(SWING, 'for="swing" area')
    const wash = part(host, 'area')?.getAttribute('d') ?? ''
    const baseline = Number(part(host, 'baseline')?.getAttribute('y1'))
    expect(baseline).toBeGreaterThan(0)
    expect(baseline).toBeLessThan(100)
    expect(closedAt(wash)).toBeCloseTo(baseline, 1)
  })

  test('is closed along the top for a series below zero, the edge nearest zero', async () => {
    const host = await chart(
      `<table id="losses">
        <thead><tr><th>Month</th><th>Loss</th></tr></thead>
        <tbody>
          <tr><th>Jan</th><td>-5</td></tr>
          <tr><th>Feb</th><td>-3</td></tr>
        </tbody>
      </table>`,
      'for="losses" area',
    )
    expect(closedAt(part(host, 'area')?.getAttribute('d') ?? '')).toBe(0)
  })

  test('is closed along the floor for a series above zero', async () => {
    const host = await chart(SESSIONS, 'for="sessions" area')
    expect(closedAt(part(host, 'area')?.getAttribute('d') ?? '')).toBe(100)
  })
})

/* A flat series drew an axis with no numbers on it at all. */
describe('a series with one value throughout', () => {
  const FLAT = `<table id="flat">
    <thead><tr><th>Month</th><th>Seats</th></tr></thead>
    <tbody>
      <tr><th>Jan</th><td>7</td></tr>
      <tr><th>Feb</th><td>7</td></tr>
      <tr><th>Mar</th><td>7</td></tr>
    </tbody>
  </table>`

  test('is drawn halfway up, with its value as the one level on the axis', async () => {
    const host = await chart(FLAT, 'for="flat"')
    const ticks = [...(host.shadowRoot?.querySelectorAll('[part="tick"]') ?? [])]
    expect(ticks.map((one) => one.textContent?.trim())).toEqual(['7'])
    expect((ticks[0] as HTMLElement).style.insetBlockStart).toBe('50%')
    expect(anchors(part(host, 'line')?.getAttribute('d') ?? '').map(([, y]) => y)).toEqual([
      50, 50, 50,
    ])
  })

  test('washed, is filled to the floor, the edge nearest zero', async () => {
    const host = await chart(FLAT, 'for="flat" area')
    expect(closedAt(part(host, 'area')?.getAttribute('d') ?? '')).toBe(100)
  })
})

describe('the overview', () => {
  test('says what each series came to, as the table writes it', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    const overview = part(host, 'overview') as HTMLElement
    expect(overview.hidden).toBe(true)
    expect(overview.textContent?.trim()).toBe(
      'Direct: 2 readings, from 10 to 20, highest 20, lowest 10; Referral: 2 readings, from 4 to 8, highest 8, lowest 4.',
    )
  })

  test('leaves out a series a legend hid, and one with a single reading', async () => {
    const host = await chart(
      `<table id="short">
        <thead><tr><th>Month</th><th>Direct</th><th>Referral</th></tr></thead>
        <tbody>
          <tr><th>Jan</th><td>$1k</td><td data-value="4">4</td></tr>
          <tr><th>Feb</th><td></td><td data-value="9">9</td></tr>
        </tbody>
      </table>`,
      'for="short"',
    )
    expect(part(host, 'overview')?.textContent?.trim()).toBe(
      'Referral: 2 readings, from 4 to 9, highest 9, lowest 4.',
    )
  })
})

/* A screen reader heard "application" and nothing about which keys did
   anything. */
describe('the plot, to a screen reader', () => {
  test('is called a chart, and its description says the summary, what it is, the overview and the keys', async () => {
    const host = await chart(CHANNELS, 'for="channels"')
    const plot = part(host, 'plot') as HTMLElement
    expect(plot.getAttribute('role')).toBe('application')
    expect(plot.getAttribute('aria-roledescription')).toBe('chart')
    expect(plot.getAttribute('aria-describedby')).toBe(
      'helix-chart-summary helix-chart-about helix-chart-overview helix-chart-keys',
    )
    /* The chart's type, its series, its readings and the ends of its value
       axis, which a sighted reader takes in at a glance. */
    const about = host.shadowRoot?.getElementById('helix-chart-about') as HTMLElement
    expect(about.getAttribute('part')).toBe('about')
    expect(about.hidden).toBe(true)
    expect(about.textContent).toBe(
      'Line chart, 2 series. 2 readings, Jan to Feb. Values from 0 to 25.',
    )
    const keys = host.shadowRoot?.getElementById('helix-chart-keys') as HTMLElement
    expect(keys.getAttribute('part')).toBe('keys')
    expect(keys.hidden).toBe(true)
    expect(keys.textContent).toBe(
      'The arrow keys move from reading to reading, and Home and End go to the first and the last.',
    )
  })

  test('unnamed, is named by its summary and described by the rest', async () => {
    const host = await chart(SWING, 'for="swing"')
    const plot = part(host, 'plot') as HTMLElement
    expect(plot.getAttribute('aria-labelledby')).toBe('helix-chart-summary')
    expect(plot.getAttribute('aria-describedby')).toBe(
      'helix-chart-about helix-chart-overview helix-chart-keys',
    )
  })

  test('the page can change the words, and empty says none', async () => {
    const host = await chart(
      CHANNELS,
      'for="channels" role-description-label="Diagramm" keys-label=""',
    )
    const plot = part(host, 'plot') as HTMLElement
    expect(plot.getAttribute('aria-roledescription')).toBe('Diagramm')
    expect(plot.getAttribute('aria-describedby')).toBe(
      'helix-chart-summary helix-chart-about helix-chart-overview',
    )
  })
})

describe('a cell of words among the numbers', () => {
  test('is drawn as nothing, and says once how to give it a number', async () => {
    const said: string[] = []
    const original = console.warn
    console.warn = (message: string) => said.push(String(message))
    try {
      const host = await chart(
        `<table id="commas">
          <thead><tr><th>Month</th><th>Sales</th></tr></thead>
          <tbody>
            <tr><th>Jan</th><td>1,240</td></tr>
            <tr><th>Feb</th><td>980</td></tr>
            <tr><th>Mar</th><td>−1,010</td></tr>
          </tbody>
        </table>`,
        'for="commas"',
      )
      host.setAttribute('label', 'Sales')
      await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
      const warned = said.filter((one) => one.includes('data-value'))
      expect(warned).toHaveLength(1)
      expect(warned[0]).toContain('"1,240" in the Sales column')
    } finally {
      console.warn = original
    }
  })
})

/* Five levels on a short plot stood the numbers on each other. */
describe('a short plot', () => {
  test('rules fewer levels, two and a half lines of the numbers apart at least', async () => {
    if (!hasLayout()) {
      return
    }
    const host = await chart(SESSIONS, 'for="sessions"')
    const sheet = document.createElement('style')
    sheet.textContent = 'helix-headless-line-chart::part(plot) { block-size: 60px; }'
    document.head.append(sheet)
    try {
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise((done) => requestAnimationFrame(done))
      }
      await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
      const ticks = [...(host.shadowRoot?.querySelectorAll('[part="tick"]') ?? [])] as HTMLElement[]
      const line = Number.parseFloat(getComputedStyle(ticks[0] as HTMLElement).lineHeight) || 19
      const places = ticks
        .map((one) => (Number.parseFloat(one.style.insetBlockStart) / 100) * 60)
        .sort((one, other) => one - other)
      expect(ticks.length).toBeGreaterThanOrEqual(2)
      expect(ticks.length).toBeLessThanOrEqual(3)
      for (let at = 1; at < places.length; at += 1) {
        expect((places[at] ?? 0) - (places[at - 1] ?? 0)).toBeGreaterThanOrEqual(line)
      }
    } finally {
      sheet.remove()
    }
  })
})
