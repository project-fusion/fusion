import legendMore from '../../../fragments/legend-more.js'
import viewportControls from '../../../fragments/viewport-controls.js'
import { oneOf } from '../../../render.js'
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
      backgroundColor: token('color-background'),
      blockSize: '32rem',
      borderColor: token('color-border'),
      controlsBorderWidth: token('border-floating'),
      controlsShadow: token('shadow-floating'),
      legendFindBackgroundColor: token('color-background'),
      legendPanelBackgroundColor: token('color-surface-overlay'),
      legendPanelSize: '18rem',
      noteHoverColor: token('color-hover'),
      notePaddingInline: token('space-xs'),
      noteRelationColor: token('color-foreground-muted'),
      noteSelectedBackgroundColor: token('color-surface-sunken'),
      noteSelectedWeight: token('weight-semibold'),
      noteText: token('text-sm'),
      panelBackgroundColor: 'transparent',
      panelColor: token('color-foreground'),
      panelSize: '18rem',
    },
    own: {
      graphControlBackdrop: null,
      graphControlCorner: null,
      graphControlEdge: null,
      graphControlFill: null,
      graphControlHighlight: null,
      graphSwatch: null,
      graphWash: null,
      legendFindFill: null,
      legendPanelFill: null,
      legendPanelSize: null,
    },
    props: { material: oneOf(['clear', 'frosted', 'glass', 'transparent']) },
    stylesheet: 'graph/root/graph-root.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule }) => {
    const controlGround = first(
      inherited('viewport-control-background-color'),
      token('color-surface-overlay'),
    )
    const column =
      ':host(:not([material="transparent"])) [part="controls"]:not(:has([part="pan-up"]))'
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
      /* **One surface for the drawing and its list**, the page's own ground:
         white in light and true black in dark. A sunken canvas beside a lighter
         list read as two products side by side (radial driver review, December
         13, 2026).

         **A frame of its own**, and its own size container: the list moves
         below the drawing where the frame is narrow, whatever the page is. */
      on('region', [
        rule({
          backgroundColor: hook.backgroundColor,
          blockSize: hook.blockSize,
          border: [token('border-thin'), 'solid', hook.borderColor],
          borderRadius: token('radii-sm'),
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
            borderRadius: token('radii-floating'),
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
      /* **One control surface, for the controls and the legend alike** (the
         owner, from the Workbench review, December 17, 2026). The graph's
         `material` decides the fill, the blur, and the edge, and the zoom column
         and every legend group draw the same three. Solid is the overlay a
         floating panel is drawn on. Glass and clear add the theme's lit edge to
         the column's lift. */
      on('region', [
        web([
          rule({
            own: {
              graphControlBackdrop: 'none',
              graphControlEdge: token('color-border-floating'),
              graphControlFill: controlGround,
            },
          }),
          rule(
            { material: 'glass' },
            {
              own: {
                graphControlBackdrop: token('material-backdrop'),
                graphControlEdge: token('material-border'),
                graphControlFill: first(
                  inherited('viewport-control-background-color'),
                  token('material-panel'),
                ),
                graphControlHighlight: token('material-highlight'),
              },
            },
          ),
          rule(
            { material: 'frosted' },
            {
              own: {
                graphControlBackdrop: fn('blur', token('material-blur-lg')),
                graphControlEdge: token('material-border'),
                graphControlFill: first(
                  inherited('viewport-control-background-color'),
                  token('material-translucent-strong'),
                ),
              },
            },
          ),
          rule(
            { material: 'clear' },
            {
              own: {
                graphControlBackdrop: token('material-clear-backdrop'),
                graphControlEdge: token('material-border'),
                graphControlFill: first(
                  inherited('viewport-control-background-color'),
                  token('material-clear'),
                ),
                graphControlHighlight: token('material-highlight'),
              },
            },
          ),
        ]),
      ]),
      /* **The zoom column is one surface**, the controls stacked in it with a
         hairline between each, where the frame draws no pan buttons. Each button
         keeps its material for its ink and its press, and gives its own ground,
         edge, and lift to the column: as separate squares, three raised buttons
         read as three things over the drawing. The buttons at either end take the
         column's corner, less its edge, so a hover fills the corner it is in. The
         column floats, so it takes the floating corner, edge, and lift, with the
         edge and the lift behind hooks. `transparent` draws no surface, and its
         buttons stand apart as before.

         Written out, with the four after it: the vocabulary names no part that
         holds, or does not hold, another. */
      on({ part: 'controls', selector: column }, [
        web([
          rule({
            '--icon-button-backdrop': 'none',
            '--icon-button-background-color': 'transparent',
            '--icon-button-background-color-active': mix(
              token('color-foreground'),
              16,
              'transparent',
            ),
            '--icon-button-background-color-hover': mix(
              token('color-foreground'),
              8,
              'transparent',
            ),
            '--icon-button-border-width': '0px',
            '--icon-button-radius': token('radii-none'),
            '--icon-button-shadow': '0 0 0 transparent',
            own: {
              graphControlCorner: difference(token('radii-floating'), hook.controlsBorderWidth),
            },
            backdropFilter: own.graphControlBackdrop,
            backgroundColor: own.graphControlFill,
            border: [hook.controlsBorderWidth, 'solid', own.graphControlEdge],
            borderRadius: token('radii-floating'),
            boxShadow: list(
              own.graphControlHighlight([0, 0, 0, 'transparent']),
              hook.controlsShadow,
            ),
            gap: token('space-none'),
          }),
        ]),
      ]),
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([material="transparent"])) [part="controls"]:not(:has([part="pan-up"])) > [part] ~ [part]',
        },
        [web([rule({ borderBlockStart: [token('border-thin'), 'solid', own.graphControlEdge] })])],
      ),
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([material="transparent"])) [part="controls"]:not(:has([part="pan-up"])) > [part]:first-child',
        },
        [
          web([
            rule({
              '--button-radius-start-end': own.graphControlCorner,
              '--button-radius-start-start': own.graphControlCorner,
            }),
          ]),
        ],
      ),
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([material="transparent"])) [part="controls"]:not(:has([part="pan-up"])) > [part]:not(:has(~ [part]))',
        },
        [
          web([
            rule({
              '--button-radius-end-end': own.graphControlCorner,
              '--button-radius-end-start': own.graphControlCorner,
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
            web: {
              scrollbarWidth: 'none',
              /* **A scroll comes to rest on a whole chip**, never on half of one. */
              scrollPaddingInline: token('space-2xs'),
              scrollSnapType: 'x mandatory',
            },
          },
        ),
        /* **Faded at each edge it scrolls past, while there is more that way**,
           so a group cut by the edge reads as more to come rather than a chip
           broken in half (390, round 25); the start fades too once the row is
           scrolled, which a chip cut at the start showed it did not (radial
           review, December 14, 2026). Driven by its own scroll: a legend that
           fits has no scroll timeline, so both fades stay at nothing. Kept where the reader asked for less motion: the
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
                'transparent',
                ['#000', measured('_legend-fade-start')],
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
                'transparent',
                ['#000', measured('_legend-fade-start')],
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
        '0%': { '--_legend-fade': token('space-xl'), '--_legend-fade-start': '0px' },
        '10%, 90%': {
          '--_legend-fade': token('space-xl'),
          '--_legend-fade-start': token('space-xl'),
        },
        '100%': { '--_legend-fade': '0px', '--_legend-fade-start': token('space-xl') },
      }),
      on('legend-item', [
        web([rule({ inlineSize: { below: '40rem' } }, { scrollSnapAlign: 'start' })]),
      ]),
      /* In a row, the hairlines stand between the controls and the corners are
         the row's ends. */
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([controls-placement], [material="transparent"])) [part="controls"]:not(:has([part="pan-up"])) > [part] ~ [part]',
        },
        [
          web([
            rule(
              { inlineSize: { below: '40rem' } },
              {
                borderBlockStart: 'none',
                borderInlineStart: [token('border-thin'), 'solid', own.graphControlEdge],
              },
            ),
          ]),
        ],
      ),
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([controls-placement], [material="transparent"])) [part="controls"]:not(:has([part="pan-up"])) > [part]:first-child',
        },
        [
          web([
            rule(
              { inlineSize: { below: '40rem' } },
              {
                '--button-radius-end-start': own.graphControlCorner,
                '--button-radius-start-end': token('radii-none'),
              },
            ),
          ]),
        ],
      ),
      on(
        {
          part: 'controls',
          selector:
            ':host(:not([controls-placement], [material="transparent"])) [part="controls"]:not(:has([part="pan-up"])) > [part]:not(:has(~ [part]))',
        },
        [
          web([
            rule(
              { inlineSize: { below: '40rem' } },
              {
                '--button-radius-end-start': token('radii-none'),
                '--button-radius-start-end': own.graphControlCorner,
              },
            ),
          ]),
        ],
      ),
      /* **Each group a button in its color**, drawn on the surface the controls
         take, with a thin edge and no shadow: a flat item, since the drawing lies
         on the page's own ground and the edge sets the items off it. A floating
         shadow, cut by the narrow row's scroll, drew a pale box around them
         (radial review, December 13, 2026). */
      on('legend-item', [
        rule({
          alignItems: 'center',
          backgroundColor: controlGround,
          blockSize: token('size-control-tight'),
          border: [token('border-thin'), 'solid', token('color-border')],
          borderRadius: token('radii-sm'),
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
      /* **A group's color by its palette slot**, `data-series`: its place in
         the order of the groups' names, the order `connectGraph` hands out the
         series in, wherever `groupOrder` lists it. A
         phone's machine writes each group's color on its button, so each
         mark is the color its notes are drawn in, in either mode. **The mixes
         are in sRGB** because the notes are: `mixRgb` in
         `connect-graph/looks.ts` moves a series toward the muted ink and then
         the primary in RGB, and a swatch mixed in oklab would not match the
         note beside it. */
      on(
        ['legend-item', 'more-entry'],
        [
          web([
            rule(
              { part: { 'data-series': '1' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-1'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '2' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-2'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '3' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-3'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '4' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-4'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '5' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-5'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '6' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-6'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '7' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-7'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '8' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-8'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '9' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-9'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '10' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-10'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '11' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-11'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '12' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-12'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '13' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-13'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '14' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-14'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '15' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-15'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '16' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-16'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '17' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-17'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '18' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-18'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '19' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-19'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '20' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-20'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '21' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-21'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '22' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-22'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '23' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-23'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
            rule(
              { part: { 'data-series': '24' } },
              {
                own: {
                  graphSwatch: mix(
                    mix(token('color-series-24'), 70, token('color-foreground-muted'), 'srgb'),
                    86,
                    token('color-primary'),
                    'srgb',
                  ),
                },
              },
            ),
          ]),
        ],
      ),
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
      on('more-entry', [
        web([
          rule(
            { part: { 'data-tone': 'accent' } },
            { own: { graphSwatch: token('color-accent') } },
          ),
          rule(
            { part: { 'data-tone': 'danger' } },
            { own: { graphSwatch: token('color-danger') } },
          ),
          rule({ part: { 'data-tone': 'info' } }, { own: { graphSwatch: token('color-info') } }),
          rule(
            { part: { 'data-tone': 'neutral' } },
            { own: { graphSwatch: token('color-foreground-muted') } },
          ),
          rule(
            { part: { 'data-tone': 'primary' } },
            { own: { graphSwatch: token('color-primary') } },
          ),
          rule(
            { part: { 'data-tone': 'success' } },
            { own: { graphSwatch: token('color-success') } },
          ),
          rule(
            { part: { 'data-tone': 'warning' } },
            { own: { graphSwatch: token('color-warning-mark') } },
          ),
        ]),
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
      /* **The group a renderer has moved in on reads as current**: its edge in
         its own color and a wash of it, so the legend says which group the
         drawing shows. */
      on({ part: 'legend-item', selector: ':host [part~="legend-item-focused"]' }, [
        web([
          rule(
            {},
            {
              backgroundColor: mix(
                own.graphSwatch(token('color-foreground-muted')),
                14,
                controlGround,
              ),
              borderColor: own.graphSwatch(token('color-foreground-muted')),
            },
          ),
        ]),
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
      /* **`legend-overflow="more"`: the groups that fit, then "+N more"**, a
         button drawn as a group is, with no swatch, its count in figures. On a
         narrow frame too: the line keeps to its groups and says how many more
         there are, where the scrolling row showed three and said nothing of the
         rest (memory map at sixty groups, December 14, 2026). */
      on('legend-more', [
        web([
          rule({
            alignItems: 'center',
            backgroundColor: controlGround,
            blockSize: token('size-control-tight'),
            border: [token('border-thin'), 'solid', token('color-border')],
            borderRadius: token('radii-sm'),
            color: token('color-foreground'),
            cursor: 'pointer',
            display: 'inline-flex',
            fontFamily: token('font-sans'),
            fontSize: token('text-xs'),
            fontVariantNumeric: 'tabular-nums',
            fontWeight: token('weight-semibold'),
            paddingInline: token('space-xs'),
            position: 'relative',
            whiteSpace: 'nowrap',
          }),
          rule({ part: { hidden: true } }, { display: 'none' }),
          rule(
            { focusVisible: true },
            {
              outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
              outlineOffset: token('size-focus-offset'),
            },
          ),
        ]),
      ]),
      on({ after: 'legend-more' }, [
        web([
          rule({
            content: '""',
            insetBlock: quotient(difference(token('size-target'), '100%'), '-2'),
            insetInline: token('space-none'),
            position: 'absolute',
          }),
        ]),
      ]),
      on('legend-item', [web([rule({ part: { hidden: true } }, { display: 'none' })])]),
      on('legend', [
        web([
          rule(
            { inlineSize: { below: '40rem' }, legendOverflow: 'more' },
            {
              animation: 'none',
              flexWrap: 'wrap',
              maskImage: 'none',
              overflow: 'visible',
              scrollSnapType: 'none',
            },
          ),
        ]),
      ]),
      /* **On glass or frosted, a group is drawn as the controls are**: the same
         fill, blur, and edge, at the same height and corner, so the legend and
         the zoom column read as one set of controls over the drawing. Flat, as
         above. A clear graph keeps the opaque groups: clear's light ink is set on
         the controls themselves, and the legend's names would sit dark on the
         dim. */
      on(
        ['legend-item', 'legend-more'],
        [
          web([
            rule(
              { material: ['glass', 'frosted'] },
              {
                backdropFilter: own.graphControlBackdrop,
                backgroundColor: own.graphControlFill,
                borderColor: own.graphControlEdge,
              },
            ),
          ]),
        ],
      ),
      on('legend-item', [
        web([
          rule(
            { also: { 'legend-item-focused': true }, material: ['glass', 'frosted'] },
            {
              backgroundColor: mix(
                own.graphSwatch(token('color-foreground-muted')),
                14,
                own.graphControlFill,
              ),
              borderColor: own.graphSwatch(token('color-foreground-muted')),
            },
          ),
        ]),
      ]),
      /* Written out: open, "+N more" takes the ink's edge, on any material. */
      on({ part: 'legend-more', selector: ':host [part="legend-more"][aria-expanded="true"]' }, [
        web([rule({ borderColor: token('color-foreground') })]),
      ]),
      /* The shared panel, handed the graph's hooks. */
      on('host', [
        web([
          rule({
            own: {
              legendFindFill: hook.legendFindBackgroundColor,
              legendPanelFill: hook.legendPanelBackgroundColor,
              legendPanelSize: hook.legendPanelSize,
            },
          }),
        ]),
      ]),
      include(legendMore),
      on('more-swatch', [
        web([
          rule({
            backgroundColor: own.graphSwatch(token('color-foreground-muted')),
            blockSize: token('space-xs'),
            border: [
              token('border-thin'),
              'solid',
              own.graphSwatch(token('color-foreground-muted')),
            ],
            borderRadius: token('radii-full'),
            boxSizing: 'border-box',
            inlineSize: token('space-xs'),
          }),
        ]),
      ]),
      on({ part: 'more-swatch', selector: '[part~="more-entry-hidden"] [part="more-swatch"]' }, [
        web([rule({ backgroundColor: 'transparent' })]),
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
      /* **The last row fades out while there is more below**, so a row the
         panel's foot cuts reads as more to come. Driven by the list's own scroll,
         as the legend's fade is: a list that fits has no scroll timeline and no
         fade, and at the end the fade goes. */
      on('list', [
        web([
          rule(
            { supports: '(animation-timeline: scroll())' },
            {
              animation: ['helix-graph-list-fade', 'linear', 'both'],
              animationTimeline: fn('scroll', 'self block'),
              maskImage: fn(
                'linear-gradient',
                'to bottom',
                ['#000', difference('100%', measured('_list-fade'))],
                'transparent',
              ),
            },
          ),
          rule(
            { reducedMotion: true, supports: '(animation-timeline: scroll())' },
            { animationDuration: 'auto' },
          ),
        ]),
      ]),
      keyframes('helix-graph-list-fade', {
        '0%, 95%': { '--_list-fade': token('space-xl') },
        '100%': { '--_list-fade': '0px' },
      }),
      /* **One line a note**, its name, and under it how it stands to the
         selected note. */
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
          minInlineSize: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }),
      ]),
      on('note-relation', [
        rule({
          color: hook.noteRelationColor,
          fontSize: token('text-xs'),
          minInlineSize: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }),
      ]),
      /* **A row with a relation takes two lines**: the name the whole first, and
         how it stands to the selected note under it. Side by side in a list 18rem
         wide, both were cut until neither said anything (radial review, December
         13, 2026). The list measures each row, so a taller one is placed as
         drawn. Written out: the vocabulary names no part beside another. */
      on({ part: 'note', selector: '[part~="note"]:has([part="note-relation"])' }, [
        web([rule({ flexWrap: 'wrap', rowGap: 0 })]),
      ]),
      on(
        {
          part: 'note-relation',
          selector: '[part="note-name"]:has(+ [part="note-relation"]), [part="note-relation"]',
        },
        [web([rule({ flex: [1, 0, '100%'] })])],
      ),
      /* A phone's row wraps the same way where it holds a relation, which is
         hidden where there is none. */
      on('note', [native([rule({ flexWrap: 'wrap', rowGap: 0 })])]),
      on('note-relation', [native([rule({ flexBasis: '100%' })])]),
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
          /* The wash is dropped, so the current group takes the system's
             highlight edge. */
          rule(
            { forcedColors: true, also: { 'legend-item-focused': true } },
            { borderColor: 'Highlight' },
          ),
        ]),
      ]),
      on('legend-swatch', [web([rule({ forcedColors: true }, { forcedColorAdjust: 'none' })])]),
      on('more-swatch', [web([rule({ forcedColors: true }, { forcedColorAdjust: 'none' })])]),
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
          selector:
            ':host [part~="note-selected"], :host [part~="note-selected"] [part="note-relation"]',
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
          borderRadius: token('radii-floating'),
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
