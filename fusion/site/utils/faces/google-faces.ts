import { createHash } from 'node:crypto'
import { GOOGLE_FACES } from '@/content/faces/faces.generated'
import { FACE_SAMPLE, faceSlug } from './faces'

/**
 * Reads the theme builder's typefaces from Google, for the route that serves
 * them.
 *
 * **Nothing a visitor sends becomes part of an address.** A family is looked
 * up in the builder's own list, and what is asked for is built from the row it
 * finds. A font file is named by a hash of its address, and served only when
 * Google's stylesheet for that family names an address with that hash.
 */

const SHEETS = 'https://fonts.googleapis.com/css2'
const FILES = 'https://fonts.gstatic.com'

/** How long Google may take for one visitor's request, every fetch it needs included, in milliseconds. */
const PATIENCE = 5000

/** The most a stylesheet may hold, in bytes. Noto Serif TC's, the longest measured, is 376 kB. */
const SHEET_LIMIT = 1_000_000

/** The most a font file may hold, in bytes, under the 4.5 MB a response here can carry. */
const FILE_LIMIT = 4_000_000

/** How long a stylesheet read from Google is kept, in seconds. */
const DAY = 86_400

/**
 * A current browser's name, and the same one for every reader. Google sends
 * WOFF2 cut into ranges to a browser it knows, and one large TrueType file to
 * one it does not.
 */
const BROWSER =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

const ROWS = new Map(GOOGLE_FACES.map((row) => [faceSlug(row[0]), row] as const))

/** The body, or nothing where Google refused, took too long, sent us elsewhere, or sent too much. */
async function read(
  address: string,
  limit: number,
  signal: AbortSignal,
  keep: boolean,
): Promise<Buffer | undefined> {
  try {
    const response = await fetch(address, {
      headers: { 'user-agent': BROWSER },
      redirect: 'error',
      signal,
      ...(keep ? { next: { revalidate: DAY } } : { cache: 'no-store' }),
    })
    if (!response.ok || !response.body) {
      return undefined
    }
    /* Counted as it arrives, since a length a server declares need not be true. */
    const parts: Uint8Array[] = []
    let size = 0
    for await (const part of response.body) {
      size += part.byteLength
      if (size > limit) {
        return undefined
      }
      parts.push(part)
    }
    return Buffer.concat(parts)
  } catch {
    return undefined
  }
}

/** Every address a stylesheet loads. */
const ADDRESS = /url\(\s*["']?([^"')]+)["']?\s*\)/g

/** Google's stylesheet for a family, or nothing where it names any host but Google's own for files. */
async function sheet(
  slug: string,
  signal: AbortSignal,
  sample: boolean,
): Promise<string | undefined> {
  const row = ROWS.get(slug)
  if (!row) {
    return undefined
  }
  const [family, weights] = row
  const asked = new URLSearchParams({
    display: 'swap',
    family: `${family}:wght@${sample ? weights.split(';')[0] : weights}`,
    ...(sample ? { text: FACE_SAMPLE } : {}),
  })
  const css = (await read(`${SHEETS}?${asked}`, SHEET_LIMIT, signal, true))?.toString('utf8')
  if (!css?.includes('@font-face')) {
    return undefined
  }
  const google = [...css.matchAll(ADDRESS)].every(
    ([, address = '']) => URL.canParse(address) && new URL(address).origin === FILES,
  )
  return google ? css : undefined
}

/** A font file, or nothing where what came back does not start as WOFF2 does. */
async function woff2(
  address: string,
  signal: AbortSignal,
  keep: boolean,
): Promise<Buffer | undefined> {
  const font = await read(address, FILE_LIMIT, signal, keep)
  return font?.subarray(0, 4).toString('latin1') === 'wOF2' ? font : undefined
}

/** A font file's name here, from its address at Google, which changes with each version. */
const nameOf = (address: string): string =>
  createHash('sha256').update(address).digest('hex').slice(0, 20)

/** Whether the builder offers a family by this name. */
export const isFace = (slug: string): boolean => ROWS.has(slug)

/** The stylesheet for a whole family, each file named on this site. */
export async function faceStyles(slug: string): Promise<string | undefined> {
  const css = await sheet(slug, AbortSignal.timeout(PATIENCE), false)
  return css?.replace(ADDRESS, (_, address: string) => `url(${nameOf(address)}.woff2)`)
}

/**
 * The stylesheet for a sample, with its font written into it: about 1 kB for
 * two letters, and one request where two were needed.
 */
export async function sampleStyles(slug: string): Promise<string | undefined> {
  const signal = AbortSignal.timeout(PATIENCE)
  const css = await sheet(slug, signal, true)
  const address = css && [...css.matchAll(ADDRESS)][0]?.[1]
  const font = address ? await woff2(address, signal, true) : undefined
  return font && css?.replace(ADDRESS, `url(data:font/woff2;base64,${font.toString('base64')})`)
}

/** The font file a family's stylesheet gives this name to. */
export async function faceFile(slug: string, name: string): Promise<Buffer | undefined> {
  const signal = AbortSignal.timeout(PATIENCE)
  const css = await sheet(slug, signal, false)
  const address =
    css && [...css.matchAll(ADDRESS)].find(([, one = '']) => nameOf(one) === name)?.[1]
  return address ? woff2(address, signal, false) : undefined
}
