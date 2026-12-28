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
