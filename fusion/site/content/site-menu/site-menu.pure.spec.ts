import { expect, test } from 'bun:test'
import { isCovered, SECTIONS } from './site-menu'

/** The menus that hold a page besides their links. */
const covering = (pathname: string) =>
  SECTIONS.filter((section) => 'groups' in section && isCovered(section, pathname)).map(
    (section) => section.label,
  )

test('Developers holds the components and their pages, and nothing beside them', () => {
  expect(covering('/design/components')).toEqual(['Developers'])
  expect(covering('/design/components/button')).toEqual(['Developers'])
  expect(covering('/design/components-of-another')).toEqual([])
  expect(covering('/pricing')).toEqual([])
})
