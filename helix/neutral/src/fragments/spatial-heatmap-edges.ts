import { fn, measured, mix, native, product, scheme, token, web } from '../style.js'
import { fragment } from '../table.js'
import visuallyHidden from './visually-hidden.js'

/**
 * What Spatial Heatmap draws round its relief: the readout, the overview,
 * the selection's count, and the table, said and not shown; the footer, its
 * first and last labels at the ends of the front edge, where they are
 * measured, and the summary between them; the words in the strip's place
 * while there is nothing to draw, the error in the danger ink; the legend
 * under the footer; a hairline on every face in print; and the legend's
 * swatches kept in forced colors. Its table takes it in where it stands in
 * its cascade.
 */
export default fragment(
  'spatial-heatmap-edges',
  {
    parts: [
      'base',
      'cell',
      'empty',
      'end',
      'error',
      'footer',
      'legend',
      'legend-high',
      'legend-low',
      'legend-swatch',
      'live',
      'loading',
      'overview',
      'selection',
      'start',
      'summary',
      'table',
    ],
    own: { legendArea: null, legendFill: null, legendPaint: null, spatialHeatmapThrough: null },
    props: ['emphasis'],
  },
  ({ on, own, rule }) => [
    on(
      ['live', 'overview', 'selection', 'table'],
      [web([rule([visuallyHidden, { margin: token('space-none') }])])],
    ),
    /* The labels stand where they are measured; the summary keeps the footer's line. */
    on('footer', [
      rule({
        color: token('color-foreground-muted'),
        fontFamily: token('font-sans'),
        fontSize: token('text-xs'),
        paddingBlockStart: token('space-xs'),
        position: 'relative',
      }),
      web([rule({ display: 'grid', minBlockSize: '1lh' })]),
      /* A phone's footer is as wide as the strip and tall enough for the labels it places. */
      native([
        rule({
          minBlockSize: measured('spatial-heatmap-footer', 0),
          minInlineSize: measured('heatmap-strip-width'),
        }),
      ]),
    ]),
    on(
      ['start', 'end'],
      [web([rule({ insetBlockStart: 0 })]), rule({ position: 'absolute', whiteSpace: 'nowrap' })],
    ),
    on('start', [web([rule({ insetInlineStart: 0 })])]),
    on('end', [web([rule({ insetInlineEnd: 0 })])]),
    on(
      ['start', 'end'],
      [
        web([
          rule(
            { part: { 'data-placed': true } },
            {
              insetBlockStart: measured('spatial-heatmap-label-y'),
              insetInlineEnd: 'auto',
              insetInlineStart: measured('spatial-heatmap-label-x'),
            },
          ),
        ]),
        native([
          rule({
            left: measured('spatial-heatmap-label-x', 0),
            top: measured('spatial-heatmap-label-y', 0),
          }),
        ]),
      ],
    ),
    on('summary', [rule({ textAlign: 'center' })]),
    on('footer', [web([rule({ part: { 'data-empty': true } }, { display: 'none' })])]),
    /* With nothing to draw, the words stand across the box, in the middle of a plot's height. */
    on(
      ['empty', 'error', 'loading'],
      [
        rule({
          color: token('color-foreground-muted'),
          fontFamily: token('font-sans'),
          fontSize: token('text-sm'),
          margin: token('space-none'),
          minBlockSize: '12em',
          textAlign: 'center',
        }),
        web([
          rule({
            display: 'grid',
            gridArea: '1 / 1',
            gridAutoFlow: 'column',
            placeContent: 'center',
          }),
        ]),
        native([rule({ alignItems: 'center', justifyContent: 'center' })]),
      ],
    ),
    /* The readings did not load: news to act on, in the danger ink. */
    on('error', [rule({ color: token('color-danger') })]),
    /* **The legend, at the trailing edge under the footer**, Heatmap's,
       copied: a swatch of each tone between the first and last thresholds,
       drawn as the cells are, with the flat cell's corner. */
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
              product(product(own.legendArea(1), own.spatialHeatmapThrough(1)), '100%'),
            ],
            'transparent',
          ),
          blockSize: '1em',
          borderRadius: product(token('radii-sm'), 0.5),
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
              [own.legendPaint, product(own.spatialHeatmapThrough(1), '100%')],
              'transparent',
            ),
          ],
        }),
        rule(
          { emphasis: 'outlined' },
          { own: { legendFill: mix(own.legendPaint, 60, token('color-background')) } },
        ),
        rule({ emphasis: 'subtle' }, { own: { legendArea: 0.2 } }),
        /* The swatches stand for the cells' tones, so they keep them in forced colors. */
        rule(
          { forcedColors: true },
          {
            forcedColorAdjust: 'none',
            outline: [token('border-thin'), 'solid', 'CanvasText'],
            outlineOffset: product(token('border-thin'), '-1'),
          },
        ),
      ]),
    ]),
    /* Print: an edge on every face, so the prisms stay countable whatever the fills come out as. */
    on({ part: 'cell', inner: '> *' }, [
      web([
        rule({ print: true }, { stroke: token('color-border'), strokeWidth: token('border-thin') }),
      ]),
    ]),
    on({ part: 'base', inner: '> *' }, [
      web([
        rule({ print: true }, { stroke: token('color-border'), strokeWidth: token('border-thin') }),
      ]),
    ]),
  ],
)
