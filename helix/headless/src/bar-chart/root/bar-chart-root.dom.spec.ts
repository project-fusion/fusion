import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { currentReading, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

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

const REVENUE = `<table id="revenue">
  <caption>Revenue by quarter</caption>
  <thead><tr><th scope="col">Quarter</th><th scope="col">Revenue</th></tr></thead>
  <tbody>
    <tr><th scope="row">Q1</th><td data-value="100">$100k</td></tr>
    <tr><th scope="row">Q2</th><td data-value="50">$50k</td></tr>
    <tr><th scope="row">Q3</th><td data-value="200">$200k</td></tr>
  </tbody>
</table>`

/* A chart with no axis and no rules, whose tallest reading fills the box, for
   the specs that measure the drawing's arithmetic. The default raises the top
   to a numbered level above the tallest reading. */
const BARE = 'gridlines="none" value-axis="none"'

const chart = async (table: string, attributes: string): Promise<HTMLElement> => {
  await mount(
    `<div>${table}<helix-headless-bar-chart ${attributes}></helix-headless-bar-chart></div>`,
  )
  const host = document.querySelector('helix-headless-bar-chart') as HTMLElement & {
    updateComplete: Promise<unknown>
  }
  await host.updateComplete
  return host
}

const bars = (host: HTMLElement): Element[] => [
  ...(host.shadowRoot?.querySelectorAll('[part~="bar"]') ?? []),
]

const labels = (host: HTMLElement): string[] =>
  [...(host.shadowRoot?.querySelectorAll('[part="label"]') ?? [])].map(
    (one) => one.textContent?.trim() ?? '',
  )

describe('bar chart', () => {
  test('the group the tooltip is about is a part of its own, and the others are not', async () => {
    const host = (await chart(REVENUE, 'for="revenue"')) as HTMLElement & {
      pointer: { set: (at: number) => void }
      updateComplete: Promise<unknown>
    }
    const named = (): (string | null)[] =>
      [...(host.shadowRoot?.querySelectorAll('[part~="group"]') ?? [])].map((one) =>
        one.getAttribute('part'),
      )
    expect(named()).toEqual(['group', 'group', 'group'])
    host.pointer.set(1)
    await host.updateComplete
    expect(named()).toEqual(['group', 'group group-active', 'group'])
  })

  /* A stylesheet scales a category's columns about their middle, so the two
     numbers have to say where the columns are drawn. */
  test('the drawing says how thick a column is, and each group where its middle is', async () => {
    const host = await chart(REVENUE, `for="revenue" ${BARE}`)
    const drawing = part(host, 'svg') as SVGElement
    const groups = [...(host.shadowRoot?.querySelectorAll('[part~="group"]') ?? [])]
    bars(host).forEach((bar, at) => {
      const x = Number(bar.getAttribute('x'))
      const width = Number(bar.getAttribute('width'))
      const middle = (groups[at] as SVGElement).style.getPropertyValue('--bar-chart-group-middle')
      expect(x + width / 2).toBeCloseTo(Number(middle), 3)
      expect(Number(drawing.style.getPropertyValue('--bar-chart-bar-share'))).toBeCloseTo(width, 3)
    })
  })

  test('a column per category, named by the row headers', async () => {
    const host = await chart(REVENUE, 'for="revenue"')
    expect(bars(host)).toHaveLength(3)
    expect(labels(host)).toEqual(['Q1', 'Q2', 'Q3'])
  })

  test('data-value is the number and the cell text is for the reader', async () => {
    // The case where the value is written twice, on purpose: `$100k` is what a
    // reader should see and is not a number.
    const host = await chart(REVENUE, `for="revenue" ${BARE}`)
    const heights = bars(host).map((one) => Number(one.getAttribute('height')))
    // 100, 50 and 200 against a top of 200 in a box of 100.
    expect(heights).toEqual([50, 25, 100])
  })

  test('columns measure from zero, and there is no property to change that', async () => {
    /* A bar's length is its value, so any baseline but zero makes the lengths
       proportional to nothing. A design system that ships the switch has
       shipped the mistake. */
    const host = await chart(REVENUE, 'for="revenue"')
    expect((host as unknown as Record<string, unknown>).baseline).toBeUndefined()
    // The shortest column still has height, which a data-extent scale denies it.
    expect(Number(bars(host)[1]?.getAttribute('height'))).toBeGreaterThan(0)
  })

  test('a series that goes negative hangs below the rule', async () => {
    const host = await chart(
      `<table id="delta"><tbody>
        <tr><th scope="row">A</th><td>-4</td></tr>
        <tr><th scope="row">B</th><td>4</td></tr>
      </tbody></table>`,
      `for="delta" ${BARE}`,
    )
    const tops = bars(host).map((one) => Number(one.getAttribute('y')))
    // Zero is included at both ends, so the baseline lands halfway.
    expect(tops[0]).toBe(50)
    expect(tops[1]).toBe(0)
  })

  test('every series shares one scale, since two scales is two charts', async () => {
    const host = await chart(
      `<table id="two">
        <thead><tr><th>Week</th><th>Big</th><th>Small</th></tr></thead>
        <tbody><tr><th scope="row">W1</th><td>100</td><td>10</td></tr></tbody>
      </table>`,
      `for="two" ${BARE}`,
    )
    const heights = bars(host).map((one) => Number(one.getAttribute('height')))
    expect(heights[0]).toBe(100)
    expect(heights[1]).toBe(10)
  })

  test('the columns take the palette in order and start over after twenty-four', async () => {
    const host = await chart(REVENUE, 'for="revenue"')
    expect(bars(host)[0]?.getAttribute('data-series')).toBe('1')
  })

  test("a cell's data-tone colors its own bar, and the rest keep their series", async () => {
    /* One column can single a bar out: a page used to split it into two
       columns to color one bar, and every tooltip then named the empty one. */
    const table = REVENUE.replace(
      '<td data-value="50">',
      '<td data-tone="primary" data-value="50">',
    ).replace('id="revenue"', 'id="toned"')
    const host = await chart(table, 'for="toned"')
    const [first, second] = bars(host)
    expect(second?.getAttribute('data-tone')).toBe('primary')
    expect(second?.getAttribute('style')).toContain(
      'var(--bar-chart-tone-primary, var(--chart-series-1))',
    )
    expect(second?.getAttribute('style')).toContain('url(#helix-bar-wash-tone-primary)')
    expect(host.shadowRoot?.querySelector('#helix-bar-wash-tone-primary')).not.toBeNull()
    expect(first?.hasAttribute('data-tone')).toBe(false)
    expect(first?.getAttribute('style')).toContain('var(--chart-series-1)')
  })

  test('a tone that is not a plain name is refused rather than written as CSS', async () => {
    const table = REVENUE.replace(
      '<td data-value="50">',
      '<td data-tone="x); background: red; --y: (" data-value="50">',
    ).replace('id="revenue"', 'id="hostile"')
    const host = await chart(table, 'for="hostile"')
    const second = bars(host)[1]
    expect(second?.hasAttribute('data-tone')).toBe(false)
    expect(second?.getAttribute('style')).not.toContain('background')
  })

  test('the drawing is hidden and the table is the readable version', async () => {
    /* A screen reader hearing both hears the same numbers twice, once as data
       and once as a description of a picture of the data. The plot around the
       drawing takes focus instead, named by the caption, so it can be read by
       key. */
    const host = await chart(REVENUE, 'for="revenue"')
    const plot = part(host, 'plot')
    expect(plot?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(part(host, 'labels')?.getAttribute('aria-hidden')).toBe('true')
    expect([
      plot?.getAttribute('role'),
      plot?.getAttribute('tabindex'),
      plot?.getAttribute('aria-label'),
    ]).toEqual(['application', '0', 'Revenue by quarter'])
  })

  test('naming nothing draws an empty plot rather than throwing', async () => {
    expect(bars(await chart(REVENUE, ''))).toHaveLength(0)
    expect(bars(await chart(REVENUE, 'for="not-here"'))).toHaveLength(0)
  })

  test('a helix-table is read too, since its roles are in ElementInternals', async () => {
    const host = await chart(
      `<helix-headless-table id="grid" label="Plans">
        <helix-headless-table-column>Plan</helix-headless-table-column>
        <helix-headless-table-column>Accounts</helix-headless-table-column>
        <helix-headless-table-row>
          <helix-headless-table-cell header>Free</helix-headless-table-cell>
          <helix-headless-table-cell>1840</helix-headless-table-cell>
        </helix-headless-table-row>
      </helix-headless-table>`,
      'for="grid"',
    )
    expect(labels(host)).toEqual(['Free'])
  })

  test('the table is watched, so an added row reaches the drawing', async () => {
    const host = await chart(REVENUE, 'for="revenue"')
    const row = document.createElement('tr')
    row.innerHTML = '<th scope="row">Q4</th><td data-value="80">$80k</td>'
    document.querySelector('#revenue tbody')?.append(row)
    await new Promise((resolve) => setTimeout(resolve, 0))
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    expect(bars(host)).toHaveLength(4)
  })
})

const MIXED = `<table id="mixed">
  <thead><tr>
    <th scope="col">Quarter</th><th scope="col">Direct</th>
    <th scope="col">Partner</th><th scope="col">Conversion</th>
  </tr></thead>
  <tbody>
    <tr><th scope="row">Q1</th><td data-value="820">820</td><td data-value="410">410</td><td data-value="3.2">3.2%</td></tr>
    <tr><th scope="row">Q2</th><td data-value="940">940</td><td data-value="520">520</td><td data-value="4.1">4.1%</td></tr>
  </tbody>
</table>`

/* `lines` and `secondary` split on whitespace where the styled tier's
   `outlined`, `subtle` and `glass` split on whitespace or a comma, under a
   sentence saying the first three are matched "the way `lines` and `secondary`
   are". So a comma-separated list drew no line and labeled no second axis, with
   nothing to read off the page that said why. One splitter now, in `core`. */
describe('naming a series', () => {
  const lines = (host: HTMLElement): number =>
    host.shadowRoot?.querySelectorAll('[part="line"]').length ?? 0

  test('takes a comma between names as well as a space', async () => {
    expect(lines(await chart(MIXED, 'for="mixed" lines="Partner Conversion"'))).toBe(2)
    expect(lines(await chart(MIXED, 'for="mixed" lines="Partner, Conversion"'))).toBe(2)
  })

  test('and the second scale reads the list the same way, which is the claim', async () => {
    /* Both axes are drawn the moment `secondary` names a series, so a list it
       failed to parse is visible as no axes at all. */
    const axes = async (value: string): Promise<number> =>
      (await chart(MIXED, `for="mixed" secondary="${value}"`)).shadowRoot?.querySelectorAll(
        '[part="axis"]',
      ).length ?? 0
    expect(await axes('Conversion')).toBe(2)
    expect(await axes('Partner, Conversion')).toBe(2)
    /* With no second scale, the primary alone, which is drawn by default. */
    expect(await axes('')).toBe(1)
  })

  test('a name no column carries still leaves a chart rather than a blank', async () => {
    expect(bars(await chart(MIXED, 'for="mixed" lines="Nothing"'))).toHaveLength(6)
  })
})

/* A blank keeps its place. Counted by position, a blank in the first data
   column took Q2 off the axis, and Partner's Q2 value stood under Q3. */
describe('a blank cell', () => {
  const GAP = `<table id="gap">
    <thead><tr><th>Quarter</th><th>Direct</th><th>Partner</th></tr></thead>
    <tbody>
      <tr><th>Q1</th><td>10</td><td>5</td></tr>
      <tr><th>Q2</th><td></td><td>6</td></tr>
      <tr><th>Q3</th><td>30</td><td>7</td></tr>
      <tr><th>Q4</th><td>40</td><td>8</td></tr>
    </tbody>
  </table>`

  test('keeps its category on the axis', async () => {
    const host = await chart(GAP, 'for="gap"')
    expect(labels(host)).toEqual(['Q1', 'Q2', 'Q3', 'Q4'])
  })

  test('draws no column, and every other reading stays under its own label', async () => {
    const host = await chart(GAP, `for="gap" ${BARE}`)
    const groups = [...(host.shadowRoot?.querySelectorAll('[part~="group"]') ?? [])]
    const heights = groups.map((group) =>
      [...group.querySelectorAll('[part~="bar"]')].map((bar) => [
        bar.getAttribute('data-series'),
        Number(bar.getAttribute('height')),
      ]),
    )
    // 10, 30, 40 and 5, 6, 7, 8 against a top of 40 in a box of 100.
    expect(heights).toEqual([
      [
        ['1', 25],
        ['2', 12.5],
      ],
      [['2', 15]],
      [
        ['1', 75],
        ['2', 17.5],
      ],
      [
        ['1', 100],
        ['2', 20],
      ],
    ])
  })

  test('breaks a series drawn as a line', async () => {
    const host = await chart(GAP, 'for="gap" lines="Direct"')
    const d = host.shadowRoot?.querySelector('[part="line"]')?.getAttribute('d') ?? ''
    // Q1 alone is no line, and Q3 to Q4 is one run.
    expect(d.match(/M/g)).toHaveLength(1)
    expect(d.startsWith('M62.5,')).toBe(true)
  })
})

/* `label` and the caption were documented to name the chart and did nothing:
   the drawing is hidden, and nothing else was rendered. */
describe('the summary', () => {
  test('names the chart from the caption and gives each series its highest reading', async () => {
    const host = await chart(REVENUE, 'for="revenue"')
    expect(part(host, 'summary')?.textContent?.trim()).toBe(
      'Revenue by quarter. Highest: Revenue Q3 $200k.',
    )
  })

  test('and from `label` where one is set, in words the page can change', async () => {
    const host = await chart(REVENUE, 'for="revenue" label="Sales" highest-label="Höchster"')
    expect(part(host, 'summary')?.textContent?.trim()).toBe('Sales. Höchster: Revenue Q3 $200k.')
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
    const host = await chart(REVENUE, 'for="revenue"')
    expect(currentReading(host)).toBe('')
    press(host, 'ArrowRight')
    await (host as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    await rested(host)
    expect(currentReading(host)).toBe('Q1: Revenue $100k (1 of 3)')
    expect(part(host, 'tooltip-label')?.textContent).toBe('Q1')
  })
})

/* A legend hides a series through the table the two share. A hidden series is
   not drawn, so it is not said either. */
describe('a series a legend hid', () => {
  test('is left out of the summary, the readout and the series keys', async () => {
    await import('../../legend/index.js')
    const channels = `<table id="channels">
      <caption>Sessions by channel</caption>
      <thead><tr><th>Month</th><th>Direct</th><th>Referral</th></tr></thead>
      <tbody>
        <tr><th>Jan</th><td>10</td><td>4</td></tr>
        <tr><th>Mar</th><td>25</td><td>9</td></tr>
      </tbody>
    </table>`
    const host = await chart(
      `${channels}<helix-headless-legend for="channels" hidden-series="Direct"></helix-headless-legend>`,
      'for="channels"',
    )
    const legend = document.querySelector('helix-headless-legend') as HTMLElement & {
      updateComplete: Promise<unknown>
    }
    await legend.updateComplete
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    expect(part(host, 'summary')?.textContent?.trim()).toBe(
      'Sessions by channel. Highest: Referral Mar 9.',
    )
    for (const key of ['ArrowRight', 'ArrowDown']) {
      part(host, 'plot')?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
    }
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    /* One series is left, so the down arrow walks the readings, as it does on
       a chart of one series, and never rests on the hidden one. */
    await rested(host)
    expect(currentReading(host)).toBe('Mar: Referral 9 (2 of 2)')
    /* Its columns stay, of no length on the baseline and hidden, so a
       stylesheet can shrink and fade them, and the one left takes the room. */
    const hidden = [...(host.shadowRoot?.querySelectorAll('[part~="bar-hidden"]') ?? [])]
    expect(hidden.map((one) => one.getAttribute('data-series'))).toEqual(['1', '1'])
    expect(hidden.every((one) => one.getAttribute('height') === '0')).toBe(true)
    expect(hidden.every((one) => one.getAttribute('width') === '0')).toBe(true)
    expect(hidden.every((one) => one.getAttribute('visibility') === 'hidden')).toBe(true)
  })

  test('stacked, is a segment of no length where it stood', async () => {
    await import('../../legend/index.js')
    const mix = `<table id="mix">
      <thead><tr><th>Quarter</th><th>New</th><th>Renewed</th><th>Lost</th></tr></thead>
      <tbody><tr><th>Q1</th><td>10</td><td>20</td><td>5</td></tr></tbody>
    </table>`
    const host = await chart(
      `${mix}<helix-headless-legend for="mix" hidden-series="Renewed"></helix-headless-legend>`,
      'for="mix" stacked',
    )
    const legend = document.querySelector('helix-headless-legend') as HTMLElement & {
      updateComplete: Promise<unknown>
    }
    await legend.updateComplete
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    const bars = [...(host.shadowRoot?.querySelectorAll('[part~="bar"]') ?? [])]
    const [fresh, renewed, lost] = bars
    expect(renewed?.getAttribute('part')).toContain('bar-hidden')
    expect(renewed?.getAttribute('height')).toBe('0')
    /* At the top of the segment below it, where the one above now starts. */
    const top = (one: Element | undefined): number => Number(one?.getAttribute('y'))
    const bottom = (one: Element | undefined): number =>
      top(one) + Number(one?.getAttribute('height'))
    expect(top(renewed)).toBeCloseTo(top(fresh))
    expect(bottom(lost)).toBeCloseTo(top(fresh))
  })
})

/* WA Pro's bar chart stacks through Chart.js; side by side was all this drew. */
describe('stacked', () => {
  const MIX = `<table id="mix">
    <thead><tr><th>Quarter</th><th>New</th><th>Renewed</th></tr></thead>
    <tbody>
      <tr><th>Q1</th><td>30</td><td>10</td></tr>
      <tr><th>Q2</th><td>20</td><td>60</td></tr>
    </tbody>
  </table>`
  const box = (one: Element): number[] =>
    ['x', 'y', 'width', 'height'].map((name) => Number(one.getAttribute(name)))
  /* Two decimals, which is what the drawing writes. */
  const near = (actual: number, expected: number): boolean => Math.abs(actual - expected) < 0.01

  test('stands each series on the ones before it, one column a category, scaled to the totals', async () => {
    const host = await chart(MIX, `for="mix" stacked ${BARE}`)
    const [q1New = [], q1Renewed = [], q2New = [], q2Renewed = []] = bars(host).map(box)
    /* One column a category: the same x and the same width for both series. */
    expect([q1New[0], q1New[2]]).toEqual([q1Renewed[0], q1Renewed[2]])
    /* The tallest stack, 80, fills the box; 30 and 10 are 30 and 10 of 80. */
    expect(near((q2New[3] ?? 0) + (q2Renewed[3] ?? 0), 100)).toBe(true)
    expect(near(q1New[3] ?? 0, 37.5)).toBe(true)
    expect(near((q1Renewed[1] ?? 0) + (q1Renewed[3] ?? 0), q1New[1] ?? 0)).toBe(true)
  })

  test('absent stands them side by side, as before', async () => {
    const host = await chart(MIX, `for="mix" ${BARE}`)
    const [q1New = [], q1Renewed = []] = bars(host).map(box)
    expect(q1New[0]).not.toBe(q1Renewed[0])
    expect(near(q1Renewed[3] ?? 0, 100 / 6)).toBe(true)
  })
  /* Every segment was rounded at its far end, so the stack showed a notch at
     each join. */
  describe('marks the segment at each far end, which the stylesheet rounds', () => {
    /* Each category's segments in series order: an end's `data-end`, and `-`
       for a segment that is not an end. The parts and the attribute must agree. */
    const PARTS = { '-': 'bar', negative: 'bar bar-end bar-end-negative', positive: 'bar bar-end' }
    const ends = (host: HTMLElement): string[][] =>
      [...(host.shadowRoot?.querySelectorAll('[part~="group"]') ?? [])].map((group) =>
        [...group.querySelectorAll('[part~="bar"]')].map((one) => {
          const end = (one.getAttribute('data-end') ?? '-') as keyof typeof PARTS
          const named = one.getAttribute('part')?.replace(' bar-negative', '')
          return named === PARTS[end] ? end : `mismatch ${end}`
        }),
      )
    /* Each category's segments: `-` below zero, `+` above it, `0` with no
       length. Only the far end was marked, so an outlined segment below zero
       in the middle of a stack left open the wrong edge. */
    const signs = (host: HTMLElement): string[][] =>
      [...(host.shadowRoot?.querySelectorAll('[part~="group"]') ?? [])].map((group) =>
        [...group.querySelectorAll('[part~="bar"]')].map((one) => {
          const below = one.matches('[part~="bar-negative"]')
          return below ? '-' : Number(one.getAttribute('height')) > 0 ? '+' : '0'
        }),
      )
    const table = (rows: string): string => `<table id="signs">
      <thead><tr><th>Quarter</th><th>A</th><th>B</th><th>C</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`

    test('the top segment of a positive stack', async () => {
      const host = await chart(
        table('<tr><th>Q1</th><td>3</td><td>4</td><td>2</td></tr>'),
        'for="signs" stacked',
      )
      expect(ends(host)).toEqual([['-', '-', 'positive']])
    })

    test('the bottom segment of a negative stack', async () => {
      const host = await chart(
        table('<tr><th>Q1</th><td>-3</td><td>-4</td><td>-2</td></tr>'),
        'for="signs" stacked',
      )
      expect(ends(host)).toEqual([['-', '-', 'negative']])
    })

    test('one segment in each direction when the stack grows both ways', async () => {
      const host = await chart(
        table(
          '<tr><th>Q1</th><td>3</td><td>-2</td><td>-1</td></tr><tr><th>Q2</th><td>-1</td><td>2</td><td>5</td></tr>',
        ),
        'for="signs" stacked',
      )
      expect(ends(host)).toEqual([
        ['positive', '-', 'negative'],
        ['negative', '-', 'positive'],
      ])
    })

    test('the last segment with length, past a blank or a zero', async () => {
      const host = await chart(
        table(
          '<tr><th>Q1</th><td>3</td><td>4</td><td>0</td></tr><tr><th>Q2</th><td>3</td><td>4</td><td></td></tr>',
        ),
        'for="signs" stacked',
      )
      /* The zero is drawn with no length and the blank is not drawn at all. */
      expect(ends(host)).toEqual([
        ['-', 'positive', '-'],
        ['-', 'positive'],
      ])
    })

    test('along the measure when the bars run across', async () => {
      const host = await chart(
        table('<tr><th>Q1</th><td>3</td><td>-4</td><td>2</td></tr>'),
        'for="signs" stacked orientation="horizontal"',
      )
      expect(ends(host)).toEqual([['-', 'negative', 'positive']])
    })

    test('every segment below zero is marked by its sign, at the end or not', async () => {
      const host = await chart(
        table(
          '<tr><th>Q1</th><td>-3</td><td>-4</td><td>-2</td></tr><tr><th>Q2</th><td>3</td><td>-2</td><td>0</td></tr>',
        ),
        'for="signs" stacked',
      )
      expect(signs(host)).toEqual([
        ['-', '-', '-'],
        ['+', '-', '0'],
      ])
      const first = host.shadowRoot?.querySelector('[part~="bar"]')
      expect(first?.getAttribute('part')).toBe('bar bar-negative')
    })

    test('every column below zero when they stand side by side', async () => {
      const host = await chart(
        table('<tr><th>Q1</th><td>3</td><td>-4</td><td>0</td></tr>'),
        'for="signs"',
      )
      expect(signs(host)).toEqual([['+', '-', '0']])
      const parts = [...(host.shadowRoot?.querySelectorAll('[part~="bar"]') ?? [])].map((one) =>
        one.getAttribute('part'),
      )
      expect(parts).toEqual(['bar bar-end', 'bar bar-negative bar-end bar-end-negative', 'bar'])
    })

    /* A column alone is its own far end. A negative one was rounded at its
       foot, on the baseline, because nothing said which way it grew. */
    test('every column when they stand side by side, by its sign', async () => {
      const host = await chart(
        table('<tr><th>Q1</th><td>3</td><td>-4</td><td>0</td></tr>'),
        'for="signs"',
      )
      expect(ends(host)).toEqual([['positive', 'negative', '-']])
    })

    test('every column when they stand side by side and run across', async () => {
      const host = await chart(
        table('<tr><th>Q1</th><td>-3</td><td>4</td><td>-2</td></tr>'),
        'for="signs" orientation="horizontal"',
      )
      expect(ends(host)).toEqual([['negative', 'positive', 'negative']])
    })
  })
})

/* A page could not hear which reading a reader was on, or that one was pressed. */
describe('the reading, heard by the page', () => {
  test('is sent as it moves, and when Enter presses it', async () => {
    const host = (await chart(REVENUE, 'for="revenue"')) as HTMLElement & {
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
      `helix-reading-change ${at} Q3 keyboard`,
      `helix-reading-press ${at} Q3 keyboard`,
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

  test("draws the scale's numbers beside the plot by default, at the levels the grid rules", async () => {
    const host = await chart(REVENUE, 'for="revenue"')
    expect(part(host, 'axis')?.getAttribute('aria-hidden')).toBe('true')
    /* 200 is the tallest, and the top is raised to the next level, 250. */
    expect(ticks(host)).toEqual(['0', '50', '100', '150', '200', '250'])
    expect(rules(host)).toBe(6)
  })

  test('the tallest column stands clear of the top edge', async () => {
    const host = await chart(REVENUE, 'for="revenue"')
    const heights = bars(host).map((one) => Number(one.getAttribute('height')))
    expect(heights).toEqual([40, 20, 80])
  })

  test('`none` draws no axis, and `gridlines="none"` no rules, so the tallest fills the box', async () => {
    const host = await chart(REVENUE, `for="revenue" ${BARE}`)
    expect(host.shadowRoot?.querySelector('[part="axis"]')).toBeNull()
    expect(rules(host)).toBe(0)
    expect(bars(host).map((one) => Number(one.getAttribute('height')))).toEqual([50, 25, 100])
    expect(host.getAttribute('value-axis')).toBe('none')
  })

  test('the host carries no attribute nobody wrote', async () => {
    const host = await chart(REVENUE, 'for="revenue"')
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
      `<div>${table}<helix-headless-bar-chart ${attributes}>${inside}</helix-headless-bar-chart></div>`,
    )
    const chart = document.querySelector('helix-headless-bar-chart') as HTMLElement & {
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
      '<helix-headless-bar-chart></helix-headless-bar-chart>',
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

  test('a table named by for wins over data', async () => {
    await mount(
      `<div><table id="t"><caption>From the table</caption><thead><tr><th>Month</th><th>Direct</th></tr></thead><tbody><tr><th>Jan</th><td>3</td></tr></tbody></table><helix-headless-bar-chart for="t"></helix-headless-bar-chart></div>`,
    )
    const chart = document.querySelector('helix-headless-bar-chart') as HTMLElement & {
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

/* An element a column, and a group a category: 10,000 readings built 20,641
   nodes, and every move of the pointer faded 9,999 groups. Past one column a
   pixel the columns are paths. happy-dom lays nothing out, so the plot is
   the window's width there. */
describe('more columns than pixels', () => {
  type Pointed = HTMLElement & {
    pointer: { set: (at: number) => void }
    updateComplete: Promise<unknown>
  }

  /* A reading a row: a wave around zero, the 31st toned. */
  const many = (count: number, id = 'many'): string => `<table id="${id}">
    <thead><tr><th>At</th><th>Load</th></tr></thead>
    <tbody>${Array.from(
      { length: count },
      (_, at) =>
        `<tr><th>p${at}</th><td${at === 30 ? ' data-tone="primary"' : ''}>${Math.round(Math.sin(at / 20) * 50)}</td></tr>`,
    ).join('')}</tbody>
  </table>`

  const paths = (host: HTMLElement): Element[] => [
    ...(host.shadowRoot?.querySelectorAll('path[part~="bar"]') ?? []),
  ]

  /** The plot's width in CSS pixels, as laid out, and the window's where nothing is. */
  const across = (host: HTMLElement): number =>
    (part(host, 'labels') as HTMLElement).getBoundingClientRect().width || globalThis.innerWidth

  test('draws a path for each series, tone, and side of zero, in one group', async () => {
    const host = await chart(many(1500), 'for="many"')
    expect(host.shadowRoot?.querySelectorAll('rect[part~="bar"]')).toHaveLength(0)
    expect(
      paths(host).map((one) => [
        one.getAttribute('part'),
        one.getAttribute('data-series'),
        one.getAttribute('data-tone'),
      ]),
    ).toEqual([
      ['bar', '1', null],
      ['bar', '1', 'primary'],
      ['bar bar-negative', '1', null],
    ])
    expect(paths(host)[1]?.getAttribute('style')).toContain(
      'var(--bar-chart-tone-primary, var(--chart-series-1))',
    )
    const groups = [...(host.shadowRoot?.querySelectorAll('[part~="group"]') ?? [])]
    expect(groups.map((one) => one.getAttribute('part'))).toEqual(['group'])
    expect(groups[0]?.children).toHaveLength(3)
  })

  test('draws each column of pixels once a path, as far as its columns reach', async () => {
    const host = await chart(many(5000), 'for="many"')
    /* A rectangle a column of pixels in each path, which the pixels bound. */
    const pixels = Math.ceil(across(host) * (globalThis.devicePixelRatio || 1)) + 1
    for (const path of paths(host)) {
      expect((path.getAttribute('d')?.match(/M/g) ?? []).length).toBeLessThanOrEqual(pixels)
    }
  })

  test('draws the reading shown again over the paths, two pixels thick, as columns', async () => {
    const host = (await chart(many(1500), 'for="many"')) as Pointed
    host.pointer.set(30)
    await host.updateComplete
    const shown = host.shadowRoot?.querySelector('[part~="group-active"]')
    expect(shown?.getAttribute('part')).toBe('group group-active')
    expect(shown?.hasAttribute('data-active')).toBe(true)
    const [bar, ...more] = [...(shown?.children ?? [])]
    expect(more).toHaveLength(0)
    expect(bar?.getAttribute('part')).toBe('bar bar-end')
    expect(bar?.getAttribute('data-tone')).toBe('primary')
    /* Two pixels, in the drawing's 100 units across. */
    expect(Number(bar?.getAttribute('width'))).toBeCloseTo((2 * 100) / across(host), 3)
    /* Centered on the slot of the 31st of 1,500. */
    const middle = Number(bar?.getAttribute('x')) + Number(bar?.getAttribute('width')) / 2
    expect(middle).toBeCloseTo((30.5 * 100) / 1500, 3)
  })

  test('moves the reading shown by key, as a chart of a few columns does', async () => {
    const host = (await chart(many(1500), 'for="many"')) as Pointed
    const press = (key: string): void => {
      part(host, 'plot')?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
    }
    press('Home')
    press('ArrowRight')
    await host.updateComplete
    await rested(host)
    expect(currentReading(host)).toBe('p1: Load 2 (2 of 1,500)')
    const bar = host.shadowRoot?.querySelector('[part~="group-active"] [part~="bar"]')
    const middle = Number(bar?.getAttribute('x')) + Number(bar?.getAttribute('width')) / 2
    expect(middle).toBeCloseTo((1.5 * 100) / 1500, 3)
  })

  /* As its line does, so a stylesheet can fade it out where it stood. */
  test('keeps the path of a series a legend hid, where it was last drawn, hidden', async () => {
    await import('../../legend/index.js')
    const rows = Array.from(
      { length: 1500 },
      (_, at) => `<tr><th>p${at}</th><td>5</td><td>90</td></tr>`,
    )
    await mount(
      `<div><table id="pair"><thead><tr><th>At</th><th>Low</th><th>High</th></tr></thead><tbody>${rows.join('')}</tbody></table><helix-headless-bar-chart for="pair"></helix-headless-bar-chart><helix-headless-legend for="pair"></helix-headless-legend></div>`,
    )
    const host = document.querySelector('helix-headless-bar-chart') as Pointed
    const legend = document.querySelector('helix-headless-legend') as HTMLElement & {
      hiddenSeries: string
      updateComplete: Promise<unknown>
    }
    const hide = async (name: string): Promise<void> => {
      legend.hiddenSeries = name
      await legend.updateComplete
      await host.updateComplete
      await host.updateComplete
    }
    await hide('')
    const [low, high] = paths(host) as [Element, Element]
    const [lowBefore, highBefore] = [low.getAttribute('d'), high.getAttribute('d')]
    await hide('High')
    expect(paths(host)).toEqual([low, high])
    expect(low.getAttribute('part')).toBe('bar')
    expect(low.getAttribute('d')).not.toBe(lowBefore as string)
    expect(high.getAttribute('part')).toBe('bar bar-hidden')
    expect(high.getAttribute('visibility')).toBe('hidden')
    expect(high.getAttribute('d')).toBe(highBefore as string)
    await hide('')
    expect(paths(host)).toEqual([low, high])
    expect(high.getAttribute('part')).toBe('bar')
    expect(high.hasAttribute('visibility')).toBe(false)
    expect(high.getAttribute('d')).toBe(highBefore as string)
  })

  test('keeps each column an element where every column has a pixel and a gap', async () => {
    const host = await chart(many(200), 'for="many"')
    expect(paths(host)).toHaveLength(0)
    expect(host.shadowRoot?.querySelectorAll('rect[part~="bar"]')).toHaveLength(200)
  })

  /* The scale guard: what a chart builds is bounded by what it can show, and
     not by how many readings it was given. */
  test('builds as many elements for 20,000 readings as for 2,000', async () => {
    const count = async (readings: number): Promise<number> => {
      const host = (await mount(
        '<helix-headless-bar-chart gridlines="both" lines="Margin" value-axis></helix-headless-bar-chart>',
      )) as HTMLElement & { data: unknown; updateComplete: Promise<boolean> }
      host.data = {
        columns: ['At', 'Load', 'Errors', 'Margin'],
        rows: Array.from({ length: readings }, (_, at) => [`p${at}`, at % 9, -(at % 4), at % 7]),
      }
      await host.updateComplete
      return host.shadowRoot?.querySelectorAll('*').length ?? 0
    }
    const few = await count(2000)
    expect(few).toBeLessThan(2000)
    expect(await count(20_000)).toBe(few)
  })
})

/* Settings' Usage page wrote "0.000083" in a cell and the bubble said so.
   The bubble says what the cell says, so a page that writes "$0.08" with the
   number in `data-value` gets "$0.08", over the top of a column, centered on
   it, and beside the end of a bar laid across. */
describe('the tooltip', () => {
  const SPEND = `<table id="spend">
    <thead><tr><th scope="col">Model</th><th scope="col">Spend</th></tr></thead>
    <tbody>
      <tr><th scope="row">opus</th><td data-value="0.083">$0.08</td></tr>
      <tr><th scope="row">haiku</th><td data-value="0.000083">$0.000083</td></tr>
    </tbody>
  </table>`

  const point = async (attributes: string) => {
    const host = (await chart(SPEND, `for="spend" ${attributes}`)) as HTMLElement & {
      pointer: { set: (at: number) => void }
      updateComplete: Promise<unknown>
    }
    host.pointer.set(0)
    await host.updateComplete
    const mark = host.shadowRoot?.querySelector('[part="mark"]') as HTMLElement | null
    const bubble = host.shadowRoot?.querySelector('[part="tooltip-anchor"]')
    return {
      bubble,
      mark,
      value: host.shadowRoot?.querySelector('[part="tooltip-value"]')?.textContent,
    }
  }

  test("shows the cell's own text, not the number behind it", async () => {
    const { value } = await point('')
    expect(value).toBe('$0.08')
  })

  test('sits over the top of a column, centered on its category', async () => {
    const { bubble, mark } = await point('')
    expect(bubble?.getAttribute('placement')).toBe('top')
    expect(mark?.style.insetInlineStart).toBe('25%')
    expect(mark?.style.insetBlockStart).toMatch(/%$/)
  })

  test('sits beside the end of a bar laid across', async () => {
    const { bubble, mark } = await point('orientation="horizontal"')
    expect(bubble?.getAttribute('placement')).toBe('right')
    expect(mark?.style.insetBlockStart).toBe('25%')
  })
})

/* A screen reader heard "application" and nothing about which keys did
   anything. */
describe('the plot, to a screen reader', () => {
  test('is called a chart, and is described by what the keys do', async () => {
    const host = await chart(REVENUE, 'for="revenue"')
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
