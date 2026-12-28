import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/** `reference-lines` and the axis titles, which Bar Chart shares with the other charts. */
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
  document.body.innerHTML = `${VISITS}<helix-headless-bar-chart for="visits" ${attributes}></helix-headless-bar-chart>`
  const host = document.querySelector('helix-headless-bar-chart') as Updatable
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

describe('bar chart reference lines', () => {
  test('a line over the columns raises the scale to it', async () => {
    const host = await chart('reference-lines="90 Target" x-title="Month"')
    expect(labels(host)).toEqual(['Target 90'])
    expect(described(host)).toContain('Target 90.')
    expect(part(host, 'x-name')?.textContent).toBe('Month')
  })

  test('sideways, the line stands upright and its words are beside it', async () => {
    const host = await chart('orientation="horizontal" reference-lines="40 Target"')
    expect(part(host, 'reference-line')?.getAttribute('y2')).toBe('100')
    expect(['after', 'before']).toContain(
      part(host, 'reference-label')?.getAttribute('data-side') as string,
    )
  })
})
