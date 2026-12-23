import { afterAll, describe, expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

/* Next's cache needs its server. Without it each read asks the console, as the
   first one after a deploy does. */
mock.module('next/cache', () => ({ unstable_cache: (read: unknown) => read }))

const { default: Page } = await import('./page')

const real = globalThis.fetch
afterAll(() => {
  globalThis.fetch = real
})

const DAY = '2026-12-22'
const STATUS = {
  at: `${DAY}T12:00:00.000Z`,
  components: [{ days: [{ day: DAY, ok: 288, total: 288 }], name: 'Maps', state: 'up' }],
}

/** The page's markup, with the console's incidents route answering as given. */
async function draw(incidents: () => Promise<Response>, status = () => Response.json(STATUS)) {
  globalThis.fetch = (async (url: string) =>
    String(url).endsWith('/incidents') ? incidents() : status()) as never
  return renderToStaticMarkup(await Page())
}

const POSTED = {
  components: ['Maps'],
  id: 'maps-blank',
  resolved: `${DAY}T10:00:00Z`,
  started: `${DAY}T09:00:00Z`,
  title: 'Maps were blank',
  updates: [{ at: `${DAY}T09:05:00Z`, body: 'Maps load again.' }],
}
const UNREAD = 'The incident reports could not be read.'
const HOLDS: Record<string, () => Promise<Response>> = {
  'answers 503': async () => Response.json({ error: 'It could not be read.' }, { status: 503 }),
  'answers with something else': async () => new Response('<html>'),
  'cannot be reached': async () => {
    throw new TypeError('fetch failed')
  },
  'has the form off': async () => Response.json({ emails: false, incidents: [POSTED] }),
}

describe('the status page while the console', () => {
  for (const [state, answer] of Object.entries(HOLDS)) {
    test(`${state}: no form, and the days and the history draw`, async () => {
      const html = await draw(answer)
      expect(html).not.toContain('<form')
      expect(html).toContain('Subscribe in a Feed Reader')
      expect(html).toContain('December 22, 2026: every check answered')
      expect(html).toContain(state === 'has the form off' ? 'Maps were blank' : UNREAD)
    })
  }

  test('answers nothing at all: the page still draws', async () => {
    const html = await draw(
      HOLDS['answers 503'] as never,
      () => new Response(null, { status: 503 }),
    )
    expect(html).not.toContain('<form')
    expect(html).toContain(UNREAD)
  })

  test('has the form on: the form takes the place of the feed’s link', async () => {
    const html = await draw(async () => Response.json({ emails: true, incidents: [POSTED] }))
    expect(html).toContain('<form')
    expect(html).not.toContain('Subscribe in a Feed Reader')
    expect(html).toContain('Maps were blank')
  })
})
