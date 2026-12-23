import {
  difference,
  first,
  inherited,
  list,
  measured,
  native,
  product,
  quotient,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import column from './headless.js'

/**
 * One column of a table, in its styled tier: a header cell, with the same rule
 * and inset as the cells below it, so the heading and its column read as one
 * line down the table.
 *
 * **Weight and color carry the heading, not capitals or a smaller size.** The
 * caption treatment is a step smaller than the column it names, which reads as
 * a footnote to its own data.
 *
 * **Taller than a row**, because the header is a band rather than the first row
 * of data.
 *
 * **Each `--_table-heading-*` is a data table's hooks, relayed.** That table's
 * sheet can reach the column element and not the box inside it, so it sets these
 * on the column and they inherit in here. Unset, each falls back to what a
 * heading is in either table.
 *
 * **The heading's words and chevrons are one button.** The chevrons stay quiet
 * until one of them is the current direction.
 *
 * **The heading goes to the edge its values go to**, so `Size` sits over digits
 * set to the end rather than at the start above them.
 *
 * **A grip is quiet until held**, and a separator is a strip on the edge, wider
 * than the line it draws, because a one pixel target is one nobody can grab.
 * The strip stands inside the heading's end padding: straddling the boundary, it
 * covered the next heading's grip and pushed the last column out past the
 * table's scroll box.
 */
export default styles(
  column,
  {
    prefix: 'table',
    hooks: {
      paddingBlock: null,
      ruleColor: token('color-border'),
    },
    own: {
      tableBleedEnd: null,
      tableBleedFill: null,
      tableBleedStart: null,
      tableHeadingBackdrop: null,
      tableHeadingBackgroundColor: null,
      tableHeadingBleedRadius: null,
      tableHeadingLayer: null,
      tableHeadingPosition: null,
    },
    stylesheet: 'table/column/table-column.generated.css',
  },
  ({ hook, on, own, rule }) => {
    const ring = [
      rule(
        { focusVisible: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
          outlineOffset: token('size-focus-offset'),
        },
      ),
    ]
    /* The quiet ink. The web's chevrons carry the rest as attributes on the element. */
    const chevron = [
      rule({
        stroke: token('color-foreground-subtle'),
        transition: ['stroke', token('duration-feedback'), token('easing-feedback')],
      }),
      native([
        rule({ fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', strokeWidth: 1.9 }),
      ]),
    ]
    return [
      on('host', [
        /* Unset on every column, so a column of a table inside the first cell of a
           table that bleeds takes nothing from that cell. The table's own setting
           wins over this one, since a rule of the shadow root a column is slotted
           into is stronger than the column's own. `table-heading-bleed-radius`
           squares the reach where a table's rows scroll under its headings. */
        web([
          rule({
            display: 'contents',
            own: { tableBleedEnd: 'initial', tableBleedStart: 'initial' },
          }),
        ]),
        native([
          rule({ flexGrow: 1 }),
          /* The menu stands beside the column on a phone, so the rule runs under both. */
          rule(
            { hasMenu: true },
            {
              borderBlockEnd: [
                token('border-thin'),
                'solid',
                measured('_table-heading-rule-color', hook.ruleColor),
              ],
            },
          ),
        ]),
      ]),
      on('column', [
        rule({
          alignItems: 'center',
          backgroundColor: own.tableHeadingBackgroundColor('transparent'),
          borderBlockEnd: [
            token('border-thin'),
            'solid',
            measured('_table-heading-rule-color', hook.ruleColor),
          ],
          boxSizing: 'border-box',
          color: measured('_table-heading-color', token('color-foreground-muted')),
          display: 'flex',
          fontFamily: token('font-sans'),
          fontSize: measured('_table-heading-text', token('text-control')),
          fontWeight: token('weight-semibold'),
          minBlockSize: token('size-control-loose'),
          minInlineSize: 0,
          paddingBlock: measured(
            '_table-heading-padding-block',
            first(hook.paddingBlock, token('space-none')),
          ),
          paddingInline: measured(
            '_table-heading-padding-inline',
            list([token('space-none'), token('space-md')]),
          ),
          web: {
            /* A long unbroken word breaks inside its column, and stays off the next one. */
            overflowWrap: 'anywhere',
            backdropFilter: own.tableHeadingBackdrop('none'),
            insetBlockStart: 0,
            position: own.tableHeadingPosition('relative'),
            zIndex: own.tableHeadingLayer('auto'),
          },
        }),
        native([
          rule({ flexDirection: 'row', flexGrow: 1 }),
          rule({ hasMenu: true }, { borderBlockEndWidth: token('space-none'), flexGrow: 0 }),
        ]),
        rule({ textAlign: 'center' }, { justifyContent: 'center' }),
        rule({ textAlign: 'end' }, { justifyContent: 'flex-end' }),
        web([
          rule(
            { focusVisible: true },
            {
              outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
              outlineOffset: product(token('size-focus-offset'), '-1'),
            },
          ),
        ]),
      ]),
      on('sort', [
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          alignItems: 'center',
          boxSizing: 'border-box',
          display: 'inline-flex',
          flex: '1',
          gap: token('space-2xs'),
          minInlineSize: 0,
          position: 'relative',
        }),
        rule({ textAlign: 'center' }, { justifyContent: 'center' }),
        /* The chevrons come before the words here, so the words stay over the values
           they name. `flex-start` because `row-reverse` turns the main axis around. */
        rule({ textAlign: 'end' }, { flexDirection: 'row-reverse', justifyContent: 'flex-start' }),
        web([rule({ hover: true }, { color: token('color-foreground') })]),
        rule([{ sortedAscending: true }, { sortedDescending: true }], {
          color: token('color-foreground'),
        }),
        /* The sort button shrinks to its words so the menu button sits beside the
           chevrons. A press on the rest of the heading still sorts: the table listens on
           the whole column. */
        rule({ hasMenu: true }, { flex: '0 1 auto' }),
        web(ring),
      ]),
      /* Two chevrons, quiet until one of them is the current direction. The box is
         wider than the chevrons so the hover has room to draw behind them. */
      on('sort-mark', [
        /* At the small icon step, the size of the grip's and the menu button's
           marks, so the heading's three marks are one size. At a step past the
           heading's words they read as too small to aim at. */
        rule({
          blockSize: token('size-icon-sm'),
          borderRadius: token('radii-sm'),
          flex: 'none',
          inlineSize: token('size-icon-sm'),
        }),
        /* The whole heading is the button, so the highlight answers a pointer anywhere
           on it. */
        web([
          rule({ within: { sort: { hover: true } } }, { backgroundColor: token('color-hover') }),
          /* And a step past it under a press, as every control's press steps
             past its hover: a tap on a phone, with no hover first, showed
             nothing. */
          rule({ within: { sort: { active: true } } }, { backgroundColor: token('color-press') }),
        ]),
      ]),
      /* Sorted, both chevrons stay and the one it sorts by is lit, so every
         sortable heading carries the same mark. The other half falls back a step,
         to the ink a border takes under a pointer, so a sorted heading does not
         read alike with an unsorted one. */
      on(['sort-up', 'sort-down'], chevron),
      on('sort-up', [rule({ sortedAscending: true }, { stroke: token('color-foreground') })]),
      on('sort-down', [rule({ sortedDescending: true }, { stroke: token('color-foreground') })]),
      on('sort-up', [rule({ sortedDescending: true }, { stroke: token('color-border-hover') })]),
      on('sort-down', [rule({ sortedAscending: true }, { stroke: token('color-border-hover') })]),
      /* The same quiet ink and hover as the chevrons, so the two marks read as one
         group and neither competes with the words. */
      on('menu-button', [
        web([
          rule({
            all: 'unset',
            alignItems: 'center',
            borderRadius: token('radii-sm'),
            boxSizing: 'border-box',
            color: token('color-foreground-subtle'),
            cursor: 'pointer',
            display: 'inline-flex',
            flex: 'none',
            marginInlineStart: token('space-2xs'),
            padding: token('space-2xs'),
            position: 'relative',
          }),
          /* The words stay over the values they name, so the button goes before the
             chevrons, and the grip stays first. */
          rule(
            { textAlign: 'end' },
            {
              marginInline: list([token('space-none'), token('space-2xs')]),
              order: '-1',
            },
          ),
          rule(
            { hover: true },
            { backgroundColor: token('color-hover'), color: token('color-foreground') },
          ),
          rule({ active: true }, { backgroundColor: token('color-press') }),
        ]),
        web(ring),
      ]),
      /* Written out: the vocabulary names no open menu's button. */
      on({ part: 'menu-button', selector: '[part="menu-button"][aria-expanded="true"]' }, [
        web([rule({ backgroundColor: token('color-hover'), color: token('color-foreground') })]),
      ]),
      /* The press reaches `--helix-size-target`, in a transparent box, so nothing
         drawn moves. */
      on({ after: 'menu-button' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      on('menu-mark', [
        web([rule({ blockSize: token('size-icon-sm'), inlineSize: token('size-icon-sm') })]),
      ]),
      /* The press reaches `--helix-size-target`, in a transparent box, so nothing
         drawn moves. */
      on({ after: 'sort' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      /* Written out: the vocabulary names no last of a kind. The last heading ends
         on the rule with the values under it. */
      on({ part: 'column', selector: ':host(:last-of-type) [part="column"]' }, [
        web([
          rule({
            paddingInline: measured('_table-heading-padding-inline', token('space-none')),
          }),
        ]),
      ]),
      on('grip', [
        rule({
          web: { all: 'unset', cursor: 'grab', touchAction: 'none' },
          alignItems: 'center',
          borderRadius: token('radii-sm'),
          boxSizing: 'border-box',
          color: token('color-foreground-muted'),
          /* Room above and below the mark, so the mark stays under three quarters of the
             button's height. Along the row it stays the mark's width. */
          padding: token('space-2xs'),
          display: 'inline-flex',
          flex: 'none',
          /* After the words, so they line up with the values under them. */
          marginInline: [token('space-2xs'), token('space-none')],
          order: 1,
          position: 'relative',
        }),
        web([
          rule(
            { textAlign: 'end' },
            { marginInline: [token('space-none'), token('space-2xs')], order: '-2' },
          ),
          rule(
            { textAlign: 'center' },
            { marginInline: [token('space-none'), token('space-2xs')], order: '-2' },
          ),
        ]),
        web([rule({ active: true }, { cursor: 'grabbing' })]),
        web(ring),
      ]),
      /* The press reaches `--helix-size-target`, in a transparent box, so
         nothing drawn moves: a column grip pressed 24 by 24 on touch. */
      on({ after: 'grip' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      /* Written out: beside a grip, the sort button shrinks to its words. */
      on({ part: 'sort', selector: '[part="grip"] ~ [part="sort"]' }, [
        web([rule({ flex: [0, 1, 'auto'] })]),
      ]),
      /* Under a pointer, the grip and the menu button show only while the heading is
         hovered or holds focus, or the menu is open, so a row of headings reads as words. */
      on(
        ['grip', 'menu-button'],
        [
          web([
            rule(
              { canHover: true },
              {
                opacity: 0,
                transition: ['opacity', token('duration-fast'), token('easing-feedback')],
              },
            ),
            rule(
              [
                { canHover: true, within: { host: { hover: true } } },
                { canHover: true, within: { host: { focusWithin: true } } },
              ],
              { opacity: 1 },
            ),
          ]),
        ],
      ),
      on({ part: 'menu-button', selector: '[part="menu-button"][aria-expanded="true"]' }, [
        web([rule({ canHover: true }, { opacity: 1 })]),
      ]),
      /* At the small icon step, as the menu button's mark and the chevrons are. */
      on('grip-mark', [
        rule({ blockSize: token('size-icon-sm'), inlineSize: token('size-icon-sm') }),
      ]),
      on('resizer', [
        rule({
          inlineSize: token('space-sm'),
          insetBlock: 0,
          insetInlineEnd: 0,
          position: 'absolute',
          web: { cursor: 'col-resize', touchAction: 'none' },
        }),
        web(ring),
      ]),
      on({ after: 'resizer' }, [
        web([
          rule({
            borderInlineEnd: [token('border-thin'), 'solid', 'transparent'],
            content: '""',
            insetBlock: token('space-xs'),
            insetInlineEnd: 0,
            position: 'absolute',
          }),
          rule({ hover: true }, { borderInlineEndColor: token('color-foreground-muted') }),
          rule({ focusVisible: true }, { borderInlineEndColor: token('color-foreground-muted') }),
        ]),
      ]),
      /* A column a Data Table's view pins stays at its end of the row while the
         table scrolls sideways, over the cells that pass under it. */
      on('column', [
        web([
          rule([{ pinnedStart: true }, { pinnedEnd: true }], {
            /* The column's own hook, read by name, since the family's prefix is Table's. */
            backgroundColor: inherited(
              'table-column-pinned-background-color',
              token('color-background'),
            ),
            position: 'sticky',
            zIndex: 1,
          }),
          rule(
            { pinnedStart: true },
            { insetInlineStart: measured('table-column-pin-offset', '0px') },
          ),
          rule({ pinnedEnd: true }, { insetInlineEnd: measured('table-column-pin-offset', '0px') }),
        ]),
      ]),
      /* **A table's `bleed`, on the first and last heading.** The table sets the
         reach on those two columns; unset, nothing here draws. The fill is the
         heading's own, whole in either form: the headings are a band the rows sit
         under, and a windowed table's rows scroll under them. */
      on({ before: 'column' }, [
        web([
          rule({
            backgroundColor: 'inherit',
            borderEndStartRadius: own.tableHeadingBleedRadius(token('radii-sm')),
            borderStartStartRadius: own.tableHeadingBleedRadius(token('radii-sm')),
            content: own.tableBleedFill('none'),
            insetBlock: [0, product(token('border-thin'), '-1')],
            insetInline: [product(own.tableBleedStart('0px'), '-1'), '100%'],
            pointerEvents: 'none',
            position: 'absolute',
          }),
        ]),
      ]),
      on({ after: 'column' }, [
        web([
          rule({
            backgroundColor: 'inherit',
            borderEndEndRadius: own.tableHeadingBleedRadius(token('radii-sm')),
            borderStartEndRadius: own.tableHeadingBleedRadius(token('radii-sm')),
            content: own.tableBleedFill('none'),
            insetBlock: [0, product(token('border-thin'), '-1')],
            insetInline: ['100%', product(own.tableBleedEnd('0px'), '-1')],
            pointerEvents: 'none',
            position: 'absolute',
          }),
        ]),
      ]),
      /* **A data table's reach, on the heading at either end of its row.**
         The table marks the first and the last heading it draws with
         `data-edge` and relays its reach as `--_table-heading-bleed`, since it
         puts its columns in order by assigning them, and no selector it can
         write knows which one is first. The fill is drawn by the rule above.
         Written out: the mark is the web element's, which the table writes. */
      on({ part: 'column', selector: '[part="column"][data-edge~="start"]' }, [
        web([rule({ own: { tableBleedStart: inherited('_table-heading-bleed') } })]),
      ]),
      on({ part: 'column', selector: '[part="column"][data-edge~="end"]' }, [
        web([rule({ own: { tableBleedEnd: inherited('_table-heading-bleed') } })]),
      ]),
      /* Square, since a data table's rows scroll under its headings while they
         stick, and a rounded corner showed the row passing beneath it. */
      on(
        {
          part: 'column',
          selector: '[part="column"][data-edge]::before, [part="column"][data-edge]::after',
        },
        [web([rule({ borderRadius: token('radii-none') })])],
      ),
      /* **The heading's words**, as they stand unless a table asks for one
         line: a data table's headings end in an ellipsis, as its values do,
         and keep the row's height. A `Table` relays none of these, so its
         headings wrap. Written out: the words are the slot inside either box. */
      on({ part: 'column', selector: '[part="column"] > slot, [part="sort"] > slot' }, [
        web([
          rule({
            display: inherited('_table-heading-label-display', 'contents'),
            minInlineSize: 0,
            overflow: inherited('_table-heading-label-overflow', 'visible'),
            textOverflow: 'ellipsis',
            whiteSpace: inherited('_table-heading-label-white-space', 'normal'),
          }),
        ]),
      ]),
    ]
  },
)
