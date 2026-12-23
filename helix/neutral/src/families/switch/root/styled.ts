import field from '../../../fragments/field.js'
import fieldInline from '../../../fragments/field-inline.js'
import printExact from '../../../fragments/print-exact.js'
import {
  difference,
  first,
  fn,
  inherited,
  list,
  native,
  product,
  quotient,
  scheme,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Switch's styled tier.
 *
 * **The width follows the height**, so `--switch-block-size` widens the
 * switch too and keeps its proportion, and the density steps carry the ratio
 * without three widths written down.
 *
 * **The thumb travels**, and the fill says the switch is on: a switch has no
 * mark, so the fill is the whole difference between the two states. The fill
 * is `primary-surface`, the ground the thumb's `foreground-on-primary` ink is
 * solved against.
 *
 * **The input is the track on the web**: stretched over it, invisible, and
 * still what takes the press and the focus. A phone presses the row, and the
 * focus ring goes on the track either way.
 */
export default styles(
  root,
  {
    prefix: 'switch',
    hooks: ({ own }) => ({
      blockSize: token('size-switch'),
      iconColor: null,
      inlineSize: product(own.switchHeight, 1.75),
      onColor: token('color-primary-surface'),
      thumbColor: null,
    }),
    own: {
      fieldControlBlockSize: null,
      fieldControlInlineSize: null,
      fieldDisabledOpacity: null,
      fieldHintColor: null,
      switchHeight: null,
      switchInset: null,
      switchWidth: null,
    },
    stylesheet: 'switch/root/switch-root.generated.css',
  },
  ({ hook, include, on, own, rule }) => {
    const words = product(token('text-control'), token('leading-normal'))
    const spare = difference(token('size-target'), fn('max', own.switchHeight, words))
    /* A touch row's padding: what the target leaves over the taller of the
       control and the first line, half above and half below. */
    const touchRow = fn('max', '0px', quotient(spare, 2))
    return [
      include(field),
      include(fieldInline),
      /* The gap around the thumb, named once because three things derive from
       it: the thumb's size, where it rests, and how far it travels. */
      on('host', [
        rule({
          own: {
            switchHeight: hook.blockSize,
            switchWidth: hook.inlineSize,
            switchInset: quotient(token('space-2xs'), 2),
            /* What `field-inline` indents the hint by, so it starts under the
             words, declared beside the size it derives from. */
            fieldControlInlineSize: own.switchWidth,
            /* And how tall the mark is, which the row grows past on a touch screen. */
            fieldControlBlockSize: own.switchHeight,
          },
        }),
        rule({ display: 'inline-flex', flexDirection: 'column', gap: token('space-2xs') }),
        rule(
          { formDisabled: true },
          {
            opacity: token('opacity-disabled'),
            own: { fieldDisabledOpacity: 1, fieldHintColor: token('color-foreground') },
          },
        ),
      ]),
      on('field', [
        rule({
          web: { cursor: 'pointer' },
          display: 'inline-flex',
          gap: token('space-xs'),
          position: 'relative',
        }),
        /* The track stays beside the first line of a label that wraps, as a
         Checkbox's box does. */
        web([rule({ alignItems: 'start' })]),
        native([rule({ alignItems: 'center' })]),
        /* Rows sit against each other, so a box reaching past a row would take the
         press from the row beside it. On a touch screen the row itself reaches
         the target. */
        /* **The row grows evenly above and below the control**, not under it.
         The control keeps to the first line of a label that wraps, so a floor
         alone put all the growth beneath it, less the taller of the control
         and that line: a Switch in a form sat 0 from the row's top and 20
         from its bottom, measured in round 16. */
        rule(
          { coarsePointer: true },
          {
            boxSizing: 'border-box',
            minBlockSize: token('size-target'),
            paddingBlock: touchRow,
          },
        ),
        /* `:disabled` matches a disabled fieldset around the switch as well. */
        web([
          rule({ formDisabled: true }, { cursor: 'not-allowed' }),
          rule({ readonly: true }, { cursor: 'default' }),
        ]),
      ]),
      /* The groove. One cell, so the input lies over the whole of it. */
      on('track', [
        rule({
          backgroundColor: token('color-surface-sunken'),
          blockSize: own.switchHeight,
          /* The edge in the mark ink, as a Checkbox's: an off Switch is a white thumb
           on a near-white groove, and it is still a control you can press. */
          border: [token('border-thin'), 'solid', token('color-foreground-subtle')],
          borderRadius: token('radii-full'),
          display: 'grid',
          flex: '0 0 auto',
          inlineSize: own.switchWidth,
          position: 'relative',
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['border-color', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        rule(
          { checked: true },
          {
            backgroundColor: hook.onColor,
            borderColor: hook.onColor,
          },
        ),
        rule(
          { holds: { control: 'focusVisible' } },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: token('size-focus-offset'),
          },
        ),
        /* The edge firms up under the pointer, as a Checkbox's and a Radio's do. */
        rule(
          { formDisabled: false, readonly: false, within: { field: { hover: true } } },
          { borderColor: token('color-foreground') },
        ),
        /* Read-only: the track drops its fill, on and off, and keeps an edge at
         3:1, as a read-only field keeps its edge. Before the invalid rule,
         whose red edge still wins. */
        rule(
          { readonly: true },
          { backgroundColor: 'transparent', borderColor: token('color-border-readonly') },
        ),
        rule({ invalid: true }, { borderColor: token('color-danger') }),
        /* A press firms the edge and washes an off groove. */
        rule(
          { formDisabled: false, readonly: false, within: { field: { active: true } } },
          { backgroundColor: token('color-press') },
        ),
        /* On, the press takes the fill's own step, as a solid Button does. The wash above
         replaced the fill: the thumb fell from 17.76:1 to 1.45:1 under the press. */
        rule(
          {
            checked: true,
            formDisabled: false,
            readonly: false,
            within: { field: { active: true } },
          },
          { backgroundColor: inherited('switch-on-color', token('color-primary-surface-active')) },
        ),
        /* A checked track is a fill, which forced colors paint Canvas. */
        rule(
          { checked: true, forcedColors: true },
          { backgroundColor: 'Highlight', borderColor: 'Highlight', forcedColorAdjust: 'none' },
        ),
      ]),
      /* A hairline, which is symmetric where a shadow is not. Over the groove,
       which is `overlay`: lighter than the groove in light, a step up in
       dark. The inset is less the border, since an absolute box is placed
       against its containing block's padding box. */
      on('thumb', [
        rule({
          alignItems: 'center',
          color: hook.iconColor(
            scheme(token('color-foreground-muted'), token('color-surface-sunken')),
          ),
          display: 'flex',
          justifyContent: 'center',
          /* In dark, a light thumb instead. There `overlay` is a single step above
           `sunken`, and an off switch read as an empty groove. A mid-light ink is
           what the platforms' own switches show in dark, and the icon inside it
           turns to the groove's color so it still reads. */
          backgroundColor: hook.thumbColor(
            scheme(token('color-surface-overlay'), token('color-foreground-muted')),
          ),
          blockSize: difference(own.switchHeight, product(own.switchInset, 2)),
          border: [token('border-thin'), 'solid', token('color-border')],
          borderRadius: token('radii-full'),
          inlineSize: difference(own.switchHeight, product(own.switchInset, 2)),
          insetBlockStart: '50%',
          insetInlineStart: difference(own.switchInset, token('border-thin')),
          pointerEvents: 'none',
          position: 'absolute',
          translate: '0 -50%',
          /* The thumb's fill, edge and icon change over the travel, so it
           arrives in its new colors. */
          transition: list(
            ['translate', token('duration-fast'), token('easing-emphasized')],
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['border-color', token('duration-feedback'), token('easing-feedback')],
            ['color', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        /* No hairline once it is on: the thumb on the fill is distinct already. */
        rule(
          { checked: true },
          {
            borderColor: 'transparent',
            color: first(hook.iconColor, hook.onColor),
          },
        ),
        /* On the fill, so it takes the ink meant to sit on it. The travel is the
         track less the thumb and the gap at both ends. */
        rule(
          { checked: true },
          {
            backgroundColor: hook.thumbColor(token('color-foreground-on-primary')),
            translate: [difference(own.switchWidth, own.switchHeight), '-50%'],
          },
        ),
        /* `translate` is physical, so on a right-to-left page the thumb travels the
         other way. Measured October 31, 2026: 16 pixels outside its track. */
        rule(
          { checked: true, dir: 'rtl' },
          { translate: [difference(own.switchHeight, own.switchWidth), '-50%'] },
        ),
        /* A thumb off in light is white on a near-white groove, so it takes the mark
         ink at its edge: thumb against track was 1.12:1. */
        rule({ checked: false }, { borderColor: token('color-foreground-subtle') }),
        /* Read-only and on, the thumb takes the fill's color itself, since the
         fill under it is gone. */
        rule(
          { checked: true, readonly: true },
          {
            backgroundColor: hook.onColor,
            color: hook.iconColor(token('color-foreground-on-primary')),
          },
        ),
        rule(
          { checked: true, forcedColors: true },
          { backgroundColor: 'HighlightText', forcedColorAdjust: 'none' },
        ),
      ]),
      /* An icon takes most of the thumb, and the thumb's own color. */
      on({ region: ['on', 'off'], slotted: '*' }, [
        rule({
          '--icon-size': product(difference(own.switchHeight, product(own.switchInset, 2)), 0.7),
        }),
      ]),
      /* The input is the track on the web: stretched over it, invisible, and
       still what takes the press and the focus. */
      on('control', [
        rule({
          web: { appearance: 'none', cursor: 'inherit', gridArea: '1 / 1' },
          blockSize: '100%',
          inlineSize: '100%',
          margin: token('space-none'),
          opacity: 0,
        }),
      ]),
      /* Nothing in it, so no box and no gap beside it. */
      on('label', [
        /* The label's first line centered on the track, which is taller than a line. */
        web([
          rule({
            paddingBlockStart: fn('max', '0px', quotient(difference(own.switchHeight, '1lh'), 2)),
          }),
        ]),
        rule({ part: { 'data-empty': true } }, { display: 'none' }),
        /* The web's element marks the region as a slot fills, which a phone reads
         from what it draws. */
        native([rule({ filled: { default: false }, label: false }, { display: 'none' })]),
      ]),
      /* A switch carries no mark, so the fill must print. */
      include(printExact),
    ]
  },
)
