import { mix, scheme, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * The house shape of a floating panel: what the shared floating panel sheet holds,
 * for a family whose table writes its stylesheet. The family says how wide its
 * panel is, what it holds, and where it scrolls.
 *
 * **The hooks are private, and each family points them at its own**, so a family's
 * public `--select-shadow` stays its own: `floating-border-width`,
 * `floating-border-color`, and `floating-shadow`.
 *
 * **A web sheet is drawn by the family's `sheet` entry**, from the shared sheet
 * stylesheet, and a phone's by the layer.
 */
export default fragment(
  'floating-panel',
  {
    parts: ['surface'],
    own: {
      floatingBorderColor: null,
      floatingBorderWidth: null,
      floatingBackgroundColor: null,
      floatingLine: null,
      floatingShadow: null,
    },
  },
  ({ on, own, rule }) => [
    /* The page's line as it stands outside, read on the surface below, and
       the panel's fill, which a family with a fill of its own sets on the
       surface: the line inside is mixed over it, so one value draws both. */
    on('host', [
      rule({
        own: {
          floatingBackgroundColor: token('color-surface-overlay'),
          floatingLine: token('color-border'),
        },
      }),
    ]),
    on('surface', [
      rule({
        /* **A line inside sits the step above the panel that it sits above the page**,
           as Popover's, Dialog's and Drawer's do: in dark 12% of the ink over the panel,
           where the page's line measured 1.03:1 on it. Light keeps the page's line. */
        '--helix-color-border': scheme(
          own.floatingLine,
          mix(token('color-foreground'), 12, own.floatingBackgroundColor),
        ),
        backgroundColor: own.floatingBackgroundColor,
        border: [
          own.floatingBorderWidth(token('border-floating')),
          'solid',
          own.floatingBorderColor(token('color-border-floating')),
        ],
        borderRadius: token('radii-floating'),
        boxShadow: own.floatingShadow(token('shadow-floating')),
        inset: web('auto'),
        margin: token('space-none'),
      }),
    ]),
    /* Written out: held closed by two things, each enough on its own. `[hidden]`
       is what a server sends, and `:not(:popover-open)` the browser's own closed
       state, restated since an author `display` outranks it. Two rules, as a
       browser with no `:popover-open` drops a whole list it stands in. */
    on({ part: 'surface', selector: '[part="surface"][hidden]' }, [
      web([rule({ display: 'none' })]),
    ]),
    on({ part: 'surface', selector: '[part="surface"]:not(:popover-open)' }, [
      web([rule({ display: 'none' })]),
    ]),
  ],
)
