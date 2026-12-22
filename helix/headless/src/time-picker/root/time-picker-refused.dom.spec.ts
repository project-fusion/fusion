import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Picker = HTMLElement & {
  renderRoot: ShadowRoot
  updateComplete: Promise<unknown>
  value: string
}
type List = HTMLElement & { requestValue(next: string): boolean; value: string }

const picker = async (attributes: string): Promise<Picker> => {
  const host = (await mount(
    `<helix-headless-time-picker label="L" ${attributes}></helix-headless-time-picker>`,
  )) as Picker
  await settle(host)
  return host
}

const lists = (host: Picker): List[] => [
  ...host.renderRoot.querySelectorAll<List>('[part="list"], [part="column"]'),
]

/* The list inside had taken the time the picker refused: 11:00 was drawn and
   announced as chosen over a value of 10:00. */
describe('a time the picker does not take', () => {
  test('is not marked in its list while read-only', async () => {
    const host = await picker('readonly value="10:00"')
    lists(host)[0]?.requestValue('11:00')
    await settle(host)
    expect([host.value, lists(host)[0]?.value]).toEqual(['10:00', '10:00'])
  })

  test.each(['', 'picker="wheels"'])('nor where a listener refuses it, %s', async (attributes) => {
    const host = await picker(`value="10:00" locale="en-GB" ${attributes}`)
    host.addEventListener('helix-before-change', (event) => event.preventDefault())
    const before = lists(host).map((one) => one.value)
    lists(host)[0]?.requestValue(attributes === '' ? '11:00' : '11')
    await settle(host)
    expect(host.value).toBe('10:00')
    expect(lists(host).map((one) => one.value)).toEqual(before)
  })

  test('nor is a wheel left past `max`, where the time landed on the nearest', async () => {
    const host = await picker('picker="wheels" value="17:00" max="17:00" locale="en-GB"')
    lists(host)[1]?.requestValue('45')
    await settle(host)
    expect(host.value).toBe('17:00')
    expect(lists(host).map((one) => one.value)).toEqual(['17', '0'])
  })

  test('and a third pick in a range leaves the list on the one it starts from', async () => {
    const host = await picker('mode="range" value="10:00,11:00"')
    lists(host)[0]?.requestValue('10:00,11:00,12:00')
    await settle(host)
    expect([host.value, lists(host)[0]?.value]).toEqual(['12:00', '12:00'])
  })
})
