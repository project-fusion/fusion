import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * **A surface with no frame has no shadow either.**
 *
 * `plain` is set apart by nothing and `filled` by its color alone, so a sheet
 * that reads the shadow a theme gives its surfaces takes it away under both.
 * Five plain frames and a filled notification kept it, and floated in a theme
 * that sets surfaces apart by shadows. Read from the sheets, so a family that
 * starts reading the token is held to it the same day.
 */
const SOURCE = join(import.meta.dir, '..')

const sheets = readdirSync(SOURCE, { encoding: 'utf8', recursive: true })
  .filter((path) => path.endsWith('.css') && !path.includes('.examples'))
  .map((path) => ({
    path,
    sheet: readFileSync(join(SOURCE, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
  }))
  .filter(({ sheet }) => sheet.includes('var(--helix-shadow-surface)'))

/** Every declaration under a selector that names this separation. */
const declared = (sheet: string, separation: string): string =>
  [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => selector?.includes(`:host([separation="${separation}"])`))
    .map(([, , body]) => body)
    .join('\n')

describe('a surface with no frame', () => {
  const cases = sheets.flatMap(({ path, sheet }) =>
    ['filled', 'plain']
      .map((separation) => ({ body: declared(sheet, separation), path, separation }))
      .filter(({ body }) => body !== ''),
  )

  test('is found in the sheets that read the surface shadow', () => {
    expect(cases.length).toBeGreaterThanOrEqual(8)
  })

  for (const { body, path, separation } of cases) {
    test(`${path} casts no shadow under ${separation}`, () => {
      expect(body).toMatch(/(?:box-shadow|--[a-z-]+-shadow): none/)
    })
  }
})
