import { difference, list, native, product, quotient, sum, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * Date Picker's month header and its periods: the heading between the two
 * controls, the controls themselves, the button that opens the months or
 * the years, and the grid of periods it opens, the chosen one in the chosen
 * day's fill, and the read-only mark on a chosen day or period. Date Picker's
 * table takes it in last.
 */
export default fragment(
  'date-picker-header',
  {
    parts: [
      'day',
      'header',
      'heading',
      'previous',
      'next',
      'previous-mark',
      'next-mark',
      'heading-button',
      'heading-text',
      'periods',
      'period-row',
      'period',
    ],
    hooks: { periodSize: null, selectedBackgroundColor: null },
    props: ['readonly'],
    own: { calendarDay: null, calendarReach: null, calendarRow: null, calendarTrack: null },
  },
  ({ hook, on, own, rule }) => {
    /* The web's own selectors, for what the vocabulary reads on no part. */
    const sel0 =
      '[part="previous"]:hover:not(:disabled, [aria-disabled="true"]), [part="next"]:hover:not(:disabled, [aria-disabled="true"])'
    const sel1 =
      ':host(:not(:disabled)) [part="previous"]:disabled, :host(:not(:disabled)) [part="previous"][aria-disabled="true"], :host(:not(:disabled)) [part="next"]:disabled, :host(:not(:disabled)) [part="next"][aria-disabled="true"]'
    const sel3 =
      '[part="previous"]:active:not(:disabled, [aria-disabled="true"]), [part="next"]:active:not(:disabled, [aria-disabled="true"])'
    const sel2 = '[part~="period"]:hover:not([aria-disabled])'
    const ring = {
      outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
      outlineOffset: token('size-focus-offset'),
    }
    const solid = {
      backgroundColor: hook.selectedBackgroundColor(token('color-primary-surface')),
      color: token('color-foreground-on-primary'),
    }
    const readonlyMark = {
      backgroundColor: 'transparent',
      boxShadow: ['inset', 0, 0, 0, token('border-thick'), token('color-border-readonly')],
      color: token('color-foreground'),
    }
    const spent = { cursor: 'default', opacity: token('opacity-disabled') }
    const glyph = {
      '--icon-size': token('size-icon-tight'),
      blockSize: token('size-icon-tight'),
      inlineSize: token('size-icon-tight'),
    }
    const fade = list(
      ['background-color', token('duration-feedback'), token('easing-feedback')],
      ['color', token('duration-feedback'), token('easing-feedback')],
    )
    const reach = {
      content: '""',
      inset: quotient(difference(token('size-target'), '100%'), '-2'),
      position: 'absolute',
    }
    return [
      on('header', [
        rule({
          alignItems: 'center',
          display: 'grid',
          gap: token('space-2xs'),
          gridTemplateColumns: [own.calendarDay, '1fr', own.calendarDay],
          /* With density, so the title keeps its distance from the names. */
          marginBlockEnd: sum(token('space-control'), token('space-xs')),
        }),
        native([rule({ display: 'flex', flexDirection: 'row' })]),
      ]),
      on('heading', [
        rule({
          fontSize: token('text-sm'),
          fontWeight: token('weight-medium'),
          gridColumn: 2,
          textAlign: 'center',
        }),
        native([
          rule({ flexBasis: 0, flexGrow: 1 }),
          rule(
            { part: { 'data-lone-start': true } },
            {
              marginInlineStart: sum(own.calendarDay, token('space-2xs')),
            },
          ),
          rule(
            { part: { 'data-lone-end': true } },
            {
              marginInlineEnd: sum(own.calendarDay, token('space-2xs')),
            },
          ),
        ]),
      ]),
      on(
        ['previous', 'next'],
        [
          rule({
            web: { all: 'unset' },
            boxSizing: 'border-box',
            alignItems: 'center',
            blockSize: own.calendarDay,
            borderRadius: token('radii-sm'),
            color: token('color-foreground-muted'),
            cursor: 'pointer',
            display: 'inline-flex',
            inlineSize: own.calendarDay,
            justifyContent: 'center',
            position: 'relative',
            /* The hover wash fades in and out, over `feedback` on its curve, as
               Menu Item and Button do; it snapped. */
            transition: fade,
          }),
          rule({ focusVisible: true }, ring),
          native([
            rule(
              { active: true, part: { disabled: false } },
              { backgroundColor: token('color-press') },
            ),
            rule({ formDisabled: false, part: { disabled: true } }, spent),
            rule({ part: { 'data-hidden': true } }, { display: 'none' }),
          ]),
        ],
      ),
      /* The web says the end of the months with `aria-disabled`, and stays focusable. */
      on({ part: 'previous', selector: sel0 }, [
        web([
          rule({
            backgroundColor: token('color-surface-sunken'),
            color: token('color-foreground'),
          }),
        ]),
      ]),
      /* A press, at the hover's weight and after it, which outranked it. */
      on({ part: 'previous', selector: sel3 }, [
        web([rule({ backgroundColor: token('color-press') })]),
      ]),
      on({ part: 'previous', selector: sel1 }, [web([rule(spent)])]),
      on('previous', [rule({ gridColumn: 1 })]),
      on('next', [rule({ gridColumn: 3 })]),
      on({ after: 'previous' }, [web([rule(reach)])]),
      on({ after: 'next' }, [web([rule(reach)])]),
      on(['previous-mark', 'next-mark'], [rule(glyph)]),
      on('heading-button', [
        rule({
          web: { all: 'unset' },
          boxSizing: 'border-box',
          borderRadius: token('radii-sm'),
          cursor: 'pointer',
          paddingInline: token('space-2xs'),
          transition: fade,
        }),
        rule(
          { hover: true, part: { disabled: false } },
          { backgroundColor: token('color-surface-sunken') },
        ),
        rule({ focusVisible: true }, ring),
        native([rule({ part: { 'data-hidden': true } }, { display: 'none' })]),
      ]),
      on('heading-text', [native([rule({ part: { 'data-hidden': true } }, { display: 'none' })])]),
      on('periods', [
        rule({
          display: 'grid',
          gap: token('space-2xs'),
          inlineSize: product(own.calendarTrack, 7),
          maxInlineSize: '100%',
        }),
        rule({ coarsePointer: true }, { inlineSize: product(own.calendarReach, 7) }),
      ]),
      on('period-row', [
        rule({
          display: 'grid',
          gap: token('space-2xs'),
          gridTemplateColumns: 'repeat(3, 1fr)',
        }),
      ]),
      /* The web bars a month or a year with `aria-disabled`. */
      on({ part: 'period', selector: sel2 }, [
        web([rule({ backgroundColor: token('color-surface-sunken') })]),
      ]),
      /* A press steps past the hover, as a day's does. Not on the chosen one,
         whose solid fill it would wash out. */
      on(
        {
          part: 'period',
          selector: '[part~="period"]:active:not([aria-disabled], [part~="period-selected"])',
        },
        [web([rule({ backgroundColor: token('color-press') })])],
      ),
      /* The chosen month or year keeps the chosen day's fill under the pointer. */
      on({ part: 'period', selector: '[part~="period-selected"]:hover:not([aria-disabled])' }, [
        web([
          rule({ backgroundColor: hook.selectedBackgroundColor(token('color-primary-surface')) }),
        ]),
      ]),
      on('period', [
        rule({
          alignItems: 'center',
          blockSize: hook.periodSize(product(own.calendarRow, 1.5)),
          borderRadius: token('radii-sm'),
          cursor: 'pointer',
          display: 'inline-flex',
          fontSize: token('text-sm'),
          justifyContent: 'center',
          transition: ['background-color', token('duration-feedback'), token('easing-feedback')],
        }),
        rule(
          { also: { 'period-current': true } },
          {
            boxShadow: ['inset', 0, 0, 0, token('border-thin'), token('color-border')],
          },
        ),
        rule({ also: { 'period-selected': true } }, solid),
        rule(
          { also: { 'period-disabled': true }, formDisabled: false },
          {
            color: token('color-foreground-subtle'),
            ...spent,
          },
        ),
        rule({ focusVisible: true }, ring),
        native([
          rule(
            { active: true, also: { 'period-disabled': false, 'period-selected': false } },
            { backgroundColor: token('color-press') },
          ),
        ]),
        /* Read-only, the chosen month or year is a ring at the read-only edge,
           as the chosen day is. */
        native([rule({ also: { 'period-selected': true }, readonly: true }, readonlyMark)]),
      ]),
      /* **Read-only, the chosen day is a ring at the read-only edge**, as a
         read-only Slider's handle is: the fill drops to the ground and a ring
         of `color-border-readonly`, 3:1 on every ground, marks the day, in the
         foreground ink. A solid fill reads as a control waiting for a press,
         and a read-only calendar takes none. Decided by the owner on December
         9, 2026, for a chosen day, the ends of a range, a chosen month or
         year, and Time Picker's wheels. The ring replaces the halo around a
         single date. Written out, as the halo and the hover are, so it
         outranks them by coming after. */
      on(
        {
          part: 'period',
          selector:
            ':host([readonly]) [part~="cell"][aria-selected]:not([data-range-middle]) [part~="day"], :host([readonly]) [part~="period-selected"]',
        },
        [web([rule(readonlyMark)])],
      ),
      on('day', [native([rule({ also: { 'day-selected': true }, readonly: true }, readonlyMark)])]),
      /* A track gives way down to the day where the box is narrower than
         seven tracks. */
    ]
  },
)
