import viewportControls from '../../../fragments/viewport-controls.js'
import {
  difference,
  first,
  fn,
  hookOf,
  inherited,
  list,
  measured,
  mix,
  native,
  product,
  quotient,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Graph's styled tier: the drawing with its controls, and the list of notes
 * beside it, which moves below the drawing where the frame is narrower than
 * 40rem. The selected note leads the list on a surface of its own, and the
 * notes linked to it are named by how they link. With `no-panel` the drawing
 * takes the whole frame, and a button among the controls opens the search
 * and the list over its end.
 *
 * **The web keeps the shared viewport sheet** for the controls, their
 * corner, the gesture hint and fullscreen, which Map and Canvas read too; a
 * phone takes the same from the `viewport-controls` fragment. **A phone
 * draws the picture**: each link and note in the color core's picture names,
 * worked out from the theme as the snapshot's `color-mix()` writes it, and
 * the names as words over the drawing.
 *
 * **Web only:** the renderer's box, the layout's settling and its stop
 * button, fullscreen, the gestures a page shares, printing, and forced
 * colors.
 */
export default styles(
  root,
  {
    prefix: 'graph',
    hooks: {
      backgroundColor: token('color-surface-sunken'),
      blockSize: '32rem',
      borderColor: token('color-border'),
      noteHoverColor: token('color-hover'),
      notePaddingInline: token('space-xs'),
      noteRelationColor: token('color-foreground-muted'),
      noteSelectedBackgroundColor: token('color-surface-sunken'),
      noteSelectedWeight: token('weight-semibold'),
      noteText: token('text-sm'),
      panelBackgroundColor: token('color-surface'),
      panelColor: token('color-foreground'),
      panelSize: '18rem',
    },
    own: { graphSwatch: null, graphWash: null },
    stylesheet: 'graph/root/graph-root.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule }) => {
    const controlGround = first(
      inherited('viewport-control-background-color'),
      token('color-surface-overlay'),
    )
    return [
      include(viewportControls),
      /* The notes button, a raised square in the zoom stack's column, after
         the zoom controls, as the fragment draws them. */
      on('notes-toggle', [
        native([
          rule({
            alignItems: 'center',
            backgroundColor: first(
              inherited('viewport-control-background-color'),
              token('color-surface-overlay'),
            ),
            blockSize: token('size-target'),
            borderColor: token('color-border'),
            borderRadius: token('radii-sm'),
            borderStyle: 'solid',
            borderWidth: token('border-floating'),
            boxShadow: token('shadow-floating'),
            color: token('color-foreground'),
            display: 'flex',
            inlineSize: token('size-target'),
            justifyContent: 'center',
            '--icon-size': product(token('size-target'), 0.5),
          }),
          rule({ gridColumn: 1, gridRow: 3 }),
          rule({ nth: 7 }, { gridColumn: 4 }),
        ]),
      ]),
      on('host', [web([rule({ display: 'contents' })])]),
      /* **A frame of its own**, and its own size container: the list moves
         below the drawing where the frame is narrow, whatever the page is. */
      on('region', [
        rule({
          backgroundColor: hook.backgroundColor,
          blockSize: hook.blockSize,
          border: [token('border-thin'), 'solid', hook.borderColor],
          borderRadius: token('radii-md'),
          boxSizing: 'border-box',
          display: 'grid',
          gridTemplateRows: ['auto', 'minmax(0, 1fr)', 'auto'],
          overflow: 'hidden',
          position: 'relative',
          web: { containerType: 'inline-size' },
        }),
      ]),
      on('body', [
        rule({
          display: 'grid',
          gridTemplateColumns: ['minmax(0, 1fr)', hook.panelSize],
          minBlockSize: 0,
        }),
      ]),
      on('stage', [
        rule({ isolation: 'isolate', minBlockSize: 0, overflow: 'hidden', position: 'relative' }),
      ]),
      on('viewport', [rule({ inset: 0, position: 'absolute' })]),
      /* **While it loads and has not been drawn, the drawing pulses**, Skeleton's
         pulse over the box the renderer draws in, with no words: a graph waiting on
         its model showed 3 to 5 seconds of empty ground. Held still where the
         reader asked for less motion. */
      on(
        {
          part: 'viewport',
          selector: ':host(:state(loading):not(:state(ready))) [part="viewport"]::before',
        },
        [
          web([
            rule({
              animation: [
                'helix-graph-pulse',
                hookOf('skeleton', 'duration', product(token('duration-slow'), 4)),
                token('easing-cycle'),
                'infinite',
              ],
              backgroundColor: hookOf('skeleton', 'color', token('color-wash-md')),
              content: '""',
              inset: 0,
              pointerEvents: 'none',
              position: 'absolute',
            }),
            rule({ reducedMotion: true }, { animation: 'none' }),
          ]),
        ],
      ),
      keyframes('helix-graph-pulse', { '50%': { opacity: 0.4 } }),
      on({ part: 'viewport', selector: '[part="viewport"] ::slotted(*)' }, [
        web([rule({ blockSize: '100%', inlineSize: '100%' })]),
      ]),
      on('panel', [
        rule({
          backgroundColor: hook.panelBackgroundColor,
          borderInlineStart: [token('border-thin'), 'solid', token('color-border')],
          color: hook.panelColor,
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gridTemplateRows: ['auto', 'minmax(0, 1fr)'],
          minBlockSize: 0,
        }),
      ]),
      /* **Below the drawing where the frame is narrow**, the drawing above it
         still there to point at. */
      on('body', [
        rule(
          { inlineSize: { below: '40rem' } },
          {
            gridTemplateColumns: 'minmax(0, 1fr)',
            gridTemplateRows: ['minmax(0, 3fr)', 'minmax(0, 2fr)'],
          },
        ),
      ]),
      on('panel', [
        rule(
          { inlineSize: { below: '40rem' } },
          {
            borderBlockStart: [token('border-thin'), 'solid', token('color-border')],
            borderInlineStart: 'none',
          },
        ),
      ]),
      /* **A phone lays the frame out in flex boxes**, the grid's rows and
         columns as shares: the header, the body taking the rest, and the
         footer; the drawing beside the list, or three fifths of the body
         above the list's two where the frame is narrow; and in the panel the
         search over the list, which takes the rest. */
      on('region', [native([rule({ display: 'flex', flexDirection: 'column' })])]),
      on('body', [
        native([
          rule({ display: 'flex', flexBasis: 0, flexDirection: 'row', flexGrow: 1, flexShrink: 1 }),
          rule({ inlineSize: { below: '40rem' } }, { flexDirection: 'column' }),
        ]),
      ]),
      /* **The drawing keeps its room at a large text size**, where the frame's
         height becomes the least it is and grows with the list: the drawing
         holds nothing that sizes it. */
      on('stage', [
        native([rule({ flexBasis: 0, flexGrow: 1, flexShrink: 1, minBlockSize: '16rem' })]),
      ]),
      on('panel', [
        native([
          rule({ display: 'flex', flexDirection: 'column', inlineSize: hook.panelSize }),
          rule(
            { inlineSize: { below: '40rem' } },
            { flexBasis: 0, flexGrow: 2, flexShrink: 1, inlineSize: 'auto' },
          ),
        ]),
      ]),
      on('stage', [native([rule({ inlineSize: { below: '40rem' } }, { flexGrow: 3 })])]),
      on('list', [
        native([
          rule({ flexBasis: 0, flexGrow: 1, flexShrink: 1 }),
          rule({ empty: true }, { display: 'none' }),
        ]),
      ]),
      /* **With `no-panel` the drawing takes the frame**, the search and the
         list open over its end, on the floating surface a menu opens on. */
      on('body', [
        rule(
          { noPanel: true },
          {
            gridTemplateColumns: 'minmax(0, 1fr)',
            gridTemplateRows: 'minmax(0, 1fr)',
            position: 'relative',
          },
        ),
      ]),
      on('panel', [
        rule(
          { noPanel: true },
          {
            border: [token('border-floating'), 'solid', token('color-border')],
            borderRadius: token('radii-sm'),
            boxShadow: token('shadow-floating'),
            inlineSize: fn(
              'min',
              hook.panelSize,
              difference('100%', product(token('space-sm'), 2)),
            ),
            insetBlock: token('space-sm'),
            insetInlineEnd: token('space-sm'),
            overflow: 'hidden',
            position: 'absolute',
            zIndex: token('layer-raised'),
          },
        ),
        /* Clear of a Stage's panels, as the controls are. */
        web([
          rule(
            { noPanel: true },
            {
              marginBlock: [
                first(inherited('viewport-inset-top'), '0px'),
                first(inherited('viewport-inset-bottom'), '0px'),
              ],
              marginInlineEnd: first(inherited('viewport-inset-end'), '0px'),
            },
          ),
        ]),
        rule({ noPanel: true, hidden: true }, { display: 'none' }),
        /* The floating notes settle in and fade out, as a popover's panel does,
           instead of appearing in one frame over the graph. */
        web([
          rule(
            { noPanel: true },
            {
              transition: list(
                ['opacity', token('duration-normal'), token('easing-decelerate')],
                ['scale', token('duration-normal'), token('easing-decelerate')],
                ['display', token('duration-fast'), 'allow-discrete'],
              ),
            },
          ),
          rule(
            { noPanel: true, hidden: true },
            {
              opacity: 0,
              scale: 0.96,
              transition: list(
                ['opacity', token('duration-fast'), token('easing-accelerate')],
                ['scale', token('duration-fast'), token('easing-accelerate')],
                ['display', token('duration-fast'), 'allow-discrete'],
              ),
            },
          ),
          rule({ noPanel: true, startingStyle: true }, { opacity: 0, scale: 0.96 }),
        ]),
      ]),
      on(
        {
          part: 'controls',
          selector:
            ':host([no-panel]) [part="body"]:has([part="panel"]:not([hidden])) [part="controls"]',
        },
        [
          web([
            rule({
              insetInlineEnd: sum(fn('min', hook.panelSize, '100%'), product(token('space-sm'), 2)),
            }),
          ]),
        ],
      ),
      on('notes-toggle', [web([rule({ gridArea: 'notes' })])]),
      on({ part: 'notes-toggle', inner: 'svg' }, [
        web([rule({ blockSize: '1em', inlineSize: '1em' })]),
      ]),
      /* Written out: the cluster's areas with the notes button, which the
         shared viewport sheet lays out without it, as that sheet asks. */
      on(
        {
          part: 'controls',
          selector: '[part="controls"]:has([part="notes-toggle"]):not(:has([part="pan-up"]))',
        },
        [web([rule({ gridTemplateAreas: ['"zoomin"', '"zoomout"', '"notes"', '"full"'] })])],
      ),
      on(
        {
          part: 'controls',
          selector: '[part="controls"]:has([part="notes-toggle"]):has([part="pan-up"])',
        },
        [
          web([
            rule({
              gridTemplateAreas: [
                '".      up    .      zoomin"',
                '"start  .     end    zoomout"',
                '".      down  .      notes"',
                '".      .     .      full"',
              ],
            }),
          ]),
        ],
      ),
      /* **The legend over the drawing**, at the start of its foot, clear of
         the controls' column at its end, wrapping upward where its groups are
         many. */
      on('legend', [
        rule({
          display: 'flex',
          flexWrap: 'wrap',
          gap: token('space-2xs'),
          insetBlockEnd: token('space-sm'),
          insetInlineStart: token('space-sm'),
          position: 'absolute',
        }),
        /* **On a wide frame the legend clears only its own corner**, and shares
           the bottom row with a Stage panel in the center or at the other end:
           cleared by the whole bottom edge, it sat a row above a pause panel it
           did not touch. It stops a gap short of that panel, by the room Stage
           writes for the corner, and wraps upward only where its groups do not
           fit in that room. A frame with no Stage keeps the whole edge and the
           full width. The table has no wide-frame condition, so the wide values
           are the legend's own and a narrow frame puts back the whole edge,
           below: a narrow frame folds Stage's panels into its sheet. */
        web([
          rule({
            marginBlockEnd: first(
              inherited('viewport-inset-bottom-start-block'),
              inherited('viewport-inset-bottom'),
              '0px',
            ),
            marginInline: [
              sum(
                first(inherited('viewport-inset-start'), '0px'),
                first(inherited('viewport-inset-bottom-start-inline'), '0px'),
              ),
              first(inherited('viewport-inset-end'), '0px'),
            ],
            maxInlineSize: fn(
              'min',
              difference(
                difference('100%', product(token('space-sm'), 3)),
                token('size-control-sm'),
              ),
              difference(
                difference(
                  difference(
                    first(inherited('viewport-room-bottom-start'), '100vw'),
                    token('space-sm'),
                  ),
                  first(inherited('viewport-inset-start'), '0px'),
                ),
                first(inherited('viewport-inset-bottom-start-inline'), '0px'),
              ),
            ),
          }),
          rule(
            { controlsPlacement: 'bottom-start' },
            {
              marginBlockEnd: first(
                inherited('viewport-inset-bottom-end-block'),
                inherited('viewport-inset-bottom'),
                '0px',
              ),
              marginInline: [
                first(inherited('viewport-inset-start'), '0px'),
                sum(
                  first(inherited('viewport-inset-end'), '0px'),
                  first(inherited('viewport-inset-bottom-end-inline'), '0px'),
                ),
              ],
              maxInlineSize: fn(
                'min',
                difference(
                  difference('100%', product(token('space-sm'), 3)),
                  token('size-control-sm'),
                ),
                difference(
                  difference(
                    difference(
                      first(inherited('viewport-room-bottom-end'), '100vw'),
                      token('space-sm'),
                    ),
                    first(inherited('viewport-inset-end'), '0px'),
                  ),
                  first(inherited('viewport-inset-bottom-end-inline'), '0px'),
                ),
              ),
            },
          ),
          rule(
            { inlineSize: { below: '40rem' } },
            {
              marginBlockEnd: first(inherited('viewport-inset-bottom'), '0px'),
              marginInline: [
                first(inherited('viewport-inset-start'), '0px'),
                first(inherited('viewport-inset-end'), '0px'),
              ],
              maxInlineSize: difference(
                difference('100%', product(token('space-sm'), 3)),
                token('size-control-sm'),
              ),
            },
          ),
        ]),
        /* One row that scrolls where the frame is narrow, padded by the space
           it is moved in by, so the shadows and the focus ring are whole. */
        rule(
          { inlineSize: { below: '40rem' } },
          {
            flexWrap: 'nowrap',
            insetBlockEnd: difference(token('space-sm'), token('space-2xs')),
            insetInlineStart: difference(token('space-sm'), token('space-2xs')),
            overflowX: 'auto',
            padding: token('space-2xs'),
            web: { scrollbarWidth: 'none' },
          },
        ),
        /* **Faded at the edge it scrolls past, while there is more to scroll**,
           so a group cut by the edge reads as more to come rather than a chip
           broken in half (390, round 25). Driven by its own scroll: a legend
           that fits has no scroll timeline, so the fade stays at nothing, and at
           the far end it goes. Kept where the reader asked for less motion: the
           fade follows the scroll and nothing moves on its own. */
        web([
          rule(
            { inlineSize: { below: '40rem' } },
            {
              animation: ['helix-graph-legend-fade', 'linear', 'both'],
              animationTimeline: fn('scroll', 'self inline'),
              maskImage: fn(
                'linear-gradient',
                'to right',
                ['#000', difference('100%', measured('_legend-fade'))],
                'transparent',
              ),
            },
          ),
          rule(
            { inlineSize: { below: '40rem' }, reducedMotion: true },
            { animationDuration: 'auto' },
          ),
        ]),
        rule({ controlsPlacement: 'bottom-start' }, { insetInline: ['auto', token('space-sm')] }),
      ]),
      on({ part: 'legend', selector: '[part="legend"]:dir(rtl)' }, [
        web([
          rule(
            { inlineSize: { below: '40rem' } },
            {
              maskImage: fn(
                'linear-gradient',
                'to left',
                ['#000', difference('100%', measured('_legend-fade'))],
                'transparent',
              ),
            },
          ),
        ]),
      ]),
      /* **On a narrow frame the controls float at the bottom end, in a row**,
         just above the legend where there is one, so the drawing keeps its
         whole width: a column in the top corner took a sixth of a phone's
         width from the whole height of the drawing (radial review, December
         13, 2026). A frame that names its own corner keeps it, and pan
         buttons keep their cross. */
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([controls-placement])) [part="controls"]:not(:has([part="pan-up"]))',
        },
        [
          web([
            rule(
              { inlineSize: { below: '40rem' } },
              {
                gridTemplateAreas: '"zoomin zoomout full"',
                insetBlock: ['auto', token('space-sm')],
                insetInline: ['auto', token('space-sm')],
              },
            ),
          ]),
        ],
      ),
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([controls-placement])) [part="controls"]:has([part="notes-toggle"]):not(:has([part="pan-up"]))',
        },
        [
          web([
            rule(
              { inlineSize: { below: '40rem' } },
              { gridTemplateAreas: '"zoomin zoomout notes full"' },
            ),
          ]),
        ],
      ),
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([controls-placement])) [part="controls"]:not(:has([part="pan-up"])):has(~ [part="legend"])',
        },
        [
          web([
            rule(
              { inlineSize: { below: '40rem' } },
              {
                insetBlockEnd: sum(
                  sum(token('space-sm'), token('size-control-sm')),
                  token('space-xs'),
                ),
              },
            ),
          ]),
        ],
      ),
      /* With the controls above it, the legend takes the whole width. */
      on(
        {
          part: 'legend',
          selector:
            ':host(:not([controls-placement])) [part="controls"]:not(:has([part="pan-up"])) ~ [part="legend"]',
        },
        [
          web([
            rule(
              { inlineSize: { below: '40rem' } },
              {
                maxInlineSize: sum(
                  difference('100%', product(token('space-sm'), 2)),
                  product(token('space-2xs'), 2),
                ),
              },
            ),
          ]),
        ],
      ),
      keyframes('helix-graph-legend-fade', {
        '0%, 90%': { '--_legend-fade': token('space-xl') },
        '100%': { '--_legend-fade': '0px' },
      }),
      /* **Each group a button in its color**, raised over the drawing as
         one of the frame's own controls. */
      on('legend-item', [
        rule({
          alignItems: 'center',
          backgroundColor: controlGround,
          blockSize: token('size-control-tight'),
          border: [token('border-floating'), 'solid', token('color-border')],
          borderRadius: token('radii-sm'),
          boxShadow: token('shadow-floating'),
          color: token('color-foreground'),
          display: 'inline-flex',
          fontFamily: token('font-sans'),
          fontSize: token('text-xs'),
          fontWeight: token('weight-medium'),
          gap: token('space-2xs'),
          paddingInline: token('space-xs'),
          whiteSpace: 'nowrap',
          web: { cursor: 'pointer' },
        }),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: token('size-focus-offset'),
          },
        ),
        web([rule({ position: 'relative' })]),
      ]),
      /* **A press as tall as the target** on a touch screen, from a
         transparent box, so nothing drawn moves. */
      on({ after: 'legend-item' }, [
        web([
          rule({
            content: '""',
            insetBlock: quotient(difference(token('size-target'), '100%'), '-2'),
            insetInline: token('space-none'),
            position: 'absolute',
          }),
        ]),
      ]),
      /* Written out: each group's mark in the series color at its place
         among the groups' names, as `connectGraph` hands the colors out. A
         phone's machine writes each group's color on its button, so each
         mark is the color its notes are drawn in, in either mode. **The mixes
         are in sRGB** because the notes are: `mixRgb` in
         `connect-graph/looks.ts` moves a series toward the muted ink and then
         the primary in RGB, and a swatch mixed in oklab would not match the
         note beside it. */
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 1)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-1'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 2)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-2'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 3)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-3'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 4)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-4'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 5)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-5'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 6)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-6'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 7)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-7'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 8)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-8'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 9)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-9'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 10)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-10'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 11)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-11'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 12)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-12'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 13)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-13'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 14)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-14'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 15)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-15'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 16)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-16'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 17)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-17'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 18)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-18'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 19)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-19'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 20)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-20'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 21)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-21'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 22)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-22'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 23)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-23'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on({ part: 'legend-item', selector: '[part~="legend-item"]:nth-child(24n + 24)' }, [
        web([
          rule({
            own: {
              graphSwatch: mix(
                mix(token('color-series-24'), 70, token('color-foreground-muted'), 'srgb'),
                86,
                token('color-primary'),
                'srgb',
              ),
            },
          }),
        ]),
      ]),
      on('legend-swatch', [
        native([
          rule({ own: { graphSwatch: measured('graph-swatch', token('color-foreground-muted')) } }),
        ]),
      ]),
      on('legend-item', [
        rule({ 'data-tone': 'accent' }, { own: { graphSwatch: token('color-accent') } }),
        rule({ 'data-tone': 'danger' }, { own: { graphSwatch: token('color-danger') } }),
        rule({ 'data-tone': 'info' }, { own: { graphSwatch: token('color-info') } }),
        rule({ 'data-tone': 'neutral' }, { own: { graphSwatch: token('color-foreground-muted') } }),
        rule({ 'data-tone': 'primary' }, { own: { graphSwatch: token('color-primary') } }),
        rule({ 'data-tone': 'success' }, { own: { graphSwatch: token('color-success') } }),
        rule({ 'data-tone': 'warning' }, { own: { graphSwatch: token('color-warning-mark') } }),
      ]),
      on('legend-swatch', [
        rule({
          blockSize: token('space-xs'),
          border: [token('border-thin'), 'solid', own.graphSwatch(token('color-foreground-muted'))],
          borderRadius: token('radii-full'),
          boxSizing: 'border-box',
          backgroundColor: own.graphSwatch(token('color-foreground-muted')),
          flex: [0, 0, 'auto'],
          inlineSize: token('space-xs'),
        }),
      ]),
      /* **A hidden group's mark is a ring**, and its name steps back. */
      on('legend-item', [
        rule({ also: { 'legend-item-hidden': true } }, { color: token('color-foreground-muted') }),
      ]),
      on(
        {
          part: 'legend-swatch',
          selector: '[part~="legend-item-hidden"] [part="legend-swatch"]',
        },
        [web([rule({ backgroundColor: 'transparent' })])],
      ),
      /* A phone's machine writes a hidden group's fill as transparent. */
      on('legend-swatch', [
        native([rule({ backgroundColor: measured('graph-swatch-fill', own.graphSwatch) })]),
      ]),
      /* **The search**: a magnifier, a field with no box of its own, and
         the count at the end. */
      on('search', [
        rule({
          alignItems: 'center',
          borderBlockEnd: [token('border-thin'), 'solid', token('color-border')],
          display: 'flex',
          gap: token('space-2xs'),
          padding: token('space-2xs'),
          paddingInlineStart: token('space-xs'),
        }),
      ]),
      on('filter-icon', [
        rule({
          alignItems: 'center',
          color: token('color-foreground-subtle'),
          display: 'inline-flex',
          flex: [0, 0, 'auto'],
        }),
      ]),
      on({ part: 'filter-icon', inner: 'svg' }, [
        web([
          rule({
            '--icon-size': token('size-icon-tight'),
            blockSize: token('size-icon-tight'),
            inlineSize: token('size-icon-tight'),
          }),
        ]),
      ]),
      on('filter-mark', [
        native([
          rule({
            '--icon-size': token('size-icon-tight'),
            blockSize: token('size-icon-tight'),
            inlineSize: token('size-icon-tight'),
          }),
        ]),
      ]),
      on({ part: 'filter-icon', selector: 'slot[name="filter-icon"]::slotted(*)' }, [
        web([
          rule({
            '--icon-size': token('size-icon-tight'),
            blockSize: token('size-icon-tight'),
            inlineSize: token('size-icon-tight'),
          }),
        ]),
      ]),
      on('search-field', [
        rule({
          appearance: 'none',
          backgroundColor: 'transparent',
          blockSize: token('size-control-tight'),
          border: 'none',
          boxSizing: 'border-box',
          color: token('color-foreground'),
          flex: [1, 1, 'auto'],
          fontFamily: token('font-sans'),
          fontSize: web(fn('max', token('text-field-min'), token('text-sm'))),
          fontWeight: token('weight-medium'),
          minInlineSize: 0,
          paddingInline: token('space-2xs'),
        }),
        rule({ focusVisible: true }, { outline: 'none' }),
      ]),
      on({ placeholder: 'search-field' }, [
        rule({ color: token('color-foreground-muted'), fontWeight: token('weight-regular') }),
      ]),
      on({ part: 'search', selector: '[part="search"]:has([part="search-field"]:focus-visible)' }, [
        web([
          rule({
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: product(token('size-focus-offset'), '-1'),
          }),
        ]),
      ]),
      on('list', [
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: product(token('size-focus-offset'), '-1'),
          },
        ),
      ]),
      on('count', [
        rule({
          color: token('color-foreground-muted'),
          flex: [0, 0, 'auto'],
          fontSize: token('text-xs'),
          fontVariantNumeric: 'tabular-nums',
          paddingInlineEnd: difference(token('space-xs'), token('space-2xs')),
        }),
      ]),
      on(
        ['empty', 'loading'],
        [
          rule({
            color: token('color-foreground-muted'),
            fontSize: token('text-sm'),
            gridArea: web('2 / 1'),
            padding: token('space-sm'),
          }),
        ],
      ),
      /* **In its own cell by name**, the one the empty message shares. Placed
         by the grid's flow it went after the message, which is placed by name
         and so first: the list stood in a third row 8 pixels tall while the
         graph had no notes, and jumped to the top when they came. */
      on('list', [
        rule({
          gridArea: web('2 / 1'),
          minBlockSize: 0,
          overflowY: web('auto'),
          overscrollBehavior: web('contain'),
          paddingBlock: token('space-2xs'),
        }),
      ]),
      /* **One line a note**, its name at the start and how it stands to the
         selected note at the end. */
      on('note', [
        rule({
          alignItems: 'center',
          boxSizing: 'border-box',
          display: 'flex',
          fontSize: hook.noteText,
          gap: token('space-sm'),
          minBlockSize: token('size-control-tight'),
          paddingBlock: token('space-2xs'),
          paddingInline: hook.notePaddingInline,
          userSelect: web('none'),
          web: { cursor: 'pointer' },
        }),
        rule(
          { hover: true },
          {
            own: { graphWash: hook.noteHoverColor },
            backgroundImage: web(fn('linear-gradient', own.graphWash, own.graphWash)),
          },
        ),
      ]),
      on(
        {
          part: 'note',
          selector:
            '[part="list"]:focus-visible [part~="note-cursor"], [part="search"]:has([aria-activedescendant]) ~ [part="list"] [part~="note-cursor"]',
        },
        [
          web([
            rule({
              own: { graphWash: hook.noteHoverColor },
              backgroundImage: fn('linear-gradient', own.graphWash, own.graphWash),
            }),
          ]),
        ],
      ),
      on('note-name', [
        rule({
          flex: [0, 1, 'auto'],
          maxInlineSize: '70%',
          minInlineSize: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }),
      ]),
      on('note-relation', [
        rule({
          color: hook.noteRelationColor,
          flex: [1, 1, 0],
          fontSize: token('text-xs'),
          minInlineSize: 0,
          overflow: 'hidden',
          textAlign: 'end',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }),
      ]),
      on('note', [
        rule(
          { also: { 'note-selected': true } },
          { backgroundColor: hook.noteSelectedBackgroundColor },
        ),
      ]),
      on({ part: 'note-name', selector: '[part~="note-selected"] [part="note-name"]' }, [
        web([
          rule({
            fontWeight: hook.noteSelectedWeight,
          }),
        ]),
      ]),
      on('note-name', [
        native([rule({ 'data-selected': true }, { fontWeight: hook.noteSelectedWeight })]),
      ]),
      on(['header', 'footer'], [rule({ minInlineSize: 0 })]),
      on('legend-item', [
        web([
          rule({ forcedColors: true, also: { 'legend-item-hidden': true } }, { color: 'GrayText' }),
        ]),
      ]),
      on('legend-swatch', [web([rule({ forcedColors: true }, { forcedColorAdjust: 'none' })])]),
      on(
        {
          part: 'note',
          selector:
            '[part="list"]:focus-visible [part~="note-cursor"], [part="search"]:has([aria-activedescendant]) ~ [part="list"] [part~="note-cursor"]',
        },
        [
          web([
            rule(
              { forcedColors: true },
              {
                outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
                outlineOffset: product(token('size-focus-offset'), '-1'),
              },
            ),
          ]),
        ],
      ),
      on(
        {
          part: 'note',
          selector: '[part~="note-selected"], [part~="note-selected"] [part="note-relation"]',
        },
        [
          web([
            rule(
              { forcedColors: true },
              { backgroundColor: 'Highlight', color: 'HighlightText', forcedColorAdjust: 'none' },
            ),
          ]),
        ],
      ),
      on('region', [
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: product(token('size-focus-offset'), '-1'),
          },
        ),
      ]),
      on('host', [web([rule({ print: true }, { printColorAdjust: 'economy' })])]),
      /* **While a layout runs unseen** the drawing waits hidden and the
         `settling` part says why the box is empty. */
      on(
        {
          part: 'viewport',
          selector: ':host(:state(settling-unseen)) [part="viewport"] ::slotted(*)',
        },
        [web([rule({ visibility: 'hidden' })])],
      ),
      on('settling', [
        rule({
          color: token('color-foreground-muted'),
          fontFamily: token('font-sans'),
          fontSize: token('text-sm'),
          insetBlockStart: '50%',
          insetInline: 0,
          position: 'absolute',
          textAlign: 'center',
          translate: [0, '-50%'],
        }),
      ]),
      on('stop-layout', [
        rule({
          backgroundColor: controlGround,
          border: [token('border-floating'), 'solid', token('color-border')],
          borderRadius: token('radii-sm'),
          boxShadow: token('shadow-floating'),
          color: token('color-foreground'),
          fontFamily: token('font-sans'),
          fontSize: token('text-sm'),
          insetBlockEnd: token('space-sm'),
          insetInlineStart: token('space-sm'),
          minBlockSize: token('size-control-sm'),
          paddingInline: token('space-sm'),
          position: 'absolute',
          zIndex: token('layer-raised'),
          web: { cursor: 'pointer' },
        }),
        rule(
          { hover: true },
          { backgroundColor: mix(token('color-foreground'), 10, controlGround) },
        ),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: token('size-focus-offset'),
          },
        ),
      ]),
      /* A phone's picture: the box it fills, each link and note in the
         colors the machine works out from core's picture, and the names as
         words over it at the places core gives them. */
      on('drawing-box', [native([rule({ inset: 0, position: 'absolute' })])]),
      on('drawing', [native([rule({ blockSize: '100%', inlineSize: '100%' })])]),
      on('link', [
        native([
          rule({
            fill: 'none',
            stroke: measured('graph-ink', token('color-border')),
            strokeLinecap: 'round',
            strokeWidth: measured('graph-line', 1),
          }),
        ]),
      ]),
      on('mark', [
        native([
          rule({
            fill: measured('graph-fill', 'none'),
            fillOpacity: measured('graph-fill-opacity', 1),
            stroke: measured('graph-ink', 'none'),
            strokeWidth: measured('graph-line', 0),
          }),
        ]),
      ]),
      on(
        ['region-name', 'note-label'],
        [
          native([
            /* On a plate of the ground, so the links behind a name leave it
               whole, as the web's stroke of the ground under its letters does. */
            rule({
              backgroundColor: hook.backgroundColor,
              borderRadius: token('radii-sm'),
              fontFamily: token('font-sans'),
              left: measured('graph-label-x'),
              lineHeight: 1,
              pointerEvents: 'none',
              position: 'absolute',
              top: measured('graph-label-y'),
              whiteSpace: 'nowrap',
            }),
          ]),
        ],
      ),
      on('note-label', [
        native([
          rule({
            color: measured('graph-label-ink', token('color-foreground-muted')),
            fontSize: '12px',
            fontWeight: 500,
            translate: [0, '-50%'],
          }),
          rule({ also: { 'note-label-strong': true } }, { fontSize: '13px', fontWeight: 600 }),
        ]),
      ]),
      on('region-name', [
        native([
          rule({
            color: measured('graph-label-ink', token('color-foreground-muted')),
            fontSize: '11px',
            fontWeight: 650,
            letterSpacing: '0.02em',
            opacity: measured('graph-label-fade', 1),
            translate: ['-50%', '-50%'],
          }),
        ]),
      ]),
    ]
  },
)
