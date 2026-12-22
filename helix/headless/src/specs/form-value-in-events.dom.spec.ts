import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  formValue,
  hasLayout,
  mount,
  part,
  registerDom,
  settle,
} from '@fusion.dev/helix-testing/dom'

/**
 * A listener for `input` or `change` finds the new value in the form.
 *
 * A control reports to its form as it updates, a microtask after its value
 * moves, and the events are sent at once. `<form onchange="save(new
 * FormData(this))">` and a filter form that calls `requestSubmit()` read the
 * value from before the change: measured in Chromium, typing `hi` gave `h`,
 * ticking a checkbox gave nothing, and so did the first choice in a Select.
 *
 * Across families, because the report is each family's own and the order is one
 * rule for all of them, kept in `HelixFormElement`.
 */
beforeAll(async () => {
  registerDom()
  await Promise.all([
    import('../checkbox/index.js'),
    import('../checkbox-group/index.js'),
    import('../code-input/index.js'),
    import('../color-input/index.js'),
    import('../color-picker/index.js'),
    import('../combobox/index.js'),
    import('../date-input/index.js'),
    import('../date-picker/index.js'),
    import('../filter-input/index.js'),
    import('../input/index.js'),
    import('../listbox/index.js'),
    import('../number-input/index.js'),
    import('../option/index.js'),
    import('../pagination/index.js'),
    import('../pin-input/index.js'),
    import('../radio/index.js'),
    import('../rating/index.js'),
    import('../select/index.js'),
    import('../slider/index.js'),
    import('../switch/index.js'),
    import('../textarea/index.js'),
    import('../time-input/index.js'),
    import('../time-picker/index.js'),
    import('../toggle/index.js'),
  ])
})

type Control = HTMLElement & {
  renderRoot: ShadowRoot
  requestChecked(next: boolean): boolean
  requestValue(next: string): boolean
  updateComplete: Promise<unknown>
}

const OPTIONS =
  '<helix-headless-option value="a">A</helix-headless-option><helix-headless-option value="b">B</helix-headless-option>'

/** What the form holds for a control, as text: each entry, or nothing. */
const held = (host: HTMLElement): string => {
  const value = formValue(host)
  return value instanceof FormData ? [...value.values()].join(',') : String(value ?? '')
}

/** Types into the control inside, as a reader's keystroke leaves it. */
const type =
  (text: string) =>
  (host: Control): void => {
    const control = part(host, 'control') as HTMLInputElement
    control.value = text
    control.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  }

const request =
  (value: string) =>
  (host: Control): void => {
    host.requestValue(value)
  }

const press = (host: Control): void => {
  ;(part(host, 'control') as HTMLInputElement).click()
}

const CONTROLS: Array<
  [tag: string, attributes: string, act: (host: Control) => void, holds: string]
> = [
  ['checkbox', 'value="yes"', press, 'yes'],
  ['code-input', '', type('const a'), 'const a'],
  ['color-input', '', request('#336699'), '#336699'],
  ['color-picker', '', request('#336699'), '#336699'],
  ['combobox', '', request('b'), 'b'],
  ['combobox', 'multiple', request('a,b'), 'a,b'],
  ['date-input', '', type('2026-08-04'), '2026-08-04'],
  ['date-input', 'mode="multiple"', request('2026-08-04,2026-08-05'), '2026-08-04,2026-08-05'],
  ['date-picker', '', request('2026-08-04'), '2026-08-04'],
  ['input', '', type('hi'), 'hi'],
  ['listbox', '', request('b'), 'b'],
  ['number-input', '', type('12'), '12'],
  ['pin-input', 'length="4"', type('1234'), '1234'],
  ['rating', '', request('3'), '3'],
  ['select', '', request('b'), 'b'],
  ['select', 'multiple', request('a,b'), 'a,b'],
  ['slider', '', request('30'), '30'],
  ['slider', 'range', request('30,60'), '30,60'],
  ['switch', 'value="yes"', press, 'yes'],
  ['textarea', '', type('hi'), 'hi'],
  ['time-input', '', type('10:30'), '10:30'],
  ['time-picker', '', request('10:30'), '10:30'],
]

/** Runs `act` in a form, and returns what the form held as each event arrived. */
const heard = async (
  markup: string,
  act: (host: Control) => void,
  read: (host: Control) => string,
): Promise<string[]> => {
  const form = (await mount(`<form>${markup}</form>`)) as HTMLFormElement
  const host = form.firstElementChild as Control
  await settle(host)
  await new Promise((resolve) => setTimeout(resolve))
  const seen: string[] = []
  for (const name of ['input', 'change']) {
    form.addEventListener(name, () => {
      seen.push(`${name} ${read(host)}`)
      if (hasLayout()) {
        seen.push(`form ${[...new FormData(form).values()].join(',')}`)
      }
    })
  }
  act(host)
  await settle(host)
  return seen
}

describe('the form holds the new value as `input` and `change` arrive', () => {
  test.each(CONTROLS)('%s %s', async (tag, attributes, act, holds) => {
    const name = `helix-headless-${tag}`
    const seen = await heard(
      `<${name} label="L" name="n" ${attributes}>${OPTIONS}</${name}>`,
      act,
      held,
    )
    /* Every entry names the value, whichever of the two events a control sends
       for this edit, and a control sends each of them once. */
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.filter((one) => one.split(' ').slice(1).join(' ') !== holds)).toEqual([])
    expect(seen.filter((one) => one.startsWith('input')).length).toBe(1)
    expect(seen.filter((one) => one.startsWith('change')).length).toBeLessThanOrEqual(1)
  })

  test.each([
    [
      'helix-headless-radio-group',
      '<helix-headless-radio value="a">A</helix-headless-radio><helix-headless-radio value="b">B</helix-headless-radio>',
      'b',
    ],
    [
      'helix-headless-toggle-group',
      '<helix-headless-toggle value="a">A</helix-headless-toggle><helix-headless-toggle value="b">B</helix-headless-toggle>',
      'b',
    ],
  ])('%s', async (tag, children, holds) => {
    const seen = await heard(
      `<${tag} label="L" name="n">${children}</${tag}>`,
      request(holds),
      held,
    )
    expect(seen.filter((one) => !one.startsWith('form'))).toEqual([
      `input ${holds}`,
      `change ${holds}`,
    ])
  })

  test('a page size, chosen in the select inside', async () => {
    const seen = await heard(
      '<helix-headless-pagination-size name="n" sizes="10,25" default-value="10"></helix-headless-pagination-size>',
      (host) =>
        request('25')(host.renderRoot.querySelector('helix-headless-select') as unknown as Control),
      held,
    )
    expect(seen.filter((one) => !one.startsWith('form'))).toEqual(['input 25', 'change 25'])
  })

  /* The group submits nothing: each box does, and all of them have to hold the
     new set before the group speaks. */
  const BOXES =
    '<helix-headless-checkbox value="a">A</helix-headless-checkbox><helix-headless-checkbox value="b">B</helix-headless-checkbox>'
  const boxes = (host: Control): string =>
    [...host.children]
      .map((box) => held(box as HTMLElement))
      .filter(Boolean)
      .join(',')

  test('a checkbox group, whose boxes submit', async () => {
    const seen = await heard(
      `<helix-headless-checkbox-group label="L" name="n">${BOXES}</helix-headless-checkbox-group>`,
      (host) => press(host.lastElementChild as Control),
      boxes,
    )
    expect(seen.filter((one) => !one.startsWith('form'))).toEqual(['input b', 'change b'])
  })

  test('and its select-all box', async () => {
    const seen = await heard(
      `<helix-headless-checkbox-group label="L" name="n" select-all>${BOXES}</helix-headless-checkbox-group>`,
      (host) => press(part(host, 'select-all') as unknown as Control),
      boxes,
    )
    expect(seen.filter((one) => !one.startsWith('form'))).toEqual(['input a,b', 'change a,b'])
  })
})

describe('the update that reports early', () => {
  test('runs after the request, so a refused change neither announces nor draws', async () => {
    const form = (await mount(
      '<form><helix-headless-input label="L" name="n" value="a"></helix-headless-input></form>',
    )) as HTMLFormElement
    const host = form.firstElementChild as Control & { value: string }
    await settle(host)
    const seen: string[] = []
    form.addEventListener('helix-before-change', (event) => {
      seen.push(`asked ${held(host)}`)
      event.preventDefault()
    })
    form.addEventListener('input', () => seen.push('input'))
    type('ab')(host)
    await settle(host)
    expect(seen).toEqual(['asked a'])
    expect(host.value).toBe('a')
    expect((part(host, 'control') as HTMLInputElement).value).toBe('a')
  })

  test('takes the place of the one that was coming, so a key draws once', async () => {
    const host = (await mount(
      '<helix-headless-input label="L"></helix-headless-input>',
    )) as unknown as Control & { render(): unknown }
    await settle(host)
    let drawn = 0
    const render = host.render.bind(host)
    host.render = () => {
      drawn += 1
      return render()
    }
    type('a')(host)
    await settle(host)
    expect(drawn).toBe(1)
  })
})
