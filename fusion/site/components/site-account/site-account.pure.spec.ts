import { describe, expect, test } from 'bun:test'
import { ACCOUNT_LINKS, HINT, hinted, PRESENCE, presenceOf } from './site-account'

describe('hinted', () => {
  test('reads the hint the app sets, and nothing that only looks like it', () => {
    expect(hinted(`${HINT}=1`)).toBe(true)
    expect(hinted(`theme=dark; ${HINT}=1; other=2`)).toBe(true)
    expect(hinted('')).toBe(false)
    expect(hinted(`${HINT}=0`)).toBe(false)
    expect(hinted(`${HINT}=`)).toBe(false)
    expect(hinted(`x${HINT}=1`)).toBe(false)
    expect(hinted(`${HINT}=1x`)).toBe(false)
  })
})

describe('presenceOf', () => {
  const answer = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status })

  test('takes the name and email, and nothing else', async () => {
    expect(
      await presenceOf(answer(200, { email: 'avery@example.com', id: 'x', name: 'Avery Lee' })),
    ).toEqual({
      email: 'avery@example.com',
      name: 'Avery Lee',
      state: 'named',
    })
  })

  test('keeps markup in a name as text, for React to write as text', async () => {
    const presence = await presenceOf(answer(200, { name: '<img src=x onerror=alert(1)>' }))
    expect(presence).toEqual({
      email: undefined,
      name: '<img src=x onerror=alert(1)>',
      state: 'named',
    })
  })

  test('is signed out on 401, and unnamed on any other failure or an answer it cannot read', async () => {
    expect(await presenceOf(answer(401))).toEqual({ state: 'out' })
    expect(await presenceOf(answer(503))).toEqual({ state: 'unnamed' })
    expect(await presenceOf(answer(403))).toEqual({ state: 'unnamed' })
    expect(await presenceOf(answer(200, 'not an object'))).toEqual({ state: 'unnamed' })
    expect(await presenceOf(answer(200, { name: 7 }))).toEqual({ state: 'unnamed' })
    expect(await presenceOf(new Response('not json', { status: 200 }))).toEqual({
      state: 'unnamed',
    })
  })
})

describe('the links', () => {
  test('ask the app alone, and sign out through the app’s own page', () => {
    expect(PRESENCE).toBe('https://app.fusion.dev/auth/presence')
    for (const link of ACCOUNT_LINKS) {
      expect(new URL(link.href).origin).toBe('https://app.fusion.dev')
    }
    expect(ACCOUNT_LINKS.map((link) => link.label)).toEqual([
      'Open the App',
      'Your Account',
      'Plan and Usage',
      'Sign Out',
    ])
    expect(ACCOUNT_LINKS.at(-1)?.href).toBe('https://app.fusion.dev/auth/sign-out')
  })
})
