import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/** `reference-lines` and the axis titles, which Line Chart shares with the other charts. */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

afterEach(() => {
  document.body.innerHTML = ''
})

const VISITS = `<table id="visits"><thead><tr><th scope="col">Month</th><th scope="col">Web</th></tr></thead><tbody>
  <tr><th scope="row">Jan</th><td data-value="10">10</td></tr>
  <tr><th scope="row">Feb</th><td data-value="40">40</td></tr>
</tbody></table>`

const chart = async (attributes: string): Promise<Updatable> => {
  document.body.innerHTML = `${VISITS}<helix-headless-line-chart for="visits" ${attributes}></helix-headless-line-chart>`
  const host = document.querySelector('helix-headless-line-chart') as Updatable
  await settle(host)
  return host
}

const parts = (host: Updatable, name: string): Element[] => [
  ...(host.shadowRoot?.querySelectorAll(`[part~="${name}"]`) ?? []),
]

/** The chart's description, resolved from the plot. */
const described = (host: Updatable): string => {
  const ids = part(host, 'plot')?.getAttribute('aria-describedby')?.split(' ') ?? []
  const scope = host.shadowRoot as ShadowRoot
  return ids.map((id) => scope.getElementById(id)?.textContent?.trim() ?? `missing ${id}`).join(' ')
}

const labels = (host: Updatable): Array<string | undefined> =>
  parts(host, 'reference-label').map((one) => one.textContent?.trim())

describe('line chart reference lines', () => {
  test('a line past the readings is on the scale, named beside it and in the description', async () => {
    const host = await chart('reference-lines="80 Target; 25"')
    expect(labels(host)).toEqual(['Target 80', '25'])
    expect(described(host)).toContain('Target 80; 25.')
    expect(parts(host, 'reference-line')).toHaveLength(2)
    const levels = parts(host, 'tick').map((one) => Number(one.textContent))
    expect(Math.max(...levels)).toBeGreaterThanOrEqual(80)
  })

  test('a line past an end the page set is left out of the drawing and the words', async () => {
    const host = await chart('max="50" reference-lines="80 Target; 25 Low"')
    expect(labels(host)).toEqual(['Low 25'])
    expect(described(host)).not.toContain('Target')
  })

  test('a list set as a property is read, and its changes are drawn', async () => {
    const host = (await chart('')) as Updatable & { referenceLines?: unknown }
    expect(part(host, 'references')).toBeNull()
    host.referenceLines = [{ label: 'Goal', value: 30 }]
    await settle(host)
    expect(labels(host)).toEqual(['Goal 30'])
    host.referenceLines = undefined
    await settle(host)
    expect(labels(host)).toEqual([])
  })

  test('reference-label words each line', async () => {
    const host = await chart('reference-lines="30 Goal" reference-label="{label}: {value}"')
    expect(labels(host)).toEqual(['Goal: 30'])
  })

  test('the titles are drawn, and hidden from the accessibility tree', async () => {
    const host = await chart('x-title="Month" y-title="Visits"')
    for (const [name, text] of [
      ['x-name', 'Month'],
      ['y-name', 'Visits'],
    ] as const) {
      expect(part(host, name)?.textContent).toBe(text)
      expect(part(host, name)?.getAttribute('aria-hidden')).toBe('true')
    }
  })

  test('with neither option, nothing of them is drawn', async () => {
    const host = await chart('')
    for (const name of ['reference-line', 'reference-label', 'references', 'x-name', 'y-name']) {
      expect(part(host, name)).toBeNull()
    }
  })
})

/* Days 1, 2, and 10: nine days apart and the half day at each end is ten. */
const DAYS = (
  third: string,
): string => `<table id="days"><thead><tr><th scope="col">Day</th><th scope="col">Load</th></tr></thead><tbody>
  <tr><th scope="row"><time datetime="2026-03-01">1</time></th><td data-value="10">10</td></tr>
  <tr><th scope="row"><time datetime="2026-03-02">2</time></th><td data-value="20">20</td></tr>
  <tr><th scope="row"><time datetime="${third}">3</time></th><td data-value="30">30</td></tr>
</tbody></table>`

const timed = async (third: string, attributes = 'category-scale="time"'): Promise<Updatable> => {
  document.body.innerHTML = `${DAYS(third)}<helix-headless-line-chart for="days" ${attributes}></helix-headless-line-chart>`
  const host = document.querySelector('helix-headless-line-chart') as Updatable
  await settle(host)
  return host
}

/** Where the readings' names start and how much room they have. */
const rooms = (host: Updatable): string[] =>
  parts(host, 'label').map((one) => one.getAttribute('style') ?? '')

describe('line chart category-scale', () => {
  test('time stands each reading as far from the last as its day is', async () => {
    const host = await timed('2026-03-10')
    const { axisPlaces } = host as unknown as { axisPlaces: { center: (at: number) => number } }
    expect([0, 1, 2].map((at) => Math.round(axisPlaces.center(at)))).toEqual([5, 15, 95])
    expect(rooms(host)).not.toEqual(rooms(await timed('2026-03-10', '')))
  })

  test('a series a legend hid stays drawn at real places as rows are added', async () => {
    document.body.innerHTML = `<table id="days"><thead><tr><th scope="col">Day</th><th scope="col">Load</th><th scope="col">Heat</th></tr></thead><tbody>
      <tr><th scope="row"><time datetime="2026-03-01">1</time></th><td data-value="10">10</td><td data-value="4">4</td></tr>
      <tr><th scope="row"><time datetime="2026-03-02">2</time></th><td data-value="20">20</td><td data-value="6">6</td></tr>
      <tr><th scope="row"><time datetime="2026-03-10">3</time></th><td data-value="30">30</td><td data-value="8">8</td></tr>
    </tbody></table><helix-headless-line-chart for="days" category-scale="time" terminus></helix-headless-line-chart>
    <helix-headless-legend for="days"></helix-headless-legend>`
    const host = document.querySelector('helix-headless-line-chart') as Updatable
    const legend = document.querySelector('helix-headless-legend') as unknown as {
      hiddenSeries: string
    }
    await settle(host)
    legend.hiddenSeries = 'Heat'
    await settle(host)
    const body = document.querySelector('tbody') as HTMLElement
    const added = body.lastElementChild?.cloneNode(true) as HTMLElement
    added.querySelector('time')?.setAttribute('datetime', '2026-03-11')
    body.append(added)
    /* The table is watched, which answers after a turn of the event loop. */
    await new Promise((done) => setTimeout(done, 20))
    await settle(host)
    expect(parts(host, 'label')).toHaveLength(4)
    expect((host.shadowRoot as ShadowRoot).innerHTML).not.toContain('NaN')
  })

  test('an entry with no number to start it is reported once', async () => {
    const warnings: string[] = []
    const warn = console.warn
    console.warn = (message: string) => warnings.push(String(message))
    try {
      const host = await chart('reference-lines="1,000 Target; 25 Low"')
      expect(labels(host)).toEqual(['Low 25'])
      expect(warnings.filter((one) => one.includes('1,000 Target'))).toHaveLength(1)
    } finally {
      console.warn = warn
    }
  })

  test('a table out of order is spaced evenly, and a development build says why', async () => {
    const warnings: string[] = []
    const warn = console.warn
    console.warn = (message: string) => warnings.push(String(message))
    try {
      const host = await timed('2026-02-01')
      expect(rooms(host)).toEqual(rooms(await timed('2026-02-01', '')))
      expect(warnings.filter((one) => one.includes('oldest first'))).toHaveLength(1)
    } finally {
      console.warn = warn
    }
  })
})
