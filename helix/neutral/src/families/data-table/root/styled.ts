import dataTableBleed from '../../../fragments/data-table-bleed.js'
import dataTableEditing from '../../../fragments/data-table-editing.js'
import dataTableRows from '../../../fragments/data-table-rows.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  first,
  fn,
  measured,
  mix,
  native,
  product,
  quotient,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import table from './headless.js'

/**
 * A table drawn from an array, in its styled tier: hairline rules between rows
 * and no fill. Helix shows depth with a single border and no elevation.
 *
 * **The grid scrolls in its own box, and the toolbar and footer sit outside it**,
 * so a search field stays in place when the columns scroll sideways. A phone's
 * machine stands a horizontal scroll view around the grid. A grid wider than its
 * box fades whichever edge has more behind it, on a scroll timeline.
 */
export default styles(
  table,
  {
    prefix: 'data-table',
    hooks: {
      bandBackgroundColor: token('color-wash-sm'),
      bandCountColor: token('color-foreground-muted'),
      cellAlign: null,
      draggingOpacity: 0.5,
      dropIndicatorColor: token('color-primary'),
      dropIndicatorSize: token('border-thick'),
      gripColor: token('color-foreground-muted'),
      gripDisabledOpacity: token('opacity-disabled'),
      moveDuration: null,
      moveEasing: null,
      rowBackgroundColor: null,
      rowHoverBackgroundColor: mix(token('color-foreground'), 4, token('color-background'), 'srgb'),
      selectedBackgroundColor: token('color-primary-subtle'),
      blockSize: '24em',
      color: token('color-foreground'),
      columns: null,
      dragPreviewBackgroundColor: token('color-surface-raised'),
      dragPreviewBorderColor: token('color-border'),
      dragPreviewBorderWidth: token('border-floating'),
      dragPreviewOpacity: 0.9,
      dragPreviewRadius: token('radii-floating'),
      dragPreviewShadow: token('shadow-floating'),
      errorColor: token('color-danger'),
      footerGap: token('space-sm'),
      footerItemGap: token('space-md'),
      headingBackgroundColor: token('color-background'),
      headingColor: null,
      headingPosition: 'sticky',
      moreBorderColor: token('color-border'),
      moreHoverBackgroundColor: token('color-surface-raised'),
      morePaddingBlock: token('space-2xs'),
      morePaddingInline: token('space-sm'),
      moreRadius: token('radii-sm'),
      paddingBlock: product(token('space-control'), 0.5),
      paddingInline: null,
      ruleColor: token('color-border'),
      text: token('text-control'),
      toggleColor: token('color-foreground-muted'),
      toggleGap: token('space-2xs'),
      toggleSize: token('size-icon-tight'),
      toolbarGap: token('space-sm'),
    },
    own: {
      collectionInsetBlock: null,
      collectionInsetInline: null,
      dataTableFade: null,
      dataTableFadeSize: null,
      tableHeadingBackgroundColor: null,
      tableHeadingColor: null,
      tableHeadingLabelDisplay: null,
      tableHeadingLabelOverflow: null,
      tableHeadingLabelWhiteSpace: null,
      tableHeadingLayer: null,
      tableHeadingPaddingBlock: null,
      tableHeadingPaddingInline: null,
      tableHeadingPosition: null,
      tableHeadingRuleColor: null,
      tableHeadingText: null,
    },
    props: { bleed: oneOf(['inset', 'none']) },
    stylesheet: 'data-table/root/data-table-root.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule }) => {
    const said = {
      fontFamily: token('font-sans'),
      fontSize: token('text-sm'),
      margin: token('space-none'),
      paddingBlock: token('space-md'),
      paddingInline: token('space-sm'),
      textAlign: 'center',
    } as const
    const leadBox = {
      alignItems: 'center',
      borderBlockEnd: [token('border-thin'), 'solid', hook.ruleColor],
      boxSizing: 'border-box',
      display: 'flex',
      minBlockSize: token('size-control'),
      justifyContent: 'center',
      paddingBlock: hook.paddingBlock,
      paddingInline: first(hook.paddingInline, token('space-sm')),
    } as const
    /* The press reaches `--helix-size-target`, in a transparent box. */
    const reach = {
      content: '""',
      inset: quotient(difference(token('size-target'), '100%'), '-2'),
      position: 'absolute',
    } as const
    const heldHead = {
      backgroundColor: hook.headingBackgroundColor,
      insetBlockStart: 0,
      position: hook.headingPosition,
      zIndex: token('layer-sticky'),
    } as const
    return [
      /* **No floor of its own in a grid or flex track**, as Table's host has,
         whose `overflow-x: auto` takes the floor away. The columns' widths
         were the host's minimum, so in a 280 pixel track the table took 381
         and widened the page; with none it takes the track and its grid
         scrolls inside it. */
      on('host', [
        rule({
          display: 'block',
          minInlineSize: 0,
          position: 'relative',
          own: {
            collectionInsetBlock: token('space-md'),
            collectionInsetInline: token('space-sm'),
          },
        }),
        rule({ print: true }, { backgroundColor: 'transparent' }),
      ]),
      on(['toolbar', 'table', 'footer'], [web([rule({ gridColumn: '1 / -1' })])]),
      on('table', [
        web([
          rule(
            { supports: '(animation-timeline: scroll())' },
            {
              animation: ['data-table-edges', 'linear', 'both'],
              animationTimeline: fn('scroll', 'self inline'),
            },
          ),
          rule({
            display: 'grid',
            gridTemplateColumns: first(
              hook.columns,
              measured('data-table-template', 'minmax(0, 1fr)'),
            ),
            inlineSize: '100%',
            maskImage: fn(
              'linear-gradient',
              own.dataTableFade,
              'transparent',
              ['#000', measured('_data-table-fade-start', '0rem')],
              ['#000', difference('100%', measured('_data-table-fade-end', '0rem'))],
              'transparent',
            ),
            overflowX: 'auto',
            /* The fade at an edge with more behind it, wide enough to read as one. */
            own: {
              dataTableFade: 'to right',
              dataTableFadeSize: sum(token('space-xl'), token('space-md')),
            },
          }),
          rule({ dir: 'rtl' }, { own: { dataTableFade: 'to left' } }),
          rule({ reducedMotion: true }, { animation: 'none' }),
          rule(
            { windowed: true },
            { blockSize: hook.blockSize, overflowY: 'auto', overscrollBehavior: 'contain' },
          ),
          rule({ print: true }, { overflowX: 'visible' }),
          rule({ print: true, windowed: true }, { blockSize: 'auto', overflowY: 'visible' }),
        ]),
        native([rule({ windowed: true }, { blockSize: hook.blockSize })]),
        native([rule({ loading: true }, { opacity: token('opacity-busy') })]),
      ]),
      /* Written out: while it loads, the rows' cells dim, since a row draws no box, and the
         column headings that say what the rows are stay. */
      on({ part: 'row', selector: ':host([loading]) [part~="row"] > *' }, [
        web([rule({ opacity: token('opacity-busy') })]),
      ]),
      on('head', [
        web([rule({ display: 'contents' })]),
        native([rule({ display: 'flex', flexDirection: 'row' })]),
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
      include(dataTableRows),
      on('checkbox', [
        /* **A table's checkbox is a step under the density's.** A row's words
           are the control text, 13 at the default density, and a 20 pixel box
           beside them read half again their size. The tight step is 16 there,
           as an icon button's glyph is. Only the drawn box: the press still
           takes the whole target. After the rows, since the head and the rows
           share their `display: contents` rule. */
        web([rule({ '--checkbox-size': token('size-checkbox-tight') })]),
        native([rule({ alignSelf: 'center' })]),
      ]),
      on({ part: 'checkbox', selector: '[part~="checkbox"]::part(field)' }, [
        web([rule({ alignItems: 'center' })]),
      ]),
      on({ part: 'cell', selector: '[part~="cell"]' }, [
        web([rule({ textAlign: hook.cellAlign })]),
      ]),
      on({ part: 'row', selector: '[part~="row"] > *' }, [
        web([rule({ backgroundColor: hook.rowBackgroundColor })]),
      ]),
      /* **Grouped rows.** A group and its band are rows of the one grid, so
         neither takes a box, and every group's cells sit on the same column
         tracks. The band is one cell across every column: a quiet fill, the
         group's name in the heading weight, and its count muted after it. The
         band's words take the table's ink on the row, a part that paints no
         ground; the cell sets only the fill, so no one rule names an ink beside
         a ground the surface model has not measured. Before the bleed, which
         reaches the band's fill out as a row's. */
      on(['group', 'band'], [web([rule({ color: hook.color, display: 'contents' })])]),
      on('band-cell', [
        web([
          rule({
            alignItems: 'center',
            backgroundColor: hook.bandBackgroundColor,
            borderBlockEnd: [token('border-thin'), 'solid', hook.ruleColor],
            boxSizing: 'border-box',
            display: 'flex',
            fontFamily: token('font-sans'),
            fontSize: hook.text,
            gap: token('space-xs'),
            gridColumn: '1 / -1',
            minBlockSize: token('size-control'),
            paddingBlock: hook.paddingBlock,
            paddingInline: hook.paddingInline([token('space-none'), token('space-md')]),
          }),
          /* The name in its weight says where a group starts, on paper as on
             screen. */
          rule({ print: true }, { backgroundColor: 'transparent' }),
        ]),
      ]),
      on('band-name', [web([rule({ fontWeight: token('weight-semibold') })])]),
      on('band-count', [
        web([rule({ color: hook.bandCountColor, fontVariantNumeric: 'tabular-nums' })]),
      ]),
      include(dataTableBleed),
      on({ part: 'row', selector: ':host([row-link]) [part~="row"] > [part~="cell"]' }, [
        web([rule({ cursor: 'pointer' })]),
      ]),
      on(
        {
          part: 'row',
          selector: '[part~="row"]:not([aria-selected="true"]):hover > *',
        },
        [web([rule({ canHover: true }, { backgroundColor: hook.rowHoverBackgroundColor })])],
      ),
      on({ part: 'row', selector: '[part~="row"][aria-selected="true"] > *' }, [
        web([
          rule({
            backgroundColor: hook.selectedBackgroundColor,
          }),
        ]),
      ]),
      on('row-grip-button', [
        web([
          rule({
            all: 'unset',
            alignItems: 'center',
            borderRadius: token('radii-sm'),
            boxSizing: 'border-box',
            color: hook.gripColor,
            cursor: 'grab',
            display: 'inline-flex',
            paddingBlock: token('space-2xs'),
            position: 'relative',
            touchAction: 'none',
          }),
          rule({ active: true }, { cursor: 'grabbing' }),
        ]),
      ]),
      /* **The press reaches `--helix-size-target`**, in a transparent box, so
         nothing drawn moves: a row's grip was 14 by 22 and Load more 28 tall to
         a finger. Against the row above and below, a grip's box reaches 2
         pixels into a 40 pixel row's neighbors. */
      on({ after: 'row-grip-button' }, [web([rule(reach)])]),
      on({ part: 'row-grip-button', selector: '[part="row-grip-button"][aria-disabled="true"]' }, [
        web([
          rule({
            cursor: 'default',
            opacity: hook.gripDisabledOpacity,
          }),
        ]),
      ]),
      on('row-grip-mark', [web([rule({ blockSize: '1em', inlineSize: '1em' })])]),
      on({ part: 'row', selector: '[part~="row"][part~="row-dragging"] > *' }, [
        web([rule({ opacity: hook.draggingOpacity })]),
      ]),
      on({ part: 'row', selector: '[part~="row"][part~="row-drop-before"] > *' }, [
        web([
          rule({
            boxShadow: ['inset', 0, hook.dropIndicatorSize, 0, 0, hook.dropIndicatorColor],
          }),
        ]),
      ]),
      on({ part: 'row', selector: '[part~="row"][part~="row-drop-after"] > *' }, [
        web([
          rule({
            boxShadow: [
              'inset',
              0,
              product(hook.dropIndicatorSize, '-1'),
              0,
              0,
              hook.dropIndicatorColor,
            ],
          }),
        ]),
      ]),
      on({ slotted: 'helix-table-column' }, [
        web([
          rule({
            own: {
              tableHeadingColor: hook.headingColor,
              /* **A heading ends in an ellipsis too**, as a value does,
                 relayed to the column, whose own heading wraps inside a
                 `Table`. */
              tableHeadingLabelDisplay: 'block',
              tableHeadingLabelOverflow: 'hidden',
              tableHeadingLabelWhiteSpace: 'nowrap',
              tableHeadingPaddingBlock: measured('data-table-padding-block'),
              tableHeadingPaddingInline: hook.paddingInline,
              tableHeadingRuleColor: measured('data-table-rule-color'),
              tableHeadingText: measured('data-table-text'),
            },
          }),
          /* **A grouped table's headings stick too**, over every group, so a
             reader deep in the third group still reads which column is which.
             They stick in the box that scrolls them, the `table` part, which
             takes a page's height through `::part(table)`.
             `--data-table-heading-position: static` lets them go. */
          rule([{ windowed: true }, { grouped: true }], {
            own: {
              tableHeadingBackgroundColor: hook.headingBackgroundColor,
              tableHeadingLayer: token('layer-sticky'),
              tableHeadingPosition: hook.headingPosition,
            },
          }),
        ]),
      ]),
      on({ slotted: 'helix-table-column[sortable]' }, [web([rule({ cursor: 'pointer' })])]),
      /* Written out: a chosen row's checkbox cell holds two names. */
      on({ part: 'select', selector: '[part~="select"]' }, [web([rule(leadBox)])]),
      /* The checkbox heading is this sheet's own box, and sticks beside them. */
      on(
        ['select-all', 'grip-head'],
        [rule(leadBox), web([rule([{ windowed: true }, { grouped: true }], heldHead)])],
      ),
      on('row-grip', [web([rule(leadBox)])]),
      /* The box column: its checkbox at the start, its padding the row's own. */
      on({ part: 'select', selector: ':host [part~="select"], :host [part="select-all"]' }, [
        web([
          rule({
            justifyContent: 'flex-start',
            paddingBlock: token('space-none'),
            paddingInlineEnd: first(hook.paddingInline, token('space-md')),
            paddingInlineStart: first(hook.paddingInline, token('space-none')),
          }),
        ]),
      ]),
      on({ part: 'grip-head', selector: '[part="grip-head"]::before' }, [
        web([rule({ content: '""', inlineSize: '1em' })]),
      ]),
      on(
        {
          part: 'select',
          selector: '[part~="row-last"] [part~="select"], [part~="row-last"] [part="row-grip"]',
        },
        [web([rule({ borderBlockEndColor: 'transparent' })])],
      ),
      on('toolbar', [
        rule({ paddingBlockEnd: hook.toolbarGap }),
        rule({ part: { 'data-empty': true } }, { display: 'none' }),
      ]),
      on('footer', [
        rule({
          alignItems: 'center',
          display: 'flex',
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: hook.footerItemGap,
          paddingBlockStart: hook.footerGap,
        }),
        rule({ part: { 'data-empty': true } }, { display: 'none' }),
        web([
          rule(
            { part: { 'data-held': true } },
            {
              minBlockSize: sum(
                first(measured('pagination-size'), token('size-control-tight')),
                hook.footerGap,
              ),
            },
          ),
          /* On a touch screen the pages grow to the target, and so does the
             row held for them: at the control height alone it stood 12 pixels
             short at 390. */
          rule(
            { coarsePointer: true, part: { 'data-held': true } },
            {
              minBlockSize: sum(
                fn(
                  'max',
                  first(measured('pagination-size'), token('size-control-tight')),
                  token('size-target'),
                ),
                hook.footerGap,
              ),
            },
          ),
          rule({ print: true }, { display: 'none' }),
        ]),
      ]),
      on('pagination', [rule({ marginInlineStart: 'auto' })]),
      on({ part: 'pagination', selector: '[part="footer"][data-held] [part="pagination"]' }, [
        web([rule({ visibility: 'hidden' })]),
      ]),
      on(
        ['empty', 'loading'],
        [
          web([rule({ gridColumn: '1 / -1' })]),
          native([rule({ ...said, color: token('color-foreground-muted') })]),
        ],
      ),
      /* **A loading table with no rows keeps the room its rows will take**: as
         many as `loading-rows` asks, or a page of a paginated table, a row
         being the control height every cell is held to. The line stays at the
         top of it. Nothing while it asks for none. */
      on('loading', [
        web([
          rule({
            boxSizing: 'border-box',
            minBlockSize: product(measured('_data-table-loading-rows', 0), token('size-control')),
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
            minBlockSize: token('size-control'),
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
              'data-table-skeleton-pulse',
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
      keyframes('data-table-skeleton-pulse', { '50%': { opacity: 0.4 } }),
      /* **The error line wraps inside the columns it spans**, as Table's does.
         On one line its words set the columns' widths: at 280 a 58 character
         message and a button to try again widened the grid to 500. */
      on('error', [
        rule({ ...said, color: hook.errorColor, web: { gridColumn: '1 / -1' } }),
        web([rule({ contain: 'inline-size' })]),
      ]),
      on({ region: 'error', slotted: '*' }, [rule({ marginInlineStart: token('space-sm') })]),
      on({ part: 'toggle', selector: '[part~="toggle"]' }, [
        web([
          rule({
            alignItems: 'center',
            background: 'none',
            blockSize: hook.toggleSize,
            border: 'none',
            color: hook.toggleColor,
            cursor: 'pointer',
            display: 'inline-flex',
            inlineSize: hook.toggleSize,
            justifyContent: 'center',
            marginInlineEnd: hook.toggleGap,
            padding: token('space-none'),
            verticalAlign: 'middle',
          }),
        ]),
      ]),
      on('more-cell', [
        rule({
          display: 'flex',
          flexDirection: 'row',
          paddingBlock: hook.paddingBlock,
          web: { gridColumn: '1 / -1' },
        }),
      ]),
      on('more-button', [
        rule({
          backgroundColor: 'transparent',
          border: [token('border-thin'), 'solid', hook.moreBorderColor],
          borderRadius: hook.moreRadius,
          paddingBlock: hook.morePaddingBlock,
          paddingInline: hook.morePaddingInline,
          color: hook.color,
          fontFamily: token('font-sans'),
          fontSize: hook.text,
          position: 'relative',
          web: { cursor: 'pointer' },
        }),
        /* The hover wash fades in and out, over `feedback` on its curve, as
           Menu Item and Button do; it snapped. */
        rule({
          transition: ['background-color', token('duration-feedback'), token('easing-feedback')],
        }),
        rule({ hover: true }, { backgroundColor: hook.moreHoverBackgroundColor }),
      ]),
      /* The same box, for this part too. */
      on({ after: 'more-button' }, [web([rule(reach)])]),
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
      include(dataTableEditing),
      /* Rows slide to their new places at the pace of a change that answers a
         hand, a sort included. The table reads these from its script, so they are set here
         rather than read with a fallback, and a page setting either on the element
         wins over this rule. A phone moves nothing: its rows stand in their new
         places at once. **A changed row lights up in `--helix-color-changed`**,
         the wash every live-update highlight takes and core's `flashChange`
         draws by default, so a theme that sets it sets this too. */
      on('host', [
        web([
          rule({
            '--data-table-flash-color': token('color-changed'),
            '--data-table-move-duration': token('duration-normal'),
            '--data-table-move-easing': token('easing-standard'),
          }),
        ]),
      ]),
    ]
  },
)
