import { fn, measured, mix, product, scheme, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * What Heatmap draws at its edges: the words in the strip's place while there
 * is nothing to draw, the error in the danger ink, the legend under the
 * footer, a hairline that keeps the cells countable on paper, and the tones
 * kept in forced colors, bound by a hairline, with the reading and a
 * selection in Highlight. Heatmap's table takes it in where it stands in its
 * cascade.
 */
export default fragment(
  'heatmap-edges',
  {
    parts: [
      'cell',
      'empty',
      'error',
      'legend',
      'legend-high',
      'legend-low',
      'legend-swatch',
      'loading',
    ],
    hooks: { cellRadius: null },
    own: { heatmapThrough: null, legendArea: null, legendFill: null, legendPaint: null },
    props: ['emphasis'],
  },
  ({ hook, on, own, rule }) => {
    const inside = product(token('border-thin'), '-1')
    const through = own.heatmapThrough(1)
    return [
      /* Under the strip, in place of the cells. */
      on(
        ['empty', 'error', 'loading'],
        [
          rule({
            color: token('color-foreground-muted'),
            fontFamily: token('font-sans'),
            fontSize: token('text-sm'),
            margin: token('space-none'),
            textAlign: 'center',
          }),
          web([rule({ display: 'grid', gridArea: '1 / 1', placeContent: 'center' })]),
        ],
      ),
      /* The readings did not load: news to act on, in the danger ink. */
      on('error', [rule({ color: token('color-danger') })]),
      /* **The legend, at the trailing edge under the footer**, as a
         contribution graph's is: the first threshold, a swatch of each tone
         at the size of the words beside it, and the last threshold. Spatial
         Heatmap's edges hold a copy. */
      on('legend', [
        web([
          rule({
            alignItems: 'center',
            color: token('color-foreground-muted'),
            display: 'flex',
            fontFamily: token('font-sans'),
            fontSize: token('text-xs'),
            fontVariantNumeric: 'tabular-nums',
            gap: token('space-2xs'),
            justifyContent: 'flex-end',
            paddingBlockStart: token('space-2xs'),
          }),
        ]),
      ]),
      on('legend-low', [web([rule({ marginInlineEnd: token('space-2xs') })])]),
      on('legend-high', [web([rule({ marginInlineStart: token('space-2xs') })])]),
      /* **The swatch is drawn as the cells are**, through the material and
         the emphasis the strip takes, and with the cell's corner, so the
         legend matches what it explains. */
      on('legend-swatch', [
        web([
          rule({
            own: { legendPaint: measured('heatmap-tone') },
            backgroundColor: fn(
              'color-mix',
              'in oklab',
              [
                /* The cells' resting fill behind the paint, which is always set
                   here: the value then names the theme's token it falls back to. */
                own.legendFill(
                  own.legendPaint(
                    scheme(token('color-surface-sunken'), token('color-surface-overlay')),
                  ),
                ),
                product(product(own.legendArea(1), through), '100%'),
              ],
              'transparent',
            ),
            blockSize: '1em',
            borderRadius: hook.cellRadius(product(token('radii-sm'), 0.5)),
            inlineSize: '1em',
          }),
          rule([{ emphasis: 'outlined' }, { emphasis: 'subtle' }], {
            boxShadow: [
              'inset',
              0,
              0,
              0,
              token('border-thin'),
              fn(
                'color-mix',
                'in oklab',
                [own.legendPaint, product(through, '100%')],
                'transparent',
              ),
            ],
          }),
          rule(
            { emphasis: 'outlined' },
            { own: { legendFill: mix(own.legendPaint, 60, token('color-background')) } },
          ),
          rule({ emphasis: 'subtle' }, { own: { legendArea: 0.2 } }),
        ]),
      ]),
      /* Printed, a hairline makes the cells countable whatever the fills come out like. */
      on('cell', [
        web([
          rule(
            { print: true },
            {
              outline: [token('border-thin'), 'solid', token('color-border')],
              outlineOffset: inside,
            },
          ),
        ]),
      ]),
      /* Forced colors keep the tones, bound by a hairline, the reading and a selection in Highlight. */
      on('cell', [
        web([
          rule(
            { forcedColors: true },
            {
              forcedColorAdjust: 'none',
              outline: [token('border-thin'), 'solid', 'CanvasText'],
              outlineOffset: inside,
            },
          ),
          rule(
            { forcedColors: true, also: { 'cell-active': true } },
            {
              outline: [token('border-thick'), 'solid', 'Highlight'],
              outlineOffset: token('border-thin'),
            },
          ),
          rule(
            { forcedColors: true, also: { 'cell-selected': true } },
            { boxShadow: ['inset', 0, 0, 0, token('border-thick'), 'Highlight'] },
          ),
        ]),
      ]),
      /* The legend's swatches stand for the cells' tones, so they keep them too. */
      on('legend-swatch', [
        web([
          rule(
            { forcedColors: true },
            {
              forcedColorAdjust: 'none',
              outline: [token('border-thin'), 'solid', 'CanvasText'],
              outlineOffset: inside,
            },
          ),
        ]),
      ]),
    ]
  },
)
