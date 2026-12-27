import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/* **One property reaches every field's edge, and three its label.** Color, Date,
   and Time Input drew their edge from the token alone, so a theme that named
   the other fields one by one left those three with another edge beside them
   (Folio's Colors and Fonts, December 27, 2026). */

const SOURCE = join(import.meta.dirname, '..', '..')

const sheetsOf = (family: string) => {
  const folder = join(SOURCE, family, 'root')
  const code = readFileSync(join(folder, `${family}-root.ts`), 'utf8')
  return { code, css: readFileSync(join(folder, `${family}-root.css`), 'utf8') }
}

const families = readdirSync(SOURCE).filter((family) => {
  try {
    return sheetsOf(family).code.includes('field-stacked.css.js')
  } catch {
    return false
  }
})

/* The families whose control is no box with an edge to set, and Listbox, whose edge is a surface's. */
const NO_EDGE = ['checkbox-group', 'listbox', 'rating', 'slider']

describe('the properties every field shares', () => {
  test('the shared sheet reads all four', () => {
    const shared = readFileSync(join(import.meta.dirname, 'field-stacked.css'), 'utf8')
    for (const name of ['border-color', 'label-color', 'label-font-size', 'label-font-weight']) {
      expect(shared).toContain(`var(--field-${name},`)
    }
  })

  test.each(families.filter((family) => !NO_EDGE.includes(family)))(
    '%s draws its edge from the shared one',
    (family) => {
      expect(sheetsOf(family).css).toContain('var(--_field-border-color)')
      expect(sheetsOf(family).code).toContain('@cssproperty --field-border-color')
    },
  )

  test.each(families)('%s documents the label hooks', (family) => {
    expect(sheetsOf(family).code).toContain('@cssproperty --field-label-color')
    expect(sheetsOf(family).code).toContain('@cssproperty --field-label-font-size')
    expect(sheetsOf(family).code).toContain('@cssproperty --field-label-font-weight')
  })
})
