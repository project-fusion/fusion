import { difference, first, measured, product, quotient, sum, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * Data Table's `bleed`: **a row's fill reaches past both ends of its words,
 * unless `bleed="none"`.** The rules stay on the words' column. The fill is
 * rounded where it reaches out, as a list row's is, with the rules on its top
 * and bottom edges: the fill says which row, and the rules say where the
 * table's column of content runs. Ending at the words, the fill put a band's
 * name and a hovered row's first word flush on its edge (reported December
 * 12, 2026).
 *
 * A row has no box to take a margin, so the table takes the room as padding
 * inside the box that scrolls and clips, pulled back out by the same margin,
 * and the first and last cell of each row paint their own fill into it. The
 * table's parent has to leave the room, as a list's does. The headings and a
 * group's band reach as far. After them, a tree grid's row header steps in by
 * its depth.
 */
export default fragment(
  'data-table-bleed',
  {
    parts: ['band-cell', 'cell', 'head', 'row', 'table'],
    hooks: { bleed: null, indent: null, toggleGap: null, toggleSize: null },
    own: {
      dataTableBleed: null,
      dataTableDepth: null,
      dataTableGutter: null,
      tableBleedFill: null,
      tableHeadingBleed: null,
    },
    props: ['bleed'],
  },
  ({ hook, on, own, rule }) => [
    on('host', [
      rule(
        { bleed: { not: 'none' } },
        { own: { dataTableBleed: hook.bleed(token('space-row-bleed')) } },
      ),
      rule({ bleed: 'none' }, { own: { dataTableBleed: '0px' } }),
    ]),
    on('table', [
      web([
        rule(
          { bleed: { not: 'none' } },
          {
            boxSizing: 'content-box',
            marginInline: product(own.dataTableBleed, '-1'),
            paddingInline: own.dataTableBleed,
          },
        ),
      ]),
    ]),
    /* Written out: the first and last cell of every row hold the reach. */
    on(
      {
        part: 'row',
        selector:
          ':host(:not([bleed="none"])) [part~="row"] > :first-child, :host(:not([bleed="none"])) [part~="row"] > :last-child',
      },
      [web([rule({ position: 'relative' })])],
    ),
    /* **A pinned cell stays sticky**, which places its reach as well, and the
       reach takes the ground the cell holds, so what scrolls under a pinned
       column is covered out to the table's edge. */
    on(
      {
        part: 'row',
        selector:
          ':host(:not([bleed="none"])) [part~="row"] > :is([part~="cell-pinned-start"], [part~="cell-pinned-end"])',
      },
      [web([rule({ position: 'sticky' })])],
    ),
    /* Written out: the reach takes the cell's own fill, in every state the rows
       give it, hover, selected, dragging, and nothing at rest. The shadow too,
       so a changed row's wash and the line where a moved row would land reach
       as far. Down over the rule's own thickness, so the fill ends where the
       line under the row does rather than a hair above it. */
    on(
      {
        part: 'row',
        selector:
          ':host(:not([bleed="none"])) [part~="row"] > :first-child::before, :host(:not([bleed="none"])) [part~="row"] > :last-child::after',
      },
      [
        web([
          rule({
            backgroundColor: 'inherit',
            boxShadow: 'inherit',
            content: '""',
            inlineSize: own.dataTableBleed,
            insetBlock: [0, product(token('border-thin'), '-1')],
            pointerEvents: 'none',
            position: 'absolute',
          }),
        ]),
      ],
    ),
    on(
      { part: 'row', selector: ':host(:not([bleed="none"])) [part~="row"] > :first-child::before' },
      [
        web([
          rule({
            borderEndStartRadius: token('radii-sm'),
            borderStartStartRadius: token('radii-sm'),
            insetInlineStart: product(own.dataTableBleed, '-1'),
          }),
        ]),
      ],
    ),
    on(
      { part: 'row', selector: ':host(:not([bleed="none"])) [part~="row"] > :last-child::after' },
      [
        web([
          rule({
            borderEndEndRadius: token('radii-sm'),
            borderStartEndRadius: token('radii-sm'),
            insetInlineEnd: product(own.dataTableBleed, '-1'),
          }),
        ]),
      ],
    ),
    /* **The headings' first box reaches as far**, where it is the table's own,
       a checkbox or a grip heading, on its `::after`, since a grip heading's
       `::before` holds its width. A column heading draws its own, from the
       edge the table marks it with and the reach relayed to it. The fill is
       the heading's: none while the headings scroll, and the ground they stick
       on while they stick, so the rows scrolling under them stay covered past
       the words too, out to a square corner. Written out: the reach is relayed
       to every column. */
    on({ part: 'head', selector: ':host(:not([bleed="none"])) ::slotted(helix-table-column)' }, [
      web([rule({ own: { tableBleedFill: '""', tableHeadingBleed: own.dataTableBleed } })]),
    ]),
    on(
      {
        part: 'head',
        selector:
          ':host(:not([bleed="none"]):not([windowed]):not(:state(grouped))) [part="head"] > :is([part="select-all"], [part="grip-head"]):first-child',
      },
      [web([rule({ position: 'relative' })])],
    ),
    on(
      {
        part: 'head',
        selector:
          ':host(:not([bleed="none"])) [part="head"] > :is([part="select-all"], [part="grip-head"]):first-child::after',
      },
      [
        web([
          rule({
            backgroundColor: 'inherit',
            content: '""',
            inlineSize: own.dataTableBleed,
            insetBlock: [0, product(token('border-thin'), '-1')],
            insetInlineStart: product(own.dataTableBleed, '-1'),
            pointerEvents: 'none',
            position: 'absolute',
          }),
        ]),
      ],
    ),
    /* **A leading checkbox or grip on the words' column**, rather than a step
       in from it. The step was the room between the table's edge and its
       first box, which the bleed now gives, and the box sat centered in its
       track: start aligned with no start padding, it stands where the text of
       a table with no such column would. The track keeps its width, so nothing
       after it moves. */
    on(
      {
        part: 'row',
        selector:
          ':host(:not([bleed="none"])) :where([part~="row"], [part="head"]) > :is([part~="select"], [part="select-all"], [part="row-grip"], [part="grip-head"]):first-child',
      },
      [web([rule({ justifyContent: 'flex-start', paddingInlineStart: token('space-none') })])],
    ),
    /* **Chosen rows next to each other are one block**, as a run of chosen
       rows in a list is one selection: no rule across it and no corners
       inside it, only at its first row's top and its last row's bottom. */
    on(
      {
        part: 'row',
        selector:
          ':host(:not([bleed="none"])) [part~="row"][aria-selected="true"]:has(+ [part~="row"][aria-selected="true"]) > *',
      },
      [web([rule({ borderBlockEndColor: 'transparent' })])],
    ),
    on(
      {
        part: 'row',
        selector:
          ':host(:not([bleed="none"])) [part~="row"][aria-selected="true"]:has(+ [part~="row"][aria-selected="true"]) > :first-child::before, :host(:not([bleed="none"])) [part~="row"][aria-selected="true"]:has(+ [part~="row"][aria-selected="true"]) > :last-child::after',
      },
      [
        web([
          rule({
            borderEndEndRadius: token('radii-none'),
            borderEndStartRadius: token('radii-none'),
          }),
        ]),
      ],
    ),
    on(
      {
        part: 'row',
        selector:
          ':host(:not([bleed="none"])) [part~="row"][aria-selected="true"] + [part~="row"][aria-selected="true"] > :first-child::before, :host(:not([bleed="none"])) [part~="row"][aria-selected="true"] + [part~="row"][aria-selected="true"] > :last-child::after',
      },
      [
        web([
          rule({
            borderStartEndRadius: token('radii-none'),
            borderStartStartRadius: token('radii-none'),
          }),
        ]),
      ],
    ),
    /* **`bleed="inset"`: the fill kept off the rules**, rounded at both ends,
       as a menu draws its highlight, for a table set inside a card or a panel
       of its own. The reach past the words is the bleed's; the gap above and
       below it is half the bleed, so a fill never touches the line it sits
       between.

       A row has no box of its own, so each cell draws its share. The cell
       keeps the background-color every state above gives it and clips it to
       its own glyphs, where the words cover it, so it paints nothing; a
       pseudo-element inherits that color and draws it inset. Hover, selection
       and dragging need no rules of their own here. */
    on({ part: 'row', selector: ':host([bleed="inset"]) [part~="row"] > *' }, [
      web([rule({ backgroundClip: 'text', isolation: 'isolate', position: 'relative' })]),
    ]),
    on({ part: 'row', selector: ':host([bleed="inset"]) [part~="row"] > *::before' }, [
      web([
        rule({
          backgroundColor: 'inherit',
          borderRadius: token('radii-none'),
          content: '""',
          insetBlock: quotient(own.dataTableBleed, 2),
          insetInline: token('space-none'),
          pointerEvents: 'none',
          position: 'absolute',
          zIndex: token('layer-beneath'),
        }),
      ]),
    ]),
    on({ part: 'row', selector: ':host([bleed="inset"]) [part~="row"] > :first-child::before' }, [
      web([
        rule({
          insetBlock: quotient(own.dataTableBleed, 2),
          borderEndStartRadius: token('radii-sm'),
          borderStartStartRadius: token('radii-sm'),
          inlineSize: 'auto',
          insetInlineStart: product(own.dataTableBleed, '-1'),
        }),
      ]),
    ]),
    on({ part: 'row', selector: ':host([bleed="inset"]) [part~="row"] > :last-child::before' }, [
      web([
        rule({
          insetBlock: quotient(own.dataTableBleed, 2),
          borderEndEndRadius: token('radii-sm'),
          borderStartEndRadius: token('radii-sm'),
          insetInlineEnd: product(own.dataTableBleed, '-1'),
        }),
      ]),
    ]),
    on({ part: 'row', selector: ':host([bleed="inset"]) [part~="row"] > :last-child::after' }, [
      web([rule({ content: 'none' })]),
    ]),
    /* A run of chosen rows in the inset form is one block too: the gap
       between two of them closes, over the rule that no longer draws. */
    on(
      {
        part: 'row',
        selector:
          ':host([bleed="inset"]) [part~="row"][aria-selected="true"]:has(+ [part~="row"][aria-selected="true"]) > *::before',
      },
      [
        web([
          rule({
            borderEndEndRadius: token('radii-none'),
            borderEndStartRadius: token('radii-none'),
            insetBlockEnd: product(token('border-thin'), '-1'),
          }),
        ]),
      ],
    ),
    on(
      {
        part: 'row',
        selector:
          ':host([bleed="inset"]) [part~="row"][aria-selected="true"] + [part~="row"][aria-selected="true"] > *::before',
      },
      [
        web([
          rule({
            borderStartEndRadius: token('radii-none'),
            borderStartStartRadius: token('radii-none'),
            insetBlockStart: token('space-none'),
          }),
        ]),
      ],
    ),
    /* **The band's fill reaches as far as a row's**, drawn past each end of
       the cell as a row's is, so its name stays on the words' column and its
       rule on the rules' column. */
    on('band-cell', [web([rule({ bleed: { not: 'none' } }, { position: 'relative' })])]),
    on(
      {
        part: 'band-cell',
        selector:
          ':host(:not([bleed="none"])) [part="band-cell"]::before, :host(:not([bleed="none"])) [part="band-cell"]::after',
      },
      [
        web([
          rule({
            backgroundColor: 'inherit',
            content: '""',
            inlineSize: own.dataTableBleed,
            insetBlock: [0, product(token('border-thin'), '-1')],
            pointerEvents: 'none',
            position: 'absolute',
          }),
        ]),
      ],
    ),
    on({ part: 'band-cell', selector: ':host(:not([bleed="none"])) [part="band-cell"]::before' }, [
      web([
        rule({
          borderEndStartRadius: token('radii-sm'),
          borderStartStartRadius: token('radii-sm'),
          insetInlineStart: product(own.dataTableBleed, '-1'),
        }),
      ]),
    ]),
    on({ part: 'band-cell', selector: ':host(:not([bleed="none"])) [part="band-cell"]::after' }, [
      web([
        rule({
          borderEndEndRadius: token('radii-sm'),
          borderStartEndRadius: token('radii-sm'),
          insetInlineEnd: product(own.dataTableBleed, '-1'),
        }),
      ]),
    ]),
    /* In the inset form the band is one rounded fill across the reach, its
       name on the words' column. */
    on('band-cell', [
      web([
        rule(
          { bleed: 'inset' },
          {
            borderRadius: token('radii-sm'),
            marginInline: product(own.dataTableBleed, '-1'),
            paddingInlineStart: own.dataTableBleed,
          },
        ),
      ]),
    ]),
    on(
      {
        part: 'band-cell',
        selector:
          ':host([bleed="inset"]) [part="band-cell"]::before, :host([bleed="inset"]) [part="band-cell"]::after',
      },
      [web([rule({ content: 'none' })])],
    ),
    /* Written out: a row header holds two names, and steps in by its depth. */
    on({ part: 'cell', selector: ':host([child-field]) [part~="cell-header"]' }, [
      web([
        rule({
          own: {
            dataTableDepth: product(
              difference(measured('data-table-level', 1), '1'),
              first(hook.indent, own.dataTableGutter),
            ),
            dataTableGutter: sum(
              hook.toggleSize(token('size-icon-tight')),
              hook.toggleGap(token('space-2xs')),
            ),
          },
          paddingInlineStart: own.dataTableDepth,
        }),
      ]),
    ]),
    on(
      {
        part: 'cell',
        selector: ':host([child-field]) [part~="cell-header"]:not(:has([part~="toggle"]))',
      },
      [web([rule({ paddingInlineStart: sum(own.dataTableDepth, own.dataTableGutter) })])],
    ),
  ],
)
