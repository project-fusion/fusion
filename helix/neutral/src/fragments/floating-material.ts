import { fn, token } from '../style.js'
import { fragment } from '../table.js'

/**
 * The material a floating panel is drawn in, for every family that takes in
 * `floating-panel` and has a `material` of its own, so a Select's list under a
 * Glass theme is glass too. `glass` is the page's translucent ground over the
 * theme's blur, `frosted` the same pair turned up, and `clear` draws `glass`
 * because a list holds text. Taken in after `floating-panel`.
 */
export default fragment(
  'floating-material',
  {
    parts: ['surface'],
    own: { floatingBackgroundColor: null },
    props: ['material'],
  },
  ({ on, rule }) => [
    on('surface', [
      rule(
        { material: ['glass', 'clear'] },
        {
          backdropFilter: token('material-backdrop'),
          own: { floatingBackgroundColor: token('material-panel') },
        },
      ),
      rule(
        { material: 'frosted' },
        {
          backdropFilter: fn('blur', token('material-blur-lg')),
          own: { floatingBackgroundColor: token('material-translucent-strong') },
        },
      ),
    ]),
  ],
)
