import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/* The reader's preferences that set tokens, held where the order a page loads
   the files in cannot undo them. On fusion.dev the build loaded `tokens.css`
   after `base.css`, and every preference `base.css` set on a token was set
   back: measured December 9, 2026, with reduced motion on, the home page ran
   200ms transitions and swelled the glass thumb by 1.06. */

const styles = join(import.meta.dir, '../../../../styles/src')
const uncommented = (name: string): string =>
  readFileSync(join(styles, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** Every top-level `@media` block: its query and its body. */
const mediaBlocks = (css: string): { body: string; query: string }[] =>
  [...css.matchAll(/@media([^{]+)\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g)].map(
    ([, query = '', body = '']) => ({ body, query: query.trim() }),
  )

describe('the preferences that set tokens', () => {
  test('are not in base.css, where a page loading tokens.css after it undoes them', () => {
    /* The tokens' own selectors, and the surfaces `_modes.css` turns the
       glass thumb on for. A block in `base.css` setting a `--helix-*` on one
       of these wins only while `base.css` loads second. */
    const owned =
      /(^|,)\s*(:root|\[data-helix-theme\]|\[(data-)?material="(glass|clear)"\])\s*(,|\{)/m
    const offending = mediaBlocks(uncommented('base.css')).flatMap(({ body, query }) =>
      [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(
          ([, selector = '', rules = '']) => owned.test(`${selector}{`) && /--helix-/.test(rules),
        )
        .map(([, selector = '']) => `@media ${query} ${selector.trim()}`),
    )
    expect(offending).toEqual([])
  })

  test('are in _preferences.css: reduced motion, and glass going solid', () => {
    const blocks = mediaBlocks(uncommented('_preferences.css'))
    const all = blocks.map(({ body }) => body).join(' ')
    expect(blocks.some(({ query }) => query.includes('(prefers-reduced-motion: reduce)'))).toBe(
      true,
    )
    expect(all).toContain('--helix-duration-normal: 0.01ms')
    expect(all).toContain('--helix-material-press-scale: 1')
    expect(all).toContain('--helix-material-backdrop: none')
    expect(all).toContain('--helix-material-thumb-through: 0%')
  })

  /* The generated file is a build output, so this reads it where the build
     has run, which is every run in CI. */
  test.skipIf(!existsSync(join(styles, 'tokens.css')))(
    'which the token layer writes after the tokens, in the same file',
    () => {
      const tokens = readFileSync(join(styles, 'tokens.css'), 'utf8')
      const block = tokens.indexOf('--helix-duration-normal: var(')
      const reduced = tokens.indexOf('--helix-duration-normal: 0.01ms')
      const solid = tokens.indexOf('--helix-material-backdrop: none')
      expect(block).toBeGreaterThan(-1)
      expect(reduced).toBeGreaterThan(block)
      expect(solid).toBeGreaterThan(block)
    },
  )
})
