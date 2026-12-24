'use client'

import { useCallback, useRef, useState, useSyncExternalStore } from 'react'

import { APP } from '@/utils/site/site'

/*
 * **Who is signed in at app.fusion.dev, as far as fusion.dev may know.**
 * Designed and reviewed in the sign-in note (December 16 and 17, 2026); the
 * app's side is `@fusion.dev/identity/presence`.
 *
 * - **The hint.** app.fusion.dev sets `fusion_signed_in=1` on fusion.dev
 *   while an account is signed in. It names nobody, and a forged one only
 *   draws the wrong icon: every link goes to the app, which checks the real
 *   session. Read in the browser alone, never on the server, so every page
 *   stays static and one visitor's state is never cached for another.
 * - **The name.** Read from `/auth/presence` once, at the first of the
 *   menu's opening, a press, or a hover on its button, and never on page load.
 *   A credentialed simple `GET`, with no header of its own so there is no
 *   preflight, and `redirect: 'error'`. The answer is written only as text.
 */

/** The hint's name, as the app sets it. */
export const HINT = 'fusion_signed_in'

/** Where the name comes from. */
export const PRESENCE = `${APP}/auth/presence`

/** The account's ways into the app, in the order the menu lists them. */
export const ACCOUNT_LINKS = [
  { href: APP, label: 'Open the App' },
  { href: `${APP}/?view=account`, label: 'Your Account' },
  { href: `${APP}/?view=settings&section=plan`, label: 'Plan and Usage' },
  /* The app's own page, whose button posts the sign-out: the app refuses a sign-out posted from any other page. */
  { href: `${APP}/auth/sign-out`, label: 'Sign Out' },
] as const

/** Whether `cookie`, a `document.cookie` string, holds the hint. */
export function hinted(cookie: string): boolean {
  return cookie.split(';').some((one) => one.trim() === `${HINT}=1`)
}

const noChanges = () => () => {}

/** Whether the hint says someone is signed in. `false` on the server and in the first render, so the page renders the same everywhere. */
export function useSignedIn(): boolean {
  return useSyncExternalStore(
    noChanges,
    () => hinted(document.cookie),
    () => false,
  )
}

/** What the menu knows of the account. */
export type Presence =
  | { state: 'unasked' | 'asking' | 'unnamed' | 'out' }
  | { state: 'named'; name?: string; email?: string }

/** A string, or nothing, from an answer that may hold anything. */
const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : undefined

/** What an answer from `/auth/presence` says. */
export async function presenceOf(response: Response): Promise<Presence> {
  if (response.status === 401) {
    return { state: 'out' }
  }
  if (!response.ok) {
    return { state: 'unnamed' }
  }
  const body: unknown = await response.json().catch(() => undefined)
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const name = text(record.name)
  const email = text(record.email)
  return name || email ? { email, name, state: 'named' } : { state: 'unnamed' }
}

/**
 * The account's name, asked for once. `ask` is safe to call on every press
 * and hover: only the first call fetches.
 */
export function usePresence(signedIn: boolean): { ask: () => void; presence: Presence } {
  const [presence, setPresence] = useState<Presence>({ state: 'unasked' })
  const asked = useRef(false)
  const ask = useCallback(() => {
    if (!signedIn || asked.current) {
      return
    }
    asked.current = true
    setPresence({ state: 'asking' })
    fetch(PRESENCE, { cache: 'no-store', credentials: 'include', redirect: 'error' })
      .then(presenceOf)
      .catch((): Presence => ({ state: 'unnamed' }))
      .then(setPresence)
  }, [signedIn])
  return { ask, presence }
}

/** The account for the bar and its menu: the hint, and the name once asked. */
export function useAccount(): { ask: () => void; presence: Presence; signedIn: boolean } {
  const signedIn = useSignedIn()
  const { ask, presence } = usePresence(signedIn)
  return { ask, presence, signedIn }
}
