import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/* A pressed row in a menu whose highlight glides draws the press, not the
   press on top of the hover. The highlight lies under the row, so the row
   draws only the rest, and two washes of one ink stack as
   `1 - (1 - hover) (1 - rest)`. Held here as arithmetic on the sheets as
   written, since a browser spec cannot hold a pointer down: in round 19 the
   two stacked to 22.7% in light and 29% in dark against 16 and 19, and a
   destructive row's press drew its hover. */

/* A family written once in `helix/neutral` draws a generated sheet beside its element. */
const read = (path: string): string =>
  readFileSync(
    ((at) => (existsSync(at) ? at : at.replace(/\.css$/, '.generated.css')))(
      join(import.meta.dir, path),
    ),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')

const root = read('menu-root.css')
const item = read('../item/menu-item.css')
const tokens = readFileSync(join(import.meta.dir, '../../../../styles/src/tokens.ts'), 'utf8')

/** The light and dark strengths of a `light-dark()` of two foreground washes. */
const strengths = (source: string, name: string, ink = 'foreground'): [number, number] => {
  const at = source.indexOf(name)
  expect(at).toBeGreaterThan(-1)
  const found = [
    ...source
      .slice(at, at + 400)
      .matchAll(
        new RegExp(
          `(?:var\\(--helix-color-${ink}\\)|alpha\\(ref\\('color-${ink}'\\),) ([\\d.]+)`,
          'g',
        ),
      ),
  ].map((match) => Number(match[1]) / 100)
  expect(found.length).toBeGreaterThanOrEqual(2)
  return [found[0] as number, found[1] as number]
}

const stack = (under: number, over: number): number => 1 - (1 - under) * (1 - over)

describe('a press in a gliding menu', () => {
  test('a row draws the rest of the press over the hover beneath it', () => {
    const hover = strengths(tokens, "'color-hover'")
    const press = strengths(tokens, "'color-press'")
    const rest = strengths(root, '--_menu-item-glide-press:')
    expect(stack(hover[0], rest[0])).toBeCloseTo(press[0], 3)
    expect(stack(hover[1], rest[1])).toBeCloseTo(press[1], 3)
  })

  test("a destructive row draws the rest of its own press over the danger highlight's 12%", () => {
    const highlight = root.slice(root.indexOf('[part="highlight"]:where([data-tone="danger"])'))
    expect(highlight).toMatch(/var\(--helix-color-danger\) 12%/)
    const press = strengths(item, '--_menu-item-press:', 'danger')
    const rest = strengths(root, '--_menu-item-glide-press-danger:', 'danger')
    expect(stack(0.12, rest[0])).toBeCloseTo(press[0], 3)
    expect(stack(0.12, rest[1])).toBeCloseTo(press[1], 3)
  })

  test('the press reads the rest first, and a destructive press outranks its hover', () => {
    expect(item).toContain(
      '[part="item"]:where(:active) { background-color: var(--_menu-item-glide-press, var(--_menu-item-press, var(--helix-color-press))); }',
    )
    expect(item).toContain(
      ':host(:where([tone="danger"]:not([disabled]))) [part="item"]:where(:active) { background-color: var(--_menu-item-glide-press-danger, var(--_menu-item-press)); }',
    )
  })

  test('a flyout and forced colors take the whole press back', () => {
    expect(item).toMatch(
      /\[part="surface"\] ::slotted\(\*\) \{[^}]*--_menu-item-glide-press: initial;/,
    )
    const forced = root.slice(root.indexOf('@media (forced-colors: active)'))
    expect(forced).toMatch(
      /--_menu-item-glide-press: initial;\s*--_menu-item-glide-press-danger: initial;/,
    )
  })
})
