import { expect, test } from 'bun:test'
import { send } from './outage-emails'

test('sends the address in the body, with no cookie, and reads why it was refused', async () => {
  const seen: { init?: RequestInit; url: string }[] = []
  const answers = [
    Response.json({ ok: true }, { status: 202 }),
    Response.json({ error: 'network' }, { status: 429 }),
    Response.json({ error: 'something else' }, { status: 500 }),
    new Response('<html>', { status: 502 }),
  ]
  const fetcher = (async (url: string, init?: RequestInit) => {
    seen.push({ init, url })
    return answers[seen.length - 1]
  }) as never
  const email = 'ada@example.com'
  const got = [1, 2, 3, 4].map(() => send('subscribe', { email }, fetcher))
  expect(await Promise.all(got)).toEqual(['done', 'network', 'failed', 'failed'])
  expect(seen[0]?.url).toBe('https://console.fusion.dev/v1/outage-emails/subscribe')
  expect(seen[0]?.init?.credentials).toBe('omit')
  expect(seen[0]?.init?.body).toBe('{"email":"ada@example.com"}')
})

test('a browser that cannot reach the console is told so', async () => {
  const down = (async () => {
    throw new TypeError('Failed to fetch')
  }) as never
  expect(await send('confirm', { token: 'x' }, down)).toBe('failed')
})
