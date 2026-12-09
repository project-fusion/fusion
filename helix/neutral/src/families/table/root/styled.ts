import collectionError from '../../../fragments/collection-error.js'
import {
  difference,
  first,
  fn,
  measured,
  native,
  product,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import table from './headless.js'

/**
 * A table's styled tier: hairline rules between rows, and no fill. Helix shows
 * depth with a single border and no elevation, and a dense table adds no other
 * decoration.
 *
 * **The table scrolls its own box rather than squeezing its columns.** On the
 * web `overflow-x` on the host does it. On a phone the machine stands a
 * horizontal scroll view around the table.
 *
 * **One grid for the whole table on the web**, which is what aligns every column
 * across every row, and the header row generates no box for the same reason. On
 * a phone the header row is a line of boxes at the tracks' widths.
 *
 * **A box of its own before it upgrades, with declarative shadow DOM too.**
 * Without it, `helix.css` lays the table out as a grid of its headings and cells,
 * and a rule from outside beats this sheet's `:host` unless this one is
 * important.
 *
 * **A windowed table scrolls its own box**, at a definite height, since the
 * window is a reading of that box. On the web its headings stick. On a phone they
 * stand outside what scrolls.
 *
 * **What a collection says instead of rows is `shared/collection/state`'s on the
 * web**, and its rules are written here again for a phone, which adopts no sheet.
 */
export default styles(
  table,
  {
    prefix: 'table',
    hooks: {
      blockSize: '24em',
      cellMinBlockSize: token('size-control'),
      columns: null,
      dragPreviewBackgroundColor: token('color-surface-raised'),
      dragPreviewBorderColor: token('color-border'),
      dragPreviewBorderWidth: token('border-floating'),
      dragPreviewOpacity: 0.9,
      dragPreviewRadius: token('radii-sm'),
      dragPreviewShadow: token('shadow-floating'),
      errorColor: token('color-danger'),
      headingBackgroundColor: token('color-background'),
      moveDuration: null,
      moveEasing: null,
      ruleColor: token('color-border'),
      titleColor: token('color-foreground'),
      titleGap: token('space-sm'),
      titleText: token('text-md'),
    },
    own: {
      tableBusyOpacity: null,
      tableFade: null,
      tableFadeSize: null,
      collectionInsetBlock: null,
      collectionInsetInline: null,
      tableHeadingBackgroundColor: null,
      tableHeadingLayer: null,
      tableHeadingPosition: null,
    },
    stylesheet: 'table/root/table-root.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule }) => {
    const heading = {
      borderBlockEnd: [token('border-thin'), 'solid', token('color-border')],
      boxSizing: 'border-box',
      minBlockSize: token('size-control-loose'),
    } as const
    const ring = [
      rule(
        { focusVisible: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
          outlineOffset: product(token('size-focus-offset'), '-1'),
        },
      ),
    ]
    const stuck = [
      rule(
        { windowed: true },
        {
          backgroundColor: hook.headingBackgroundColor,
          insetBlockStart: 0,
          position: 'sticky',
          zIndex: token('layer-sticky'),
        },
      ),
    ]
    const said = {
      color: token('color-foreground-muted'),
      fontFamily: token('font-sans'),
      fontSize: token('text-sm'),
      margin: token('space-none'),
      paddingBlock: token('space-md'),
      paddingInline: token('space-sm'),
      textAlign: 'center',
    } as const
    return [
      on('host', [
        rule({
          display: 'block',
          own: {
            collectionInsetBlock: token('space-md'),
            collectionInsetInline: token('space-sm'),
            /* What a row's cells are drawn at while it loads, full until then. */
            tableBusyOpacity: 1,
            /* The fade at an edge with more behind it, wide enough to read as one. */
            tableFadeSize: sum(token('space-xl'), token('space-md')),
          },
          web: { overflowX: 'auto' },
        }),
        rule({ loading: true }, { own: { tableBusyOpacity: token('opacity-busy') } }),
        /* A table wider than its box says so by fading the edge with more behind
           it, as Data Table does. A timeline over a box with nothing to scroll is
           inactive, so a table that fits is never masked. */
        web([
          /* The timeline only where a browser runs one, so a page that cannot scroll it
             holds no animation that never moves. */
          rule(
            { supports: '(animation-timeline: scroll())' },
            {
              animation: ['table-edges', 'linear', 'both'],
              animationTimeline: fn('scroll', 'self inline'),
            },
          ),
          rule({
            maskImage: fn(
              'linear-gradient',
              own.tableFade,
              'transparent',
              ['#000', measured('_table-fade-start', '0rem')],
              ['#000', difference('100%', measured('_table-fade-end', '0rem'))],
              'transparent',
            ),
            own: { tableFade: 'to right' },
          }),
          rule({ dir: 'rtl' }, { own: { tableFade: 'to left' } }),
          rule({ reducedMotion: true }, { animation: 'none' }),
        ]),
        rule({ print: true }, { printColorAdjust: 'economy' }),
      ]),
      on({ part: 'table', selector: ':host(:not(:defined))' }, [
        web([rule({ display: 'block !important' })]),
      ]),
      on({ part: 'table', selector: ':host(:not(:defined))::before' }, [
        web([rule({ content: 'none !important' })]),
      ]),
      on('table', [
        web([
          rule({
            display: 'grid',
            gridTemplateColumns: first(hook.columns, measured('table-template', 'minmax(0, 1fr)')),
            inlineSize: '100%',
          }),
          rule(
            { windowed: true },
            {
              alignContent: 'start',
              blockSize: hook.blockSize,
              overflowY: 'auto',
              overscrollBehavior: 'contain',
            },
          ),
        ]),
        native([rule({ windowed: true }, { blockSize: hook.blockSize })]),
      ]),
      on('head', [
        web([rule({ display: 'contents' })]),
        native([rule({ display: 'flex', flexDirection: 'row' })]),
      ]),
      on({ region: 'heading', slotted: '*' }, [
        rule({
          color: hook.titleColor,
          display: 'block',
          fontFamily: token('font-sans'),
          fontSize: hook.titleText,
          fontWeight: token('weight-semibold'),
          marginBlock: [token('space-none'), hook.titleGap],
        }),
      ]),
      on('select-all', [
        rule({
          ...heading,
          alignItems: 'center',
          display: 'flex',
          paddingInline: [token('space-none'), token('space-md')],
        }),
        web(stuck),
        web(ring),
      ]),
      on('grip-head', [rule(heading), web(stuck), web(ring)]),
      on('expand-head', [rule(heading), web(stuck), web(ring)]),
      on('checkbox', [
        /* **A table's checkbox is a step under the density's.** A row's words
           are the control text, 13 at the default density, and a 20 pixel box
           beside them read half again their size. The tight step is 16 there,
           as an icon button's glyph is. Only the drawn box: the press still
           takes the whole target. */
        web([rule({ '--checkbox-size': token('size-checkbox-tight') })]),
        native([rule({ alignSelf: 'center' })]),
      ]),
      on('head-box', [
        native([
          rule({ flexDirection: 'row' }),
          rule(
            { part: { 'data-pinned': true } },
            { backgroundColor: hook.headingBackgroundColor, zIndex: 1 },
          ),
        ]),
      ]),
      include(collectionError),
      /* **The error line wraps inside the columns it spans.** Spanning every
         column, its words on one line set the columns' widths: at 280 a 58
         character message and a button to try again widened the tracks to
         500, and the host scrolled them both out of sight. With no width of
         its own the line takes the width the columns already have and wraps
         there, as List and Listbox do. */
      on('error', [rule({ color: hook.errorColor }), web([rule({ contain: 'inline-size' })])]),
      on({ region: 'error', slotted: '*' }, [rule({ marginInlineStart: token('space-sm') })]),
      on('loading', [
        native([rule(said)]),
        /* **A loading table with no rows keeps the room its rows will take**,
           as many as `loading-rows` asks, a row being a cell's height. The
           line stays at the top of it, where the first row will be. Nothing
           while it asks for none. */
        web([
          rule({
            boxSizing: 'border-box',
            minBlockSize: product(measured('_table-loading-rows', 0), hook.cellMinBlockSize),
          }),
        ]),
      ]),
      /* **A loading table with no rows draws the rows it keeps room for**, a
         cell under each column at the row pitch and the column widths the rows
         will take, with a rule under each as a row has, so nothing changes
         shape when they arrive. A bar in each cell at a length from a fixed
         sequence, so neither a row nor a column reads as one block. They pulse
         slowly, and hold still for a reader who asked for less motion. */
      on('skeleton-row', [web([rule({ display: 'contents' })])]),
      on('skeleton-cell', [
        web([
          rule({
            alignItems: 'center',
            borderBlockEnd: [token('border-thin'), 'solid', hook.ruleColor],
            boxSizing: 'border-box',
            display: 'flex',
            minBlockSize: hook.cellMinBlockSize,
            paddingInline: [token('space-none'), token('space-md')],
          }),
          /* A bar keeps to its column's edge. */
          rule({ part: { 'data-align': 'end' } }, { justifyContent: 'flex-end' }),
          rule({ part: { 'data-align': 'center' } }, { justifyContent: 'center' }),
          /* The last column ends on the rule, as a row's last cell does. */
          rule({ child: 'last' }, { paddingInlineEnd: token('space-none') }),
        ]),
      ]),
      on({ before: 'skeleton-cell' }, [
        web([
          rule({
            animation: [
              'table-skeleton-pulse',
              product(token('duration-slow'), 4),
              token('easing-cycle'),
              'infinite',
            ],
            /* A surface step in dark, #181818 on the black page, where the
               ink's wash drew #141414 and the rows read as empty; the ink's 8%
               wash in light. */
            backgroundColor: scheme(token('color-wash-md'), token('color-surface-raised')),
            blockSize: '0.75em',
            borderRadius: token('radii-sm'),
            content: '""',
            inlineSize: measured('_skeleton-width', '64%'),
          }),
          /* A figure's bar is shorter, as an amount is beside a name. The
             lead columns, the checkbox and the grip, draw none. */
          rule(
            { part: { 'data-align': 'end' } },
            { inlineSize: product(measured('_skeleton-width', '64%'), 0.6) },
          ),
          rule({ part: { 'data-lead': true } }, { content: 'none' }),
          rule({ reducedMotion: true }, { animation: 'none' }),
        ]),
      ]),
      keyframes('table-skeleton-pulse', { '50%': { opacity: 0.4 } }),
      /* The message spans the columns, as Data Table's does. */
      on('empty', [native([rule(said)]), web([rule({ gridColumn: '1 / -1' })])]),
      on({ slotted: 'helix-table-column' }, [
        web([
          rule(
            { windowed: true },
            {
              own: {
                tableHeadingBackgroundColor: hook.headingBackgroundColor,
                tableHeadingLayer: token('layer-sticky'),
                tableHeadingPosition: 'sticky',
              },
            },
          ),
        ]),
      ]),
      on(['after', 'before'], [web([rule({ gridColumn: '1 / -1' })])]),
      on('drag-preview', [
        web([
          rule({
            backgroundColor: hook.dragPreviewBackgroundColor,
            border: [hook.dragPreviewBorderWidth, 'solid', hook.dragPreviewBorderColor],
            borderRadius: hook.dragPreviewRadius,
            boxShadow: hook.dragPreviewShadow,
            opacity: hook.dragPreviewOpacity,
          }),
        ]),
      ]),
      /* Rows slide to their new places at the pace of a change that answers a
         hand, a sort included. The table reads these from its script, so they are set here
         rather than read with a fallback, and a page setting either on the element
         wins over this rule. A phone moves nothing: its rows stand in their new
         places at once. */
      on('host', [
        web([
          rule({
            '--table-move-duration': token('duration-normal'),
            '--table-move-easing': token('easing-standard'),
          }),
        ]),
      ]),
      keyframes('table-edges', {
        '0%': { '--_table-fade-end': own.tableFadeSize, '--_table-fade-start': '0rem' },
        '5%, 95%': {
          '--_table-fade-end': own.tableFadeSize,
          '--_table-fade-start': own.tableFadeSize,
        },
        '100%': { '--_table-fade-end': '0rem', '--_table-fade-start': own.tableFadeSize },
      }),
    ]
  },
)
