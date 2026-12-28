import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/** `reference-lines` and the axis titles, which Area Chart shares with the other charts. */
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
  document.body.innerHTML = `${VISITS}<helix-headless-area-chart for="visits" ${attributes}></helix-headless-area-chart>`
  const host = document.querySelector('helix-headless-area-chart') as Updatable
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

describe('area chart reference lines', () => {
  test('a line over the stack raises the scale to it', async () => {
    const host = await chart('reference-lines="90 Plan"')
    expect(labels(host)).toEqual(['Plan 90'])
    expect(described(host)).toContain('Plan 90.')
  })

  test('a line under zero is off the scale the bands stand on', async () => {
    const host = await chart('reference-lines="-5 Below"')
    expect(labels(host)).toEqual([])
  })

  test('under share, a line is a percentage of the whole', async () => {
    const host = await chart('share reference-lines="0.5 Half; 20 Past"')
    expect(labels(host)).toEqual(['Half 50%'])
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
  document.body.innerHTML = `${DAYS(third)}<helix-headless-area-chart for="days" ${attributes}></helix-headless-area-chart>`
  const host = document.querySelector('helix-headless-area-chart') as Updatable
  await settle(host)
  return host
}

/** Where the readings' names start and how much room they have. */
const rooms = (host: Updatable): string[] =>
  parts(host, 'label').map((one) => one.getAttribute('style') ?? '')

describe('area chart category-scale', () => {
  test('time stands each reading as far from the last as its day is', async () => {
    const host = await timed('2026-03-10')
    const { axisPlaces } = host as unknown as { axisPlaces: { center: (at: number) => number } }
    expect([0, 1, 2].map((at) => Math.round(axisPlaces.center(at)))).toEqual([5, 15, 95])
    expect(rooms(host)).not.toEqual(rooms(await timed('2026-03-10', '')))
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
