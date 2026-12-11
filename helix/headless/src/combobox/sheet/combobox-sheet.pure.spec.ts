import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Which modules each tier's combobox entry reaches by its static imports, read
 * from source.
 *
 * **The sheet is `combobox/sheet`, so a combobox whose list always opens as a popover
 * carries none of it.** Read off the import graph, because the registry a spec
 * process shares already holds the sheet some other spec imported.
 */
const helix = fileURLToPath(new URL('../../../..', import.meta.url))

/** The source file an import names, or undefined for one outside the two tiers. */
const target = (from: string, specifier: string): string | undefined => {
  if (specifier.startsWith('.')) {
    return resolve(dirname(from), specifier).replace(/\.js$/, '.ts')
  }
  const match = /^@fusion\.dev\/helix(-headless)?\/([a-z-]+(?:\/[a-z-]+)?)$/.exec(specifier)
  return match
    ? join(helix, match[1] ? 'headless' : 'styled', 'src', match[2] as string, 'index.ts')
    : undefined
}

/** Every module `entry` reaches by a static import. */
const reached = (entry: string): Set<string> => {
  const seen = new Set<string>()
  const visit = (file: string): void => {
    if (seen.has(file) || !existsSync(file)) {
      return
    }
    seen.add(file)
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(
      /^(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
    )) {
      const next = specifier ? target(file, specifier) : undefined
      if (next) {
        visit(next)
      }
    }
  }
  visit(entry)
  return seen
}

const SHEET = join(helix, 'headless/src/combobox/sheet/combobox-sheet.ts')
const SWIPE = join(helix, 'headless/src/drawer/swipe-start.ts')

describe('the combobox sheet, an entry of its own', () => {
  for (const tier of ['headless', 'styled']) {
    test(`${tier} combobox reaches none of it`, () => {
      const graph = reached(join(helix, tier, 'src/combobox/index.ts'))
      expect(graph.size).toBeGreaterThan(1)
      expect(graph.has(SHEET)).toBe(false)
      expect(graph.has(SWIPE)).toBe(false)
    })

    test(`${tier} combobox/sheet reaches it, and the combobox`, () => {
      const graph = reached(join(helix, tier, 'src/combobox/sheet/index.ts'))
      expect(graph.has(SHEET)).toBe(true)
      expect(graph.has(join(helix, tier, 'src/combobox/root/combobox-root.ts'))).toBe(true)
    })
  }

  /* The stylesheet the neutral source writes, which a build of the styled
     tier puts in place, so this runs where one has. */
  const rootSheet = join(helix, 'styled/src/combobox/root/combobox-root.generated.css')
  test.if(existsSync(rootSheet))('the styled combobox carries none of the sheet’s styles', () => {
    const css = readFileSync(rootSheet, 'utf8')
    expect(css).not.toContain('[part="backdrop"]')
    expect(css).not.toContain(':state(sheet)')
  })
})
