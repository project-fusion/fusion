import { expect, test } from 'bun:test'
import { homeFor } from './home'
import { SITE } from './site'

test('a name under fusion.dev that nothing serves sends its links to the site', () => {
  expect(homeFor('anything.fusion.dev')).toBe(SITE)
  expect(homeFor('a.b.fusion.dev')).toBe(SITE)
})

test('the site, previews and development keep their links on their own origin', () => {
  for (const host of [
    'fusion.dev',
    'localhost',
    'fusion-abc-fusion-dev.vercel.app',
    'fusion.dev.example.com',
  ]) {
    expect(homeFor(host)).toBe('')
  }
})
