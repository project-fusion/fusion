import { first, fn, list, mix, product, sum, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * A table's rows on the web, each a row of cells in one grid and no box of its
 * own, so what a row looks like is drawn across its cells: a chosen row's wash,
 * the rule between rows, a row's grip, and the line where a moved row would land.
 * A phone's rows are `TableRow`s, in Table's rules.
 */
export default fragment(
  'data-table-rows',
  {
    parts: [
      'after',
      'before',
      'cell',
      'grip-head',
      'more',
      'more-cell',
      'row',
      'row-grip',
      'select',
      'select-all',
      'table',
      'toggle-mark',
    ],
    hooks: {
      cellBlockAlign: 'center',
      color: token('color-foreground'),
      paddingBlock: product(token('space-control'), 0.5),
      paddingInline: null,
      ruleColor: token('color-border'),
      text: token('text-control'),
    },
    own: { dataTableFadeSize: null },
  },
  ({ hook, keyframes, on, own, rule }) => {
    return [
      /* Written out: a row carries several names, and one wins by what follows it. */
      on({ part: 'row', selector: '[part~="row"]' }, [web([rule({ display: 'contents' })])]),
      on({ part: 'cell', selector: '[part~="cell"]' }, [
        web([
          rule({
            borderBlockEnd: [token('border-thin'), 'solid', hook.ruleColor],
            boxSizing: 'border-box',
            color: hook.color,
            fontFamily: token('font-sans'),
            fontSize: hook.text,
            fontVariantNumeric: 'tabular-nums',
            /* A control's height at least, as a Table's cell is. */
            minBlockSize: token('size-control'),
            paddingBlock: hook.paddingBlock,
            paddingInline: first(hook.paddingInline, [token('space-none'), token('space-md')]),
          }),
        ]),
      ]),
      /* **Centered from top to bottom**, so a line of text beside a taller
         grip, tag or button sits on the row's middle rather than riding at its
         top. `align-content` rather than a flex box, which would make every
         text node an anonymous item and lose `text-align` above. A cell that
         wraps to the row's full height has no room to move, so long text still
         starts at the top. */
      on({ part: 'cell', selector: '[part~="cell"]' }, [
        web([rule({ alignContent: hook.cellBlockAlign })]),
      ]),
      /* **On the capitals, not on the line box.** A line centered as a box sits
         a pixel or two high to the eye. Trimmed to cap height, and held to a
         line's height as its least, the cell is as tall as it was and the
         capitals are what is centered, `border-box` so the line, the padding
         either side and the rule. Behind `@supports`, as `Avatar` does its
         initials: a browser without it centers the line box. */
      on({ part: 'cell', selector: '[part~="cell"]' }, [
        web([
          rule(
            { supports: '(text-box: trim-both cap alphabetic)' },
            {
              minBlockSize: fn(
                'max',
                token('size-control'),
                sum('1lh', product(hook.paddingBlock, 2), token('border-thin')),
              ),
              textBox: 'trim-both cap alphabetic',
            },
          ),
        ]),
      ]),
      /* **A block inside a cell is trimmed to its text, never to its
         capitals.** Chromium carries a cell's trim into the first and last
         lines of a block a column's `cell` draws in it, by that block's own
         edge, so a block on the cap edge it inherits, the usual truncating
         block with `nowrap` and `overflow: hidden`, clipped every descender:
         "gives" read "aives". On the `text` edge a child's line keeps its
         ascent and descent, and the trim takes only its leading. */
      on({ part: 'cell', selector: '[part~="cell"] > *' }, [
        web([rule({ supports: '(text-box: trim-both cap alphabetic)' }, { textBoxEdge: 'text' })]),
      ]),
      /* **A value longer than its column ends in an ellipsis, on one line**, so
         the row keeps its height and the words never stop at the column's
         edge. A track holds what its cells hold unless the column's `width`
         lets it narrow, or a reader narrows it, so that is where this shows.
         The value is the table's `<bdi>`; a value a column's `cell` draws is
         the column's to fit.

         **Clipped across and never up and down**, and trimmed to its capitals
         as the cell is, so the words sit where an inline value sat and a
         descender below the trimmed line still draws: `overflow: hidden` cut
         "gives" to "aives" in a served table on December 9, 2026. */
      on({ part: 'cell', selector: '[part~="cell"] > bdi' }, [
        web([
          rule({
            display: 'block',
            overflowX: 'clip',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }),
          rule(
            { supports: '(text-box: trim-both cap alphabetic)' },
            { textBoxEdge: 'cap alphabetic' },
          ),
        ]),
      ]),
      /* Beside a tree grid's toggle the value takes the rest of the row
         header, so it ends in its ellipsis there rather than dropping under
         the toggle. */
      on({ part: 'cell', selector: '[part~="cell"]:has(> [part~="toggle"])' }, [
        web([rule({ alignItems: 'center', display: 'flex' })]),
      ]),
      on({ part: 'cell', selector: '[part~="cell"]:has(> [part~="toggle"]) > bdi' }, [
        web([rule({ flex: '1', minInlineSize: 0 })]),
      ]),
      /* Written out: the last column ends on the rule, and the page's last row has none. */
      on({ part: 'cell', selector: '[part~="cell"]:last-child' }, [
        web([
          rule({
            paddingInline: first(hook.paddingInline, token('space-none')),
          }),
        ]),
      ]),
      on({ part: 'cell', selector: '[part~="row-last"] [part~="cell"]' }, [
        web([rule({ borderBlockEndColor: 'transparent' })]),
      ]),
      /* Written out: the ring is on a cell whichever names it holds. */
      on(
        {
          part: 'cell',
          selector:
            '[part~="cell"]:focus-visible, [part="more-cell"]:focus-visible, [part~="select"]:focus-visible, [part="select-all"]:focus-visible, [part="row-grip"]:focus-visible, [part="grip-head"]:focus-visible',
        },
        [
          web([
            /* At the corner every focus ring takes. */
            rule({
              borderRadius: token('radii-sm'),
              outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
              outlineOffset: product(token('size-focus-offset'), '-1'),
            }),
          ]),
        ],
      ),
      /* Written out: before the table upgrades `helix.css` draws on the host's own
         pseudo-elements, and only an important rule here wins that back. */
      on(
        { part: 'table', selector: ':host(:not(:defined))::before, :host(:not(:defined))::after' },
        [web([rule({ content: 'none !important' })])],
      ),
      /* The caret turns as its row opens and shuts, as a tree's chevron does. */
      on('toggle-mark', [
        web([
          rule({
            blockSize: '100%',
            inlineSize: '100%',
            transition: ['rotate', token('duration-fast'), token('easing-standard')],
          }),
        ]),
      ]),
      /* The hover wash fades in and out, over `feedback` on its curve, as Menu
         Item and Button do; it snapped. */
      on({ part: 'row', selector: '[part~="row"] > *' }, [
        web([
          rule({
            transition: ['background-color', token('duration-feedback'), token('easing-feedback')],
          }),
        ]),
      ]),
      /* **On a touch screen a row a person can act on reaches the target**,
         as a List's does: one with a grip, a checkbox, a row link, or a link
         or a button in a cell, so no press is cut by the rows beside it. A
         read-only row keeps the control height, and every row does under a
         mouse. Written out: the vocabulary names no part a row holds. */
      on(
        {
          part: 'row',
          selector:
            '[part~="row"]:has(> [part="row-grip"]) > *, :host([selectable]) [part~="row"] > *, :host([row-link]) [part~="row"] > *, [part~="row"]:has(a[href], button) > *',
        },
        [web([rule({ coarsePointer: true }, { minBlockSize: token('size-target') })])],
      ),
      /* And the grip's column is as wide, so the table's scrolling edge does
         not cut the press at the start: it was 41 wide. */
      on(
        ['row-grip', 'grip-head'],
        [web([rule({ coarsePointer: true }, { minInlineSize: token('size-target') })])],
      ),
      /* **A link a column's `cell` returns reads as one**, in the ink and
         underline prose gives a link, as a link written in a Table cell does.
         The cell is drawn in this shadow root, where the page's rules stop, so
         a bare anchor drew the browser's own blue under every brand. Not a
         link that names its own look with `data-link`. */
      on({ part: 'cell', selector: '[part~="cell"] a:any-link:not([data-link])' }, [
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
        ]),
      ]),
      on({ part: 'cell', selector: '[part~="cell"] a:any-link:not([data-link]):hover' }, [
        web([
          rule({
            color: token('color-primary-hover'),
            textDecorationColor: 'currentColor',
            textDecorationThickness: '2px',
          }),
        ]),
      ]),
      on('more', [web([rule({ display: 'contents' })])]),
      on(['before', 'after'], [web([rule({ gridColumn: '1 / -1' })])]),
      keyframes('data-table-edges', {
        '0%': {
          '--_data-table-fade-end': own.dataTableFadeSize,
          '--_data-table-fade-start': '0rem',
        },
        '5%, 95%': {
          '--_data-table-fade-end': own.dataTableFadeSize,
          '--_data-table-fade-start': own.dataTableFadeSize,
        },
        '100%': {
          '--_data-table-fade-end': '0rem',
          '--_data-table-fade-start': own.dataTableFadeSize,
        },
      }),
    ]
  },
)
