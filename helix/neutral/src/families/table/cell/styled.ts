import { fn, inherited, list, measured, mix, native, product, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import cell from './headless.js'

/**
 * One cell of a table, in its styled tier.
 *
 * **A stated height rather than one falling out of the padding**, so every row
 * is the same height whatever is in it: a cell holding a tag or an icon button
 * was taller than the text cell beside it, and a table whose rows differ by a
 * few pixels reads as a table nobody measured.
 *
 * **Content, so full foreground and not `foreground-muted`**: that is the color
 * for chrome around something a reader is looking at, and a table's cells are
 * the thing they are looking at. The rules and the column headings are what
 * recede.
 *
 * **The edge is the column's**, which the table publishes because the cell is
 * the consumer's markup and it may write nothing onto it. Both properties:
 * `justify-content` moves a value that fits and `text-align` lines up one that
 * wraps. Under a column that sets no edge both declarations drop out. A phone's
 * row gives the same edge to the box around the cell.
 *
 * **A long identifier breaks rather than running into the column beside it**,
 * with `anywhere` and not `break-word`, because only `anywhere` lowers the
 * min-content size.
 *
 * **A header cell is content and not a label**, so weight carries it and it
 * keeps the foreground and the size of the cells beside it. Not capitals, which
 * cost legibility and are read letter by letter by some screen readers.
 *
 * **The focus ring is inset**, so the table's scrolling box does not clip it.
 */
export default styles(
  cell,
  {
    prefix: 'table',
    hooks: {
      cellMinBlockSize: token('size-control'),
      paddingBlock: product(token('space-control'), 0.5),
      ruleColor: token('color-border'),
    },
    own: {
      tableBleed: null,
      tableBleedBody: null,
      tableBleedClip: null,
      tableBleedEnd: null,
      tableBleedFill: null,
      tableBleedInset: null,
      tableBleedIsolation: null,
      tableBleedPosition: null,
      tableBleedStart: null,
    },
    stylesheet: 'table/cell/table-cell.generated.css',
  },
  ({ hook, on, own, rule }) => [
    on('host', [
      rule({
        alignItems: 'center',
        borderBlockEnd: [token('border-thin'), 'solid', hook.ruleColor],
        boxSizing: 'border-box',
        color: token('color-foreground'),
        display: 'flex',
        fontSize: token('text-control'),
        /* Figures take one width each, so a column of amounts lines up by place. */
        fontVariantNumeric: 'tabular-nums',
        minBlockSize: hook.cellMinBlockSize,
        minInlineSize: 0,
        paddingBlock: hook.paddingBlock,
        paddingInline: [token('space-none'), token('space-md')],
        web: {
          /* A table's `bleed`, on the first and last cell of a row: see below. */
          backgroundClip: own.tableBleedClip('border-box'),
          isolation: own.tableBleedIsolation('auto'),
          justifyContent: measured('table-cell-align'),
          overflowWrap: 'anywhere',
          position: own.tableBleedPosition('static'),
          textAlign: measured('table-cell-align'),
        },
      }),
      /* Unset on every cell, so a cell of a table inside the first cell of a table
         that bleeds takes nothing from that cell; the row's own setting wins over
         this one. */
      web([rule({ own: { tableBleedEnd: 'initial', tableBleedStart: 'initial' } })]),
      /* A whole-pixel line on a touch screen, rounded down: there the text
         steps from 12 to 13 at `sm` on a 19.5 line, and the row came out 32.5
         where its density says 32. Only there: under a mouse the rows already
         land on whole pixels, and a rounded line moved the multi-line cells of
         every reference table. */
      web([
        rule(
          { coarsePointer: true },
          { lineHeight: fn('round', 'down', product('1em', token('leading-normal')), '1px') },
        ),
      ]),
      /* The last column ends on the rule, level with the controls above the table.
         The inset is what separates a column from the next, and this one has no
         next. */
      rule({ child: 'last' }, { paddingInlineEnd: token('space-none') }),
      rule({ header: true }, { fontWeight: token('weight-medium') }),
      /* A cell of elements alone gives its padding to them, so a control stands at its
         own height in the row. */
      web([rule({ text: false }, { paddingBlock: token('space-none') })]),
      web([
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: product(token('size-focus-offset'), '-1'),
          },
        ),
      ]),
      /* A phone's box is as wide as its track, and the words wrap in it. The row
         gives the cell its column's edge as two hooks. */
      native([
        rule({
          flexGrow: 1,
          flexShrink: 1,
          justifyContent: inherited('table-cell-justify', 'flex-start'),
          textAlign: inherited('table-cell-align', 'start'),
        }),
      ]),
    ]),
    /* A cell that holds text of its own flows it as a line of text. Otherwise the
       slot is `display: contents` and each run of text and each element is its
       own flex item, so words sat side by side in columns and broke mid-word at
       390px. A cell of elements alone keeps the flex layout. */
    on({ region: 'default' }, [
      web([rule({ text: true }, { display: 'block', minInlineSize: 0 })]),
    ]),
    /* The cell can shrink and its content could not: a flex item inside keeps an
       automatic minimum of its own until it is told otherwise. */
    on({ region: 'default', slotted: '*' }, [web([rule({ minInlineSize: 0 })])]),
    /* Text in an element takes the padding back, so it lines up with a text cell's. */
    on(
      {
        region: 'default',
        slotted:
          ':is(a, abbr, b, cite, code, em, i, kbd, p, small, span, strong, time, helix-code, helix-format-date, helix-kbd, helix-text)',
      },
      [web([rule({ text: false }, { marginBlock: hook.paddingBlock })])],
    ),
    /* A link passed in reads as a link: the primary ink, underlined quietly. */
    on({ region: 'default', slotted: 'a:not([data-link])' }, [
      web([
        rule({
          color: token('color-primary'),
          textDecoration: 'underline',
          textDecorationColor: mix('currentColor', 35, 'transparent'),
          textDecorationThickness: token('border-thin'),
          textUnderlineOffset: '0.25em',
          transition: list(
            ['color', token('duration-feedback'), token('easing-feedback')],
            ['text-decoration-color', token('duration-feedback'), token('easing-feedback')],
            ['text-decoration-thickness', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        /* And it answers the pointer as any link does, the ink deeper and the
           line full: it kept its resting look under the pointer. */
        rule(
          { hover: true },
          {
            color: token('color-primary-hover'),
            textDecorationColor: 'currentColor',
            textDecorationThickness: '2px',
          },
        ),
      ]),
    ]),
    /* **A table's `bleed`, on the first and last cell of a row.** The row says
       which cell is which through the reach at its start and its end, and the
       table sets the rest of what this reads. In a table that does not bleed,
       every one of them is unset and nothing here draws.

       Written out: `::before` is the reach before the cell, and in the inset
       form the cell's whole fill as well, inset from the rules and behind the
       words, with the cell's own fill clipped to its words, where they cover it.
       `::after` is the reach after it. Each inherits the cell's fill, so hover,
       selection and the current row need no rules of their own here. */
    on({ part: 'host', selector: ':host::before, :host::after' }, [
      web([
        rule({
          backgroundColor: 'inherit',
          content: own.tableBleedFill('none'),
          insetBlock: [
            own.tableBleedInset('0px'),
            own.tableBleedInset(product(token('border-thin'), '-1')),
          ],
          pointerEvents: 'none',
          position: 'absolute',
          zIndex: token('layer-beneath'),
        }),
      ]),
    ]),
    on({ part: 'host', selector: ':host::before' }, [
      web([
        rule({
          borderEndStartRadius: fn('min', own.tableBleedStart('0px'), token('radii-sm')),
          borderStartStartRadius: fn('min', own.tableBleedStart('0px'), token('radii-sm')),
          insetInline: [product(own.tableBleedStart('0px'), '-1'), own.tableBleedBody('100%')],
        }),
      ]),
    ]),
    on({ part: 'host', selector: ':host::after' }, [
      web([
        rule({
          borderEndEndRadius: token('radii-sm'),
          borderStartEndRadius: token('radii-sm'),
          insetInline: ['100%', product(own.tableBleedEnd('0px'), '-1')],
        }),
      ]),
    ]),
  ],
)
