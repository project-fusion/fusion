import { expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FAMILIES, familyOf } from './families'

const SRC = join(import.meta.dir, '../../../../helix/styled/src')

/** Each tag Helix defines, with the folder of the family that defines it. */
const defined = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((file) => file.isFile() && file.name.endsWith('.ts') && !file.name.includes('.spec.'))
  .flatMap((file) => {
    const path = join(file.parentPath, file.name)
    const family = path.slice(SRC.length + 1).split('/')[0] ?? ''
    return [...readFileSync(path, 'utf8').matchAll(/^@customElement\('([^']+)'\)/gm)].map(
      ([, tag]) => ({ family, tag: tag ?? '' }),
    )
  })

test('every family of Helix can be loaded on its own', () => {
  const families = readdirSync(SRC).filter((name) => existsSync(join(SRC, name, 'index.ts')))
  expect(Object.keys(FAMILIES).sort()).toEqual(families.sort())
})

test('every tag names the family that defines it', () => {
  expect(defined.length).toBeGreaterThan(200)
  for (const { family, tag } of defined) {
    expect([tag, familyOf(tag)]).toEqual([tag, family])
  }
})

test('each family is loaded from its own path', () => {
  for (const [family, load] of Object.entries(FAMILIES)) {
    expect(load.toString()).toContain(`@fusion.dev/helix/${family}`)
  }
})

test('a tag that is not of Helix has no family', () => {
  expect(familyOf('next-route-announcer')).toBeUndefined()
  expect(familyOf('helix-unheard-of')).toBeUndefined()
})
