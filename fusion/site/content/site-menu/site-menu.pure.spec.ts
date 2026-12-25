import { expect, test } from 'bun:test'
import { isCovered, SECTIONS } from './site-menu'

/** The menus that hold a page besides their links. */
const covering = (pathname: string) =>
  SECTIONS.filter((section) => 'groups' in section && isCovered(section, pathname)).map(
    (section) => section.label,
  )

test('Developers holds the docs, the components, and their pages, and nothing beside them', () => {
  for (const pathname of [
    '/design/components',
    '/design/components/button',
    '/design/docs/introduction',
    '/cortex/docs/team-memory',
    '/folio/docs/getting-started',
  ]) {
    expect(covering(pathname)).toEqual(['Developers'])
  }
  for (const pathname of ['/design/components-of-another', '/cortex', '/folio', '/pricing']) {
    expect(covering(pathname)).toEqual([])
  }
})
