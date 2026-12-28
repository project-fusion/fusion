import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/** `reference-lines` and the axis titles, which Scatter Chart shares with the other charts. */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

afterEach(() => {
  document.body.innerHTML = ''
})

const VISITS = `<table id="visits"><thead><tr><th scope="col">Month</th><th scope="col">Web</th><th scope="col">Load</th></tr></thead><tbody>
  <tr><th scope="row">Jan</th><td data-value="10">10</td><td data-value="2">2</td></tr>
  <tr><th scope="row">Feb</th><td data-value="40">40</td><td data-value="5">5</td></tr>
</tbody></table>`

const chart = async (attributes: string): Promise<Updatable> => {
  document.body.innerHTML = `${VISITS}<helix-headless-scatter-chart for="visits" ${attributes}></helix-headless-scatter-chart>`
  const host = document.querySelector('helix-headless-scatter-chart') as Updatable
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

describe('scatter chart reference lines', () => {
  test('a line is on either measure, and stretches the one it is on', async () => {
    const host = (await chart('')) as Updatable & { referenceLines?: unknown }
    host.referenceLines = [
      { label: 'Slow', value: 9 },
      { axis: 'x', label: 'Heavy', value: 120 },
    ]
    await settle(host)
    expect(labels(host)).toEqual(['Slow 9', 'Heavy 120'])
    expect(described(host)).toContain('Slow 9; Heavy 120.')
    const across = parts(host, 'x-tick').map((one) => Number(one.textContent))
    expect(Math.max(...across)).toBeGreaterThanOrEqual(120)
  })

  test('the titles replace the headings the axes are named from', async () => {
    const host = await chart('x-title="Weight"')
    expect(part(host, 'x-name')?.textContent).toBe('Weight')
    expect(part(host, 'y-name')?.textContent).toBe('Load')
  })
})
