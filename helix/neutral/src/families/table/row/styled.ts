import {
  difference,
  fn,
  hookOf,
  inherited,
  measured,
  native,
  product,
  quotient,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import row from './headless.js'

/**
 * One row of a table, in its styled tier.
 *
 * **The row generates no box on the web**, so its cells become items of the
 * table's grid, and everything a row looks like is drawn across its cells: the
 * wash of a chosen row, the dimming of a disabled one, and the line where a moved
 * row would land. A phone's row is a line of boxes, and each box takes the same
 * treatment.
 *
 * **The cells the row draws are a cell's box**, the rule under it included.
 *
 * **The disclosure cell's start is inset by the row's depth**, so a row sits
 * under the one it belongs to.
 *
 * **A grip is quiet until a pointer holds it**, and `touch-action: none` lets a
 * drag on a phone's browser move the row and leave the page.
 *
 * **The line where a moved row would land is an inset shadow** on the edge it
 * goes past, which moves nothing around it.
 */
export default styles(
  row,
  {
    prefix: 'table',
    hooks: {
      draggingOpacity: 0.5,
      dropIndicatorColor: token('color-primary'),
      dropIndicatorSize: token('border-thick'),
      expandColor: token('color-foreground-muted'),
      gripColor: token('color-foreground-muted'),
      gripDisabledOpacity: token('opacity-disabled'),
      headingBackgroundColor: token('color-background'),
      indent: token('space-lg'),
      rowCurrentBackgroundColor: token('color-selected'),
      rowDisabledOpacity: token('opacity-disabled'),
      rowHoverBackgroundColor: token('color-hover'),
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
    stylesheet: 'table/row/table-row.generated.css',
  },
  ({ hook, on, own, rule }) => {
    const wash = token('color-primary-subtle')
    const ring = [
      rule(
        { focusVisible: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
          outlineOffset: product(token('size-focus-offset'), '-1'),
        },
      ),
    ]
    const lifted = [
      rule(
        { focusVisible: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
          outlineOffset: token('size-focus-offset'),
        },
      ),
    ]
    const cell = {
      alignItems: 'center',
      borderBlockEnd: [
        token('border-thin'),
        'solid',
        hookOf('table', 'rule-color', token('color-border')),
      ],
      boxSizing: 'border-box',
      display: 'flex',
      minBlockSize: token('size-control'),
      /* Faded while the table loads, on the cells, since the row draws no box. */
      opacity: inherited('_table-busy-opacity', 1),
    } as const
    /* A table's `bleed` places a cell's reach against it, and its inset form clips
       the cell's own fill to its contents and draws it again behind them. */
    const reach = rule({
      backgroundClip: own.tableBleedClip('border-box'),
      isolation: own.tableBleedIsolation('auto'),
      position: own.tableBleedPosition('static'),
    })
    const dragged = [rule({ dragging: true }, { opacity: hook.draggingOpacity })]
    const before = ['inset', '0', hook.dropIndicatorSize, '0', '0', hook.dropIndicatorColor]
    const after = [
      'inset',
      '0',
      product(hook.dropIndicatorSize, '-1'),
      '0',
      '0',
      hook.dropIndicatorColor,
    ]
    const landing = [
      rule({ dropBefore: true }, { boxShadow: before }),
      rule({ dropAfter: true }, { boxShadow: after }),
    ]
    const chosen = [rule({ selected: true }, { backgroundColor: wash })]
    const dimmed = [rule({ disabled: true }, { opacity: hook.rowDisabledOpacity })]
    return [
      on('host', [
        web([rule({ display: 'contents' })]),
        native([rule({ display: 'flex', flexDirection: 'row' })]),
      ]),
      /* Written out: the last row draws no rule under it, the table's own edge being there. */
      on({ part: 'host', selector: ':host(:last-of-type)' }, [
        web([rule({ '--table-rule-color': 'transparent' })]),
      ]),
      /* Written out: **the row a reader is on is filled across every cell**, as
         List fills its `current` row, with the color a selection in a list takes. A
         row has no box of its own to fill. A row that is selected too takes the
         selection's wash, which is why this is before it. */
      on(
        {
          part: 'select',
          selector:
            ':host(:where(:state(current))) [part~="expand"], :host(:where(:state(current))) [part~="grip"], :host(:where(:state(current))) [part~="select"], :host(:where(:state(current))) ::slotted(*)',
        },
        [web([rule({ backgroundColor: hook.rowCurrentBackgroundColor })])],
      ),
      on('select', [
        rule({
          ...cell,
          paddingInline: [token('space-none'), token('space-md')],
        }),
        web([reach]),
        ...chosen,
        ...dimmed,
        ...dragged,
        ...landing,
        web(ring),
      ]),
      on('expand', [
        rule({
          ...cell,
          paddingInline: [
            product(difference(measured('table-row-level', 1), 1), hook.indent),
            token('space-xs'),
          ],
        }),
        web([reach]),
        ...chosen,
        ...dimmed,
        ...dragged,
        ...landing,
        web(ring),
      ]),
      on('grip', [
        rule(cell),
        native([rule({ paddingInline: [token('space-2xs'), token('space-sm')] })]),
        /* The room for the focus ring is the bleed's in a table that bleeds, so the
           grip stands on the words' column there, as Data Table's does. */
        web([
          rule({
            backgroundClip: own.tableBleedClip('border-box'),
            isolation: own.tableBleedIsolation('auto'),
            paddingInline: [
              fn(
                'max',
                token('space-none'),
                difference(token('space-2xs'), own.tableBleedStart(token('space-none'))),
              ),
              token('space-sm'),
            ],
            position: own.tableBleedPosition('static'),
          }),
        ]),
        /* A finger's target across, where the pointer is coarse. */
        web([
          rule(
            { coarsePointer: true },
            {
              paddingInline: quotient(
                difference(token('size-target'), token('size-icon-tight')),
                2,
              ),
              position: 'relative',
            },
          ),
        ]),
        ...chosen,
        ...dragged,
        ...landing,
        web(ring),
      ]),
      on('expand-button', [
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          alignItems: 'center',
          borderRadius: token('radii-sm'),
          boxSizing: 'border-box',
          color: hook.expandColor,
          display: 'inline-flex',
          justifyContent: 'center',
        }),
        web([rule({ hover: true }, { color: token('color-foreground') })]),
        web(lifted),
      ]),
      on('expand-mark', [
        rule({
          blockSize: token('size-icon-tight'),
          inlineSize: token('size-icon-tight'),
          transition: ['rotate', token('duration-fast'), token('easing-standard')],
        }),
        rule({ expanded: true }, { rotate: '90deg' }),
      ]),
      on('grip-button', [
        rule({
          web: { all: 'unset', cursor: 'grab', touchAction: 'none' },
          alignItems: 'center',
          borderRadius: token('radii-sm'),
          boxSizing: 'border-box',
          color: hook.gripColor,
          /* Room above and below the mark, so the mark stays under three quarters of the
             button's height. Along the row it stays the mark's width. */
          paddingBlock: token('space-2xs'),
          display: 'inline-flex',
        }),
        web([rule({ active: true }, { cursor: 'grabbing' })]),
        web(lifted),
        native([rule({ part: { 'data-still': true } }, { opacity: hook.gripDisabledOpacity })]),
      ]),
      /* Written out: a sort decides the order, so the grip does nothing and says so. */
      on({ part: 'grip-button', selector: '[part="grip-button"][aria-disabled="true"]' }, [
        web([rule({ cursor: 'default', opacity: hook.gripDisabledOpacity })]),
      ]),
      /* The press covers the cell where the pointer is coarse. */
      on({ after: 'grip-button' }, [
        web([rule({ coarsePointer: true }, { content: '""', inset: 0, position: 'absolute' })]),
      ]),
      on('grip-mark', [
        rule({ blockSize: token('size-icon-tight'), inlineSize: token('size-icon-tight') }),
      ]),
      /* What a phone's row draws around each cell. */
      /* A phone's checkbox stands at its own height, in the middle of the cell. */
      on('checkbox', [
        /* **A table's checkbox is a step under the density's.** A row's words
           are the control text, 13 at the default density, and a 20 pixel box
           beside them read half again their size. The tight step is 16 there,
           as an icon button's glyph is. Only the drawn box: the press still
           takes the whole target. */
        web([rule({ '--checkbox-size': token('size-checkbox-tight') })]),
        native([rule({ alignSelf: 'center' })]),
      ]),
      on({ part: 'checkbox', selector: '[part~="checkbox"]::part(field)' }, [
        web([rule({ alignItems: 'center' })]),
      ]),
      on('cell-box', [
        native([
          rule({ flexDirection: 'row' }),
          /* The first column stays as the rest pass under it. */
          rule(
            { part: { 'data-pinned': true } },
            { backgroundColor: hook.headingBackgroundColor, zIndex: 1 },
          ),
          ...chosen,
          ...dimmed,
          ...dragged,
          ...landing,
          rule(
            { focusVisible: true },
            {
              outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
              outlineOffset: product(token('size-focus-offset'), '-1'),
            },
          ),
        ]),
      ]),
      /* Written out: the row has no box, and a pointer on any of its cells has it
         hovered, so the wash is across the whole row. */
      on(
        {
          part: 'grip',
          selector:
            ':host(:state(link):hover) [part~="expand"], :host(:state(link):hover) [part~="grip"], :host(:state(link):hover) [part~="select"], :host(:state(link):hover) ::slotted(*)',
        },
        [web([rule({ backgroundColor: hook.rowHoverBackgroundColor })])],
      ),
      /* **A table's `bleed`**, drawn by the row's first and last box, since the row
         has none: a cell of the row's own here, or one of yours, which draws it in
         its own sheet. The table sets every private value this reads.

         The first box is the grip, the checkbox or the disclosure button where the
         row draws one, in that order, and the first of your cells where it draws
         none. **By what comes before each one, never `:first-child`**: a shadow
         root served as declarative shadow DOM holds its `<style>` first, so on a
         served page no box of the row's own is the first child, and the first
         cell lost its reach until the row upgraded. */
      on(
        {
          part: 'grip',
          selector:
            '[part~="grip"], [part~="select"]:not([part~="grip"] ~ *), [part~="expand"]:not([part~="grip"] ~ *, [part~="select"] ~ *), slot:not([part~="expand"] ~ *, [part~="grip"] ~ *, [part~="select"] ~ *)::slotted(:first-child)',
        },
        [web([rule({ own: { tableBleedStart: own.tableBleed } })])],
      ),
      on({ part: 'grip', selector: '::slotted(:last-child)' }, [
        web([rule({ own: { tableBleedEnd: own.tableBleed } })]),
      ]),
      /* Written out: the reach before the first box. In the inset form it is the
         box's whole fill as well, inset from the rules, behind the box's contents. */
      on(
        {
          part: 'grip',
          selector: ':is([part~="expand"], [part~="grip"], [part~="select"])::before',
        },
        [
          web([
            rule({
              backgroundColor: 'inherit',
              borderEndStartRadius: fn('min', own.tableBleedStart('0px'), token('radii-sm')),
              borderStartStartRadius: fn('min', own.tableBleedStart('0px'), token('radii-sm')),
              content: own.tableBleedFill('none'),
              insetBlock: [
                own.tableBleedInset('0px'),
                own.tableBleedInset(product(token('border-thin'), '-1')),
              ],
              insetInline: [product(own.tableBleedStart('0px'), '-1'), own.tableBleedBody('100%')],
              pointerEvents: 'none',
              position: 'absolute',
              zIndex: token('layer-beneath'),
            }),
          ]),
        ],
      ),
      on({ region: 'default', slotted: '*' }, [
        web([
          rule({ opacity: inherited('_table-busy-opacity', 1) }),
          rule({ selected: true }, { backgroundColor: wash }),
          rule({ has: 'disabled' }, { opacity: hook.rowDisabledOpacity }),
          rule({ link: true }, { cursor: 'pointer' }),
          ...dragged,
          ...landing,
        ]),
      ]),
    ]
  },
)
