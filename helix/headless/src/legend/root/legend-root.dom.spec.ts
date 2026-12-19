import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const TRAFFIC = `<table id="traffic">
  <thead><tr><th>Week</th><th>Direct</th><th>Search</th><th>Referral</th></tr></thead>
  <tbody>
    <tr><th scope="row">W1</th><td>120</td><td>80</td><td>20</td></tr>
    <tr><th scope="row">W2</th><td>140</td><td>96</td><td>24</td></tr>
  </tbody>
</table>`

const PLANS = `<table id="plans">
  <caption>Accounts by plan</caption>
  <tbody>
    <tr><th scope="row">Free</th><td>1840</td></tr>
    <tr><th scope="row">Team</th><td>612</td></tr>
    <tr><th scope="row">Enterprise</th><td>78</td></tr>
  </tbody>
</table>`

/** Mounts a table and a legend together, and returns the legend. */
const legend = async (table: string, attributes: string): Promise<HTMLElement> => {
  await mount(`<div>${table}<helix-headless-legend ${attributes}></helix-headless-legend></div>`)
  const host = document.querySelector('helix-headless-legend') as HTMLElement & {
    updateComplete: Promise<unknown>
  }
  await host.updateComplete
  return host
}

const names = (host: HTMLElement): string[] =>
  [...(host.shadowRoot?.querySelectorAll('[part="name"]') ?? [])].map(
    (one) => one.textContent?.trim() ?? '',
  )

const indices = (host: HTMLElement): (string | null)[] =>
  [...(host.shadowRoot?.querySelectorAll('[part="entry"]') ?? [])].map((one) =>
    one.getAttribute('data-series'),
  )

describe('chart legend', () => {
  test('one entry per data column, named by the header row', async () => {
    const host = await legend(TRAFFIC, 'for="traffic"')
    expect(names(host)).toEqual(['Direct', 'Search', 'Referral'])
  })

  test('categories reads the rows instead, which is what a donut has', async () => {
    // A donut's slices are the rows and it has no axis to write their names
    // along, which is the whole reason the legend can read a table both ways.
    const host = await legend(PLANS, 'for="plans" entries="categories"')
    expect(names(host)).toEqual(['Free', 'Team', 'Enterprise'])
  })

  test('the same table read as series is one series, named by the caption', async () => {
    const host = await legend(PLANS, 'for="plans"')
    expect(names(host)).toEqual(['Accounts by plan'])
  })

  /* A scatter reads its first numeric column as the measure *across*, so its
     first plotted series is the table's second. Read as `series` a key beside
     one named the across column in the color of the first series drawn and each
     real series in the next one's: every entry one color out. */
  test('measures drops the first column, which a scatter measures across', async () => {
    const host = await legend(TRAFFIC, 'for="traffic" entries="measures"')
    expect(names(host)).toEqual(['Search', 'Referral'])
    expect(indices(host)).toEqual(['1', '2'])
  })

  /* Spatial Treemap and Spatial Scatter Chart color each mark by its row's
     value in their `group-by` column, numbering the groups in the order each
     first comes. A legend reading the same column in the same order gives each
     group the palette slot its marks are drawn in (round 23). */
  test('groups reads one entry per group of a column, in the order each first comes', async () => {
    const services = `<table id="services">
  <thead><tr><th>Service</th><th>Team</th><th>Requests</th></tr></thead>
  <tbody>
    <tr><th scope="row">Gateway</th><td>Platform</td><td>4200</td></tr>
    <tr><th scope="row">Checkout</th><td>Payments</td><td>1500</td></tr>
    <tr><th scope="row">Auth</th><td>Platform</td><td>2600</td></tr>
    <tr><th scope="row">Signup</th><td>Growth</td><td>900</td></tr>
  </tbody>
</table>`
    const host = await legend(services, 'for="services" entries="groups" group-by="Team"')
    expect(names(host)).toEqual(['Platform', 'Payments', 'Growth'])
    expect(indices(host)).toEqual(['1', '2', '3'])
  })

  test('groups with no group-by lists nothing', async () => {
    const host = await legend(TRAFFIC, 'for="traffic" entries="groups"')
    expect(names(host)).toEqual([])
  })

  test('the entries carry a palette index, which starts over after twenty-four', async () => {
    /* The palette is eight hues in three tones, so a legend past eight repeats
       a hue in a different tone rather than repeating a color. The wrap has to
       match the token count: pinned at eight while the tokens hold twenty-four,
       a chart of twelve paints series nine and its legend paints series one,
       and the two disagreeing is the one thing the legend exists to prevent. */
    const names = Array.from({ length: 26 }, (_, index) => `S${index + 1}`)
    const wide = `<table id="wide"><thead><tr>${['x', ...names]
      .map((header) => `<th>${header}</th>`)
      .join('')}</tr></thead><tbody><tr><th scope="row">R</th>${names
      .map(() => '<td>1</td>')
      .join('')}</tr></tbody></table>`
    const host = await legend(wide, 'for="wide"')
    const drawn = indices(host)
    expect(drawn.slice(0, 8)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8'])
    expect(drawn[23]).toBe('24')
    expect(drawn[24]).toBe('1')
    expect(drawn[25]).toBe('2')
  })

  test('a list is a list, so a screen reader counts the series', async () => {
    const host = await legend(TRAFFIC, 'for="traffic"')
    expect(part(host, 'list')?.getAttribute('role')).toBe('list')
    /* And the mark is not in the tree at all, being paint: the entry carries its
       series and a sheet draws the swatch on it, so there is nothing here whose
       one fact, the color, is the one thing it could not have said. */
    expect(part(host, 'swatch')).toBeNull()
  })

  /* A page of several charts had several unnamed lists, and nothing said which
     chart each one keyed. */
  /* The toggles were one tab stop in an unnamed list, and nothing said the
     arrows moved between them. A toolbar of toggle buttons says so. */
  test('under `toggles` the list is a named toolbar, and its items carry no role', async () => {
    const host = await legend(TRAFFIC, 'for="traffic" toggles label="Channels"')
    const list = part(host, 'list')
    const items = [...(host.shadowRoot?.querySelectorAll('[part~="entry"]') ?? [])]
    expect([list?.getAttribute('role'), list?.getAttribute('aria-label')]).toEqual([
      'toolbar',
      'Channels',
    ])
    expect(items.every((item) => item.getAttribute('role') === 'none')).toBe(true)
  })

  test('the list is named by the caption of the table, or by `label`', async () => {
    const list = (host: HTMLElement) => part(host, 'list')?.getAttribute('aria-label')
    expect(list(await legend(PLANS, 'for="plans" entries="categories"'))).toBe('Accounts by plan')
    expect(list(await legend(PLANS, 'for="plans" label="Plans"'))).toBe('Plans')
    expect(list(await legend(TRAFFIC, 'for="traffic"'))).toBeNull()
  })

  test('naming nothing, or naming something that is not a table, is an empty list', async () => {
    expect(names(await legend(TRAFFIC, ''))).toEqual([])
    expect(names(await legend(TRAFFIC, 'for="not-here"'))).toEqual([])
    expect(names(await legend('<p id="prose">Words</p>', 'for="prose"'))).toEqual([])
  })

  test('the table is watched, because nothing else would think to tell it', async () => {
    /* A legend that goes stale the moment its data changes is a legend that has
       to be refreshed by hand, and the page has no reason to know it is being
       read. */
    const host = await legend(TRAFFIC, 'for="traffic"')
    /* Built rather than parsed. `insertAdjacentHTML` is the shorter way to
       write this and happy-dom drops a `<th>` handed to it on a `<tr>`, so a
       test written that way adds nothing and then reports the component for not
       noticing. */
    const header = document.createElement('th')
    header.textContent = 'Email'
    document.querySelector('#traffic thead tr')?.append(header)
    const cell = document.createElement('td')
    cell.textContent = '7'
    document.querySelector('#traffic tbody tr')?.append(cell)
    await new Promise((resolve) => setTimeout(resolve, 0))
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    expect(names(host)).toContain('Email')
  })

  test('renaming a series in place reaches the legend too', async () => {
    // `characterData`, because renaming edits the text node rather than
    // replacing the cell, and `childList` alone would never see it.
    const host = await legend(TRAFFIC, 'for="traffic"')
    const cell = document.querySelectorAll('#traffic thead th')[1] as HTMLElement
    ;(cell.firstChild as Text).data = 'Typed in'
    await new Promise((resolve) => setTimeout(resolve, 0))
    await (host as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
    expect(names(host)[0]).toBe('Typed in')
  })
})

/* Under `toggles` each name is a button that hides its series in every chart
   reading the same table. A series keeps its color while it is hidden. */
describe('toggling a series', () => {
  type Legend = HTMLElement & {
    hiddenSeries: string
    requestUpdate: (...args: unknown[]) => void
    updateComplete: Promise<unknown>
  }
  const toggles = (host: HTMLElement): HTMLButtonElement[] => [
    ...(host.shadowRoot?.querySelectorAll<HTMLButtonElement>('[part="toggle"]') ?? []),
  ]

  test('is nothing without `toggles`: the names are text', async () => {
    const host = await legend(TRAFFIC, 'for="traffic"')
    expect(toggles(host)).toHaveLength(0)
  })

  test('makes each name a pressed button, pressed while its series is shown', async () => {
    const host = await legend(TRAFFIC, 'for="traffic" toggles hidden-series="Search"')
    expect(toggles(host).map((one) => one.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'true',
    ])
    expect(
      [...(host.shadowRoot?.querySelectorAll('[part~="entry"]') ?? [])].map((one) =>
        one.getAttribute('part'),
      ),
    ).toEqual(['entry', 'entry entry-hidden', 'entry'])
  })

  /* `hiddenSeries={['Search']}` from React was read as a string and threw. */
  test('takes an array of names on the property, as a written list', async () => {
    const host = (await legend(TRAFFIC, 'for="traffic" toggles')) as HTMLElement & {
      hiddenSeries: string | string[]
      updateComplete: Promise<unknown>
    }
    host.hiddenSeries = ['Search']
    await host.updateComplete
    expect(toggles(host).map((one) => one.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'true',
    ])
  })

  test('hides a series on a press, asking first and telling after', async () => {
    const host = (await legend(TRAFFIC, 'for="traffic" toggles')) as Legend
    const heard: string[] = []
    host.addEventListener('helix-before-change', (event) =>
      heard.push(`before ${(event as CustomEvent<{ value: string }>).detail.value}`),
    )
    host.addEventListener('change', () => heard.push(`change ${host.hiddenSeries}`))
    toggles(host)[2]?.click()
    toggles(host)[0]?.click()
    await host.updateComplete
    expect(heard).toEqual([
      'before Referral',
      'change Referral',
      'before Referral, Direct',
      'change Referral, Direct',
    ])
    expect(toggles(host)[0]?.getAttribute('aria-pressed')).toBe('false')
  })

  test('keeps the series when the request is refused', async () => {
    const host = (await legend(TRAFFIC, 'for="traffic" toggles')) as Legend
    host.addEventListener('helix-before-change', (event) => event.preventDefault())
    toggles(host)[0]?.click()
    await host.updateComplete
    expect(host.hiddenSeries).toBe('')
  })

  /* The chart finds what the legend hid through the table they share. */
  test('takes the series out of a chart reading the same table', async () => {
    await import('../../line-chart/index.js')
    await mount(
      `<div>${TRAFFIC}<helix-headless-line-chart for="traffic"></helix-headless-line-chart><helix-headless-legend for="traffic" toggles></helix-headless-legend></div>`,
    )
    const chart = document.querySelector('helix-headless-line-chart') as unknown as Legend
    const host = document.querySelector('helix-headless-legend') as Legend
    await host.updateComplete
    await chart.updateComplete
    const lines = () => [...(chart.shadowRoot?.querySelectorAll('[part="line"]') ?? [])]
    expect(lines().map((one) => one.getAttribute('data-series'))).toEqual(['1', '2', '3'])
    toggles(host)[1]?.click()
    await host.updateComplete
    await chart.updateComplete
    expect(lines().map((one) => one.getAttribute('data-series'))).toEqual(['1', '3'])
    toggles(host)[1]?.click()
    await host.updateComplete
    await chart.updateComplete
    expect(lines()).toHaveLength(3)
  })

  /* Each write asks every reader of the table to redraw, the other legend
     among them. Two legends that each wrote their own list back on every
     update asked each other forever and the page never finished loading.
     Counted, so a loop fails here rather than hanging the run. */
  test('two on one table settle on the list written last, and both show it', async () => {
    await mount(`<div>${TRAFFIC}</div>`)
    let asked = 0
    const made = ['Direct', 'Referral'].map((list) => {
      const one = document.createElement('helix-headless-legend') as Legend
      const request = one.requestUpdate.bind(one)
      one.requestUpdate = (...args: unknown[]) => {
        asked += 1
        if (asked < 60) {
          request(...args)
        }
      }
      one.setAttribute('for', 'traffic')
      one.setAttribute('hidden-series', list)
      one.toggleAttribute('toggles', true)
      document.body.append(one)
      return one
    })
    for (let round = 0; round < 4; round += 1) {
      for (const one of made) {
        await one.updateComplete
      }
    }
    expect(asked).toBeLessThan(60)
    expect(made.map((one) => one.hiddenSeries)).toEqual(['Referral', 'Referral'])
    toggles(made[1] as Legend)[0]?.click()
    for (let round = 0; round < 4; round += 1) {
      for (const one of made) {
        await one.updateComplete
      }
    }
    expect(made.map((one) => one.hiddenSeries)).toEqual(['Direct, Referral', 'Referral, Direct'])
    expect(toggles(made[0] as Legend).map((one) => one.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
    ])
  })

  /* A legend of the rows and one of the columns share a table and not a list. */
  test('a legend of the rows and one of the columns each keep what they hid', async () => {
    const both = `<table id="mixed"><thead><tr><th>Month</th><th>Direct</th><th>Referral</th></tr></thead><tbody><tr><th scope="row">Jan</th><td>10</td><td>4</td></tr><tr><th scope="row">Feb</th><td>12</td><td>6</td></tr></tbody></table>`
    await mount(
      `<div>${both}<helix-headless-legend for="mixed" toggles hidden-series="Direct"></helix-headless-legend><helix-headless-legend entries="categories" for="mixed" toggles hidden-series="Feb"></helix-headless-legend></div>`,
    )
    const [series, rows] = [...document.querySelectorAll<Legend>('helix-headless-legend')]
    for (let round = 0; round < 3; round += 1) {
      await series?.updateComplete
      await rows?.updateComplete
    }
    expect([series?.hiddenSeries, rows?.hiddenSeries]).toEqual(['Direct', 'Feb'])
  })

  /* A legend joining a table another legend already wrote shows what is
     hidden, and a legend with no list clears nothing. */
  test('a legend with no list of its own shows the list on the table and clears nothing', async () => {
    await mount(
      `<div>${TRAFFIC}<helix-headless-legend for="traffic" toggles hidden-series="Search"></helix-headless-legend></div>`,
    )
    const first = document.querySelector('helix-headless-legend') as Legend
    await first.updateComplete
    const second = document.createElement('helix-headless-legend') as Legend
    second.setAttribute('for', 'traffic')
    second.toggleAttribute('toggles', true)
    document.body.append(second)
    await second.updateComplete
    await first.updateComplete
    expect([first.hiddenSeries, second.hiddenSeries]).toEqual(['Search', 'Search'])
  })

  /* A ring's legend names its rows, and a hidden row is no slice: the others
     close over it. Bar, Area and Scatter read the same set the same way. */
  test('takes a slice out of a ring, by its row', async () => {
    await import('../../donut-chart/index.js')
    await import('../../bar-chart/index.js')
    await mount(
      `<div>${PLANS}<helix-headless-donut-chart for="plans"></helix-headless-donut-chart><helix-headless-legend entries="categories" for="plans" hidden-series="Team"></helix-headless-legend></div>${TRAFFIC}<helix-headless-bar-chart for="traffic"></helix-headless-bar-chart><helix-headless-legend for="traffic" hidden-series="Direct, Referral"></helix-headless-legend>`,
    )
    const ring = document.querySelector('helix-headless-donut-chart') as unknown as Legend
    const bars = document.querySelector('helix-headless-bar-chart') as unknown as Legend
    for (const one of document.querySelectorAll<Legend>('helix-headless-legend')) {
      await one.updateComplete
    }
    await ring.updateComplete
    await bars.updateComplete
    expect(part(ring, 'summary')?.textContent).toBe('Accounts by plan: Free 96%, Enterprise 4%.')
    expect(
      [...(bars.shadowRoot?.querySelectorAll('[part~="bar"]:not([part~="bar-hidden"])') ?? [])].map(
        (one) => one.getAttribute('data-series'),
      ),
    ).toEqual(['2', '2'])
    /* A hidden series' columns stay, of no length and hidden, so a sheet can
       shrink and fade them, and grow them back. */
    const hidden = [...(bars.shadowRoot?.querySelectorAll('[part~="bar-hidden"]') ?? [])]
    expect(hidden.map((one) => one.getAttribute('data-series'))).toEqual(['1', '3', '1', '3'])
    expect(hidden.every((one) => one.getAttribute('visibility') === 'hidden')).toBe(true)
    expect(hidden.every((one) => one.getAttribute('height') === '0')).toBe(true)
  })
})

/* A legend of twelve series was twelve tab stops. A set of toggle buttons is
   one stop, walked with the arrows, as a toolbar is. */
describe('the toggles as one tab stop', () => {
  type Legend = HTMLElement & { updateComplete: Promise<unknown> }
  const buttons = (host: HTMLElement): HTMLButtonElement[] => [
    ...(host.shadowRoot?.querySelectorAll<HTMLButtonElement>('[part="toggle"]') ?? []),
  ]
  const press = (host: HTMLElement, key: string): void => {
    host.shadowRoot?.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
    )
  }

  test('the first toggle holds the stop, and the arrows, Home, End and a letter move it', async () => {
    const host = (await legend(TRAFFIC, 'for="traffic" toggles')) as Legend
    expect(buttons(host).map((one) => one.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
    buttons(host)[0]?.focus()
    press(host, 'ArrowRight')
    await host.updateComplete
    expect(host.shadowRoot?.activeElement).toBe(buttons(host)[1])
    expect(buttons(host).map((one) => one.getAttribute('tabindex'))).toEqual(['-1', '0', '-1'])
    press(host, 'End')
    expect(host.shadowRoot?.activeElement).toBe(buttons(host)[2])
    press(host, 'd')
    expect(host.shadowRoot?.activeElement).toBe(buttons(host)[0])
  })
})

/* A legend whose `for` named nothing drew no keys and said nothing. */
describe('a legend whose `for` names no table', () => {
  test('is reported once in development, by its tag and the id', async () => {
    const warnings: string[] = []
    const original = console.warn
    console.warn = (message: string) => warnings.push(message)
    try {
      await mount('<helix-headless-legend for="nowhere"></helix-headless-legend>')
      await new Promise((done) => setTimeout(done, 5))
    } finally {
      console.warn = original
    }
    const said = warnings.filter((one) => one.includes('names no table'))
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('<helix-headless-legend for="nowhere">')
  })
})

describe('a legend of many entries, with `overflow="more"`', () => {
  const SERVICES = `<table id="services">
  <thead><tr><th>Service</th><th>Team</th><th>Requests</th></tr></thead>
  <tbody>
    <tr><th scope="row">Gateway</th><td>Platform</td><td>4200</td></tr>
    <tr><th scope="row">Checkout</th><td>Payments</td><td>1500</td></tr>
    <tr><th scope="row">Auth</th><td>Platform</td><td>2600</td></tr>
    <tr><th scope="row">Signup</th><td>Growth</td><td>900</td></tr>
    <tr><th scope="row">Search</th><td>Résumés</td><td>300</td></tr>
  </tbody>
</table>`

  type More = HTMLElement & {
    hiddenSeries: string
    updateComplete: Promise<unknown>
  }

  /** Opens the panel from "+N more", which happy-dom draws whatever fits, since it lays nothing out. */
  const opened = async (attributes: string): Promise<More> => {
    const host = (await legend(
      SERVICES,
      `for="services" entries="groups" group-by="Team" overflow="more" ${attributes}`,
    )) as More
    ;(part(host, 'more') as HTMLElement | null)?.click()
    await host.updateComplete
    return host
  }

  const listed = (host: HTMLElement): string[] =>
    [...(host.shadowRoot?.querySelectorAll('[part="more-name"]') ?? [])].map(
      (one) => one.textContent?.trim() ?? '',
    )

  test('reflects `overflow`, and draws "+N more" last in the list with a dialog behind it', async () => {
    const host = await legend(
      SERVICES,
      'for="services" entries="groups" group-by="Team" overflow="more"',
    )
    expect(host.getAttribute('overflow')).toBe('more')
    const list = part(host, 'list')
    expect(list?.lastElementChild?.getAttribute('part')).toBe('more-item')
    const more = part(host, 'more')
    expect(more?.getAttribute('aria-haspopup')).toBe('dialog')
    expect(more?.getAttribute('aria-expanded')).toBe('false')
    expect(part(host, 'more-panel')?.getAttribute('role')).toBe('dialog')
  })

  test('draws no "+N more" and no panel while it wraps, as it always has', async () => {
    const host = await legend(SERVICES, 'for="services" entries="groups" group-by="Team"')
    expect(part(host, 'more')).toBeNull()
    expect(part(host, 'more-panel')).toBeNull()
  })

  test('the panel lists every entry with its swatch slot and how many rows its group holds', async () => {
    const host = await opened('')
    expect(part(host, 'more')?.getAttribute('aria-expanded')).toBe('true')
    expect(listed(host)).toEqual(['Platform', 'Payments', 'Growth', 'Résumés'])
    const counts = [...(host.shadowRoot?.querySelectorAll('[part="more-entry-count"]') ?? [])].map(
      (one) => one.textContent,
    )
    expect(counts).toEqual(['2', '1', '1', '1'])
    const slots = [...(host.shadowRoot?.querySelectorAll('[part~="more-entry"]') ?? [])].map(
      (one) => one.getAttribute('data-series'),
    )
    expect(slots).toEqual(['1', '2', '3', '4'])
  })

  test('the field narrows the panel by name, ignoring case and accents', async () => {
    const host = await opened('')
    const find = part(host, 'more-find') as HTMLInputElement
    find.value = 'resume'
    find.dispatchEvent(new Event('input'))
    await host.updateComplete
    expect(listed(host)).toEqual(['Résumés'])
    find.value = 'nothing like it'
    find.dispatchEvent(new Event('input'))
    await host.updateComplete
    expect(part(host, 'more-none')?.textContent?.trim()).toBe('Nothing matches')
  })

  test('without `toggles` the panel only lists: no boxes and no footer', async () => {
    const host = await opened('')
    expect(part(host, 'more-checkbox')).toBeNull()
    expect(part(host, 'more-footer')).toBeNull()
  })

  test('under `toggles` a box hides its series and Show All and Hide All set every one, asking first', async () => {
    const host = await opened('toggles')
    expect(part(host, 'more-count')?.textContent?.trim()).toBe('4 of 4 shown')
    const heard: string[] = []
    host.addEventListener('helix-before-change', (event) =>
      heard.push((event as CustomEvent<{ value: string }>).detail.value),
    )
    const box = host.shadowRoot?.querySelectorAll('[part="more-checkbox"]')[1]
    box?.dispatchEvent(
      new CustomEvent('helix-before-check', { cancelable: true, detail: { checked: false } }),
    )
    await host.updateComplete
    expect(host.hiddenSeries).toBe('Payments')
    expect(part(host, 'more-count')?.textContent?.trim()).toBe('3 of 4 shown')
    const hideAll = part(host, 'more-hide-all') as HTMLElement | null
    hideAll?.click()
    await host.updateComplete
    expect(host.hiddenSeries).toBe('Platform, Payments, Growth, Résumés')
    const showAll = part(host, 'more-show-all') as HTMLElement | null
    showAll?.click()
    await host.updateComplete
    expect(host.hiddenSeries).toBe('')
    expect(heard).toEqual(['Payments', 'Platform, Payments, Growth, Résumés', ''])
  })

  test('Escape closes the panel and empties its field', async () => {
    const host = await opened('')
    const find = part(host, 'more-find') as HTMLInputElement
    find.value = 'grow'
    find.dispatchEvent(new Event('input'))
    await host.updateComplete
    part(host, 'more-panel')?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }),
    )
    await host.updateComplete
    expect(part(host, 'more')?.getAttribute('aria-expanded')).toBe('false')
    expect(part(host, 'more-find')).toBeNull()
  })

  test('its words are its own and can be set', async () => {
    const host = (await legend(
      SERVICES,
      'for="services" entries="groups" group-by="Team" overflow="more" find-label="Find a team" toggles',
    )) as More
    ;(part(host, 'more') as HTMLElement | null)?.click()
    await host.updateComplete
    expect(part(host, 'more-find')?.getAttribute('placeholder')).toBe('Find a team')
    expect(part(host, 'more-show-all')?.textContent?.trim()).toBe('Show All')
  })
})

/* A chart drawn from `data` has no table, and a legend read only tables, so
   that chart could have no legend and no toggles. A legend now names the
   chart. */
describe('a legend naming a chart drawn from data', () => {
  const DATA = {
    caption: 'Sessions by channel',
    columns: ['Month', { key: 'direct', label: 'Direct' }, 'Referral'],
    rows: [
      ['Jan', 10, 4],
      ['Feb', 20, 8],
    ],
  }

  type Legend = HTMLElement & { hiddenSeries: string; updateComplete: Promise<unknown> }
  const toggles = (host: HTMLElement): HTMLButtonElement[] => [
    ...(host.shadowRoot?.querySelectorAll<HTMLButtonElement>('[part="toggle"]') ?? []),
  ]

  type Chart = HTMLElement & {
    data: unknown
    showsSeries(name: string): boolean
    updateComplete: Promise<unknown>
  }

  const setUp = async (attributes: string): Promise<{ chart: Chart; key: Legend }> => {
    await import('../../line-chart/index.js')
    await mount(
      `<div><helix-headless-line-chart id="sessions"></helix-headless-line-chart><helix-headless-legend for="sessions" ${attributes}></helix-headless-legend></div>`,
    )
    const chart = document.querySelector('helix-headless-line-chart') as Chart
    const key = document.querySelector('helix-headless-legend') as Legend
    chart.data = DATA
    await chart.updateComplete
    await key.updateComplete
    await chart.updateComplete
    return { chart, key }
  }

  test('lists its series, named by the chart', async () => {
    const { key } = await setUp('')
    expect(names(key)).toEqual(['Direct', 'Referral'])
    expect(part(key, 'list')?.getAttribute('aria-label')).toBe('Sessions by channel')
  })

  test('hides a series on the chart, by its heading or its key', async () => {
    const { chart, key } = await setUp('toggles hidden-series="direct"')
    await key.updateComplete
    await chart.updateComplete
    expect(chart.showsSeries('Direct')).toBe(false)
    expect(chart.showsSeries('Referral')).toBe(true)
    expect(toggles(key)[0]?.getAttribute('aria-pressed')).toBe('false')
    toggles(key)[1]?.click()
    await key.updateComplete
    await chart.updateComplete
    expect(chart.showsSeries('Referral')).toBe(false)
  })

  test('follows new data', async () => {
    const { chart, key } = await setUp('')
    chart.data = { columns: ['Month', 'Search'], rows: [['Jan', 3]] }
    await chart.updateComplete
    await key.updateComplete
    expect(names(key)).toEqual(['Search'])
  })
})
