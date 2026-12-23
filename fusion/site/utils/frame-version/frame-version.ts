/*
 * Which version of the preview's script this build serves.
 *
 * The address of `frame.js` carries a hash of its contents, so a browser can
 * keep it for a year at the address that names what is served, and at no other.
 */
import { existsSync, readFileSync } from 'node:fs'
import type { NextConfig } from 'next'

type HeaderRule = Awaited<ReturnType<NonNullable<NextConfig['headers']>>>[number]

/** The version `frame.html` asks `frame.js` for, or none where it names none. */
export const versionIn = (html: string): string | undefined =>
  html.match(/frame\.js\?v=([0-9a-f]+)/)?.[1]

/**
 * The rule that keeps `frame.js` for a year, at the address of this build's
 * version. With no version, or an older one, the address is not matched and
 * the browser checks each time, as it does for any file: what comes back there
 * is this build's script under another name.
 *
 * @param file - The built `frame.html`. Without it there is no rule.
 */
export const frameScriptRules = (file: string): HeaderRule[] => {
  const version = existsSync(file) ? versionIn(readFileSync(file, 'utf8')) : undefined
  return version
    ? [
        {
          has: [{ key: 'v', type: 'query', value: version }],
          headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
          source: '/sandbox/frame.js',
        },
      ]
    : []
}
