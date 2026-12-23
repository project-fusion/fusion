import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/* A control that sits on glass or clear without carrying it presses as glass
   does: a white wash over a clear ground and a swell, where its own ink wash
   darkened it while the surface under it brightened (light 224 to 188, round
   19). Decided by the owner on December 9, 2026. Glass and clear hand their
   controls the press through `material-inner-press-*`; an opaque or frosted
   surface hands it back. Measured in Chrome with the change, rest, hover and
   held: on a glass Card light 217, 199, 232 and dark 38, 64, 84 with a 1.06
   swell; on a solid Card inside it and on a frosted Card, the control's own
   press as before. Held here as written. */

/* A family written once in `helix/neutral` draws a generated sheet beside its element. */
const read = (path: string): string =>
  readFileSync(
    ((path) => (existsSync(path) ? path : path.replace(/\.css$/, '.generated.css')))(
      join(import.meta.dir, path),
    ),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')

const tokens = readFileSync(join(import.meta.dir, '../../../../styles/src/tokens.ts'), 'utf8')
const modes = read('../../../../styles/src/_modes.css')

describe('the press of a control on glass', () => {
  test('is nothing of its own by default', () => {
    expect(tokens).toMatch(/'material-inner-press-ink',\s*percent\(100\)/)
    expect(tokens).toMatch(
      /'material-inner-press-wash',\s*inset\(shadow\(\[0, 0, 0, 0\], transparent\)\)/,
    )
    expect(tokens).toMatch(/'material-inner-press-scale',\s*1,/)
  })

  test('is the glass press on glass and on clear', () => {
    for (const material of ['glass', 'clear']) {
      const block = modes.slice(modes.indexOf(`[data-material="${material}"] {`))
      const body = block.slice(0, block.indexOf('}'))
      expect(body).toContain('--helix-material-inner-press-ink: 0%;')
      expect(body).toContain(
        '--helix-material-inner-press-scale: var(--helix-material-press-scale);',
      )
      expect(body).toContain('--helix-material-inner-press-wash: inset 0 0 0 100vmax light-dark(')
    }
  })

  test('is handed back by an opaque or a frosted surface, and Icon Button is no surface', () => {
    const at = modes.indexOf(
      ':not([material="glass"], [material="clear"]), [data-material="frosted"], [data-material="solid"] {',
    )
    expect(at).toBeGreaterThan(-1)
    const list = modes.slice(modes.lastIndexOf(':where(', at), at)
    expect(list).toContain('helix-card')
    expect(list).not.toContain('helix-icon-button')
    expect(modes.slice(at)).toContain('--helix-material-inner-press-ink: 100%;')
  })

  test('draws on Button and on an Icon Button that carries no material, solid and raised aside', () => {
    expect(read('button-root.css')).toContain(
      ':host(:where(:not(:disabled):not([emphasis="solid"]))) [part="button"]:where(:active) { box-shadow: var(--helix-material-inner-press-wash); scale: var(--helix-material-inner-press-scale); }',
    )
    expect(read('../../icon-button/root/icon-button-root.css')).toContain(
      ':host(:where(:not(:disabled):not([emphasis="solid"]):not([material]):not([raised]))) [part="button"]:where(:active) { box-shadow: var(--helix-material-inner-press-wash); scale: var(--helix-material-inner-press-scale); }',
    )
  })
})
