import { mix, native, scheme, token } from '../style.js'
import { fragment } from '../table.js'

/**
 * **What a glass or clear surface holds presses as glass does**, by a white
 * wash and a swell with none of its own ink, and what any other surface holds
 * presses as itself. The web's theme says so for every material at once. A
 * phone has no sheet above its elements, so each surface hands the three
 * tokens down. The wash is an inset edge wider than any control, so it covers one.
 */
export default fragment('glass-press', { parts: [], props: ['material'] }, ({ on, rule }) => [
  on('host', [
    native([
      rule(
        { material: ['glass', 'clear'] },
        {
          '--helix-material-inner-press-ink': '0%',
          '--helix-material-inner-press-scale': token('material-press-scale'),
          '--helix-material-inner-press-wash': [
            'inset',
            0,
            0,
            0,
            '1000px',
            scheme(mix('#ffffff', 40, 'transparent'), mix('#ffffff', 21, 'transparent')),
          ],
        },
      ),
      rule(
        { material: { not: ['glass', 'clear'] } },
        {
          '--helix-material-inner-press-ink': '100%',
          '--helix-material-inner-press-scale': 1,
          '--helix-material-inner-press-wash': ['inset', 0, 0, 0, 0, 'transparent'],
        },
      ),
    ]),
  ]),
])
