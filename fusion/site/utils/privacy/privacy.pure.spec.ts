import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { contentPolicy, directivesOf } from '../content-policy/content-policy'

/*
 * **The Privacy Policy lists what the site's code keeps in a browser.** On
 * December 22, 2026 it still said "no cookies" and named three of the five
 * values in local storage. These read the code and the page, and fail when
 * one names something the other does not.
 */

const SITE = join(import.meta.dir, '../..')
const POLICY = readFileSync(join(SITE, '../docs/insights/content/privacy.mdx'), 'utf8')

const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

/** The site's own source, by path, with its comments taken out. */
const sources = new Map(
  ['app', 'components', 'content', 'preview', 'utils'].flatMap((folder) =>
    readdirSync(join(SITE, folder), { recursive: true, withFileTypes: true })
      .filter((one) => one.isFile() && /\.tsx?$/.test(one.name))
      .filter((one) => !/\.(spec|generated)\.tsx?$/.test(one.name))
      .map((one) => join(one.parentPath, one.name))
      .map((path) => [relative(SITE, path), code(readFileSync(path, 'utf8'))] as const),
  ),
)

/** What a constant holds, wherever the site declares it. */
const constants = new Map(
  [...sources.values()].flatMap((text) =>
    [...text.matchAll(/\bconst (\w+)(?:: string)? = '([^']*)'/g)].map(
      (found) => [found[1] ?? '', found[2] ?? ''] as const,
    ),
  ),
)

const USE = /localStorage\.(?:get|set|remove)Item\(\s*(?:\$\{JSON\.stringify\(\s*)?(\w+|'[^']*')/g

/** Every local storage key `text` uses, with an import's `as` undone. */
function keysIn(text: string): (string | undefined)[] {
  return [...text.matchAll(USE)].map(([, name = '']) => {
    if (name.startsWith("'")) {
      return name.slice(1, -1)
    }
    const original = text.match(new RegExp(`\\b(\\w+) as ${name}\\b`))?.[1]
    return constants.get(original ?? name)
  })
}

const sorted = (values: Iterable<string | undefined>) => [...new Set(values)].sort()

describe('the Privacy Policy', () => {
  test('lists every value the site keeps in local storage, and no other', () => {
    const used = sorted([...sources.values()].flatMap(keysIn))
    const listed = sorted([...POLICY.matchAll(/^\| `([^`]+)` \|/gm)].map((found) => found[1]))
    expect(used.length).toBeGreaterThan(0)
    expect(listed).toEqual(used)
  })

  test('is checked against every use of local storage, so none is read in a way this misses', () => {
    for (const [path, text] of sources) {
      const uses = text.match(/localStorage/g)?.length ?? 0
      expect({ path, read: keysIn(text).filter(Boolean).length }).toEqual({ path, read: uses })
    }
  })

  test('names the one cookie the site reads, which only the account menu reads', () => {
    const readers = [...sources].filter(([, text]) => text.includes('document.cookie'))
    expect(readers.map(([path]) => path)).toEqual(['components/site-account/site-account.ts'])
    const hint = readers[0]?.[1].match(/HINT = '([^']+)'/)?.[1]
    const named = sorted([...POLICY.matchAll(/`(\w+_\w+)`/g)].map((found) => found[1]))
    expect(named).toEqual(sorted([hint]))
  })

  test('is right that the site sets no cookie and keeps nothing any other way', () => {
    const other =
      /document\.cookie\s*=[^=]|cookieStore|next\/headers['"].*cookies|cookies\(\)|\.cookies\.set|set-cookie|sessionStorage|indexedDB|caches\.open|view-key/i
    const found = [...sources].filter(([, text]) => other.test(text)).map(([path]) => path)
    expect(found).toEqual([])
  })

  test('names every outside service a page may reach', () => {
    const services: Record<string, string> = {
      'https://app.fusion.dev': 'app.fusion.dev',
      'https://basemap.nationalmap.gov': 'The U.S. Geological Survey',
      'https://console.fusion.dev': 'outage emails',
      'https://s3.amazonaws.com/elevation-tiles-prod/': 'Amazon Web Services',
      'https://tiles.fusion.dev': 'tiles.fusion.dev',
      'https://tiles.openfreemap.org': 'OpenFreeMap',
    }
    const hosts = sorted(
      [...directivesOf(contentPolicy(false)).values()]
        .flat()
        .filter((source) => source.startsWith('https:')),
    )
    expect(hosts.length).toBeGreaterThan(0)
    expect(hosts.filter((host) => !Object.hasOwn(services, host ?? ''))).toEqual([])
    for (const name of Object.values(services)) {
      expect(POLICY).toContain(name)
    }
  })
})
