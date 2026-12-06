import field from '../../../fragments/field.js'
import fieldFrame from '../../../fragments/field-frame.js'
import fieldGhost from '../../../fragments/field-ghost.js'
import fieldStacked from '../../../fragments/field-stacked.js'
import printExact from '../../../fragments/print-exact.js'
import { oneOf } from '../../../render.js'
import { difference, fn, list, mix, product, quotient, sum, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import numberInput from './headless.js'

/**
 * Number Input's styled tier.
 *
 * **The frame is a text field's**, `field-frame`'s stack, hover edge, focus
 * ring, and wrong state, so a number lines up with an Input beside it in a
 * form. What is here is the box, and a button at each end inside it, so the
 * whole control reads as one field.
 *
 * **The number is centered in tabular figures**, since its digits change
 * under a held stepper and proportional ones would shift as it counts.
 *
 * **Each stepper is square at the field's height**, ruled off from the
 * number, and dimmed at the end of the range so the field keeps its width.
 */
export default styles(
  numberInput,
  {
    prefix: 'number-input',
    hooks: {
      backgroundColor: token('color-well'),
      borderColor: token('color-border'),
      ghostAlign: null,
      ghostUnderline: null,
      /* A step under a field's inset: the value only keeps off the rules. */
      paddingInline: token('space-2xs'),
      radius: token('radii-sm'),
      size: token('size-control'),
      stepperBackgroundColor: 'transparent',
      stepperBackgroundColorHover: token('color-surface'),
      stepperBorderColor: token('color-border'),
      stepperColor: token('color-foreground-muted'),
      stepperColorHover: token('color-foreground'),
      /* The step every field's indicator takes. */
      stepperIconSize: token('size-icon-tight'),
      /* Less the rule it draws, so the mark centers on a whole pixel. */
      stepperSize: difference(token('size-control'), token('border-thin')),
    },
    own: { fieldGhostAlign: null, fieldGhostDots: null },
    props: { emphasis: oneOf(['ghost']) },
    stylesheet: 'number-input/root/number-input-root.generated.css',
  },
  ({ hook, include, on, rule }) => [
    include(field),
    include(fieldStacked),
    on('field', [
      rule({
        alignItems: 'center',
        backgroundColor: hook.backgroundColor,
        blockSize: hook.size,
        border: [token('border-thin'), 'solid', hook.borderColor],
        borderRadius: hook.radius,
        boxSizing: 'border-box',
        display: 'flex',
        /* Nothing clips here, so a stepper's press box reaches the target:
           the steppers round their own outer corners. */
        transition: ['border-color', token('duration-feedback'), token('easing-feedback')],
      }),
    ]),
    include(fieldFrame),
    include(fieldGhost),
    /* The dots under a `ghost` value at rest, in the color this family's hook
       gives, which a touch screen draws in the subtle foreground while the hook
       is unset, there being no hover there to say a field can be changed. The
       value lines up as the hook for its alignment says. */
    on('host', [
      web([
        rule({
          own: {
            fieldGhostAlign: hook.ghostAlign('start'),
            fieldGhostDots: hook.ghostUnderline('transparent'),
          },
        }),
        rule(
          { coarsePointer: true },
          {
            own: {
              fieldGhostDots: hook.ghostUnderline(
                mix(token('color-foreground-subtle'), 60, 'transparent'),
              ),
            },
          },
        ),
      ]),
    ]),
    on('field', [
      /* Wrong, and the frame says so: its edge, and its ring while focused. */
      rule(
        { invalid: true },
        { borderColor: token('color-danger'), outlineColor: token('color-danger') },
      ),
      /* A danger edge is painted the system color, so a wrong field thickens its edge. */
      rule({ forcedColors: true, invalid: true }, { borderWidth: token('border-thick') }),
      rule(
        { formDisabled: true },
        { web: { cursor: 'not-allowed' }, opacity: token('opacity-disabled') },
      ),
      /* Read-only is flush with its ground: no recess, the ground showing through. */
      rule({ readonly: true }, { backgroundColor: 'transparent' }),
    ]),
    on('control', [
      rule({
        fontVariantNumeric: 'tabular-nums',
        paddingInline: hook.paddingInline,
        textAlign: 'center',
      }),
      /* A unit stands beside its number. */
      rule({ hasEnd: true, hasStart: false }, { textAlign: 'end' }),
      rule({ hasEnd: false, hasStart: true }, { textAlign: 'start' }),
    ]),
    /* A unit or an icon at either end: quieter than the number, and never shrinking. */
    /* The color goes on the slot, where what is passed in inherits it: written on
       `::slotted`, it beat a slotted component's own `:host` color. */
    on({ region: ['start', 'end'] }, [rule({ color: token('color-foreground-muted') })]),
    on({ region: ['start', 'end'], slotted: '*' }, [rule({ flex: '0 0 auto' })]),
    on({ region: 'start', slotted: '*' }, [rule({ paddingInlineStart: token('space-xs') })]),
    on({ region: 'end', slotted: '*' }, [rule({ paddingInlineEnd: token('space-xs') })]),
    /* Square, at the field's own height, each ruled off from the number. */
    on(
      ['decrement', 'increment'],
      [
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          alignItems: 'center',
          alignSelf: 'stretch',
          backgroundColor: hook.stepperBackgroundColor,
          position: 'relative',
          boxSizing: 'border-box',
          color: hook.stepperColor,
          display: 'flex',
          flex: 'none',
          inlineSize: hook.stepperSize,
          justifyContent: 'center',
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['color', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        /* Narrower in a narrow field, to three tenths of it on a whole pixel
           and no less than its mark and 4 either side. */
        web([
          rule({
            maxInlineSize: fn(
              'max',
              sum(hook.stepperIconSize, product(token('space-2xs'), 2)),
              fn('round', '30%', '1px'),
            ),
          }),
        ]),
      ],
    ),
    /* The field's corner, less its edge, on the corners the field has. */
    on('decrement', [
      rule({
        borderInlineEnd: [token('border-thin'), 'solid', hook.stepperBorderColor],
        borderEndStartRadius: difference(hook.radius, token('border-thin')),
        borderStartStartRadius: difference(hook.radius, token('border-thin')),
      }),
    ]),
    on('increment', [
      rule({
        borderInlineStart: [token('border-thin'), 'solid', hook.stepperBorderColor],
        borderEndEndRadius: difference(hook.radius, token('border-thin')),
        borderStartEndRadius: difference(hook.radius, token('border-thin')),
      }),
    ]),
    on(
      ['decrement', 'increment'],
      [
        rule(
          { disabled: false, hover: true },
          { backgroundColor: hook.stepperBackgroundColorHover, color: hook.stepperColorHover },
        ),
        /* Spent at an end, and dimmed, so the field keeps its width. A field that
           is disabled has faded already, so a stepper does not fade again. */
        rule(
          { disabled: true, formDisabled: false },
          { web: { cursor: 'default' }, opacity: token('opacity-disabled') },
        ),
      ],
    ),
    /* The icons, drawn or passed in, at one size. */
    on(
      ['decrement-mark', 'increment-mark'],
      [rule({ blockSize: hook.stepperIconSize, inlineSize: hook.stepperIconSize })],
    ),
    on({ region: ['decrement-icon', 'increment-icon'], slotted: '*' }, [
      rule({ blockSize: hook.stepperIconSize, inlineSize: hook.stepperIconSize }),
    ]),
    /* The press reaches `--helix-size-target`, in a transparent box, so nothing
       drawn moves. Where the control is already that size the box sits inside it. */
    on({ after: 'increment' }, [
      web([
        rule({
          content: '""',
          inset: quotient(difference(token('size-target'), '100%'), '-2'),
          position: 'absolute',
        }),
      ]),
    ]),
    on({ after: 'decrement' }, [
      web([
        rule({
          content: '""',
          inset: quotient(difference(token('size-target'), '100%'), '-2'),
          position: 'absolute',
        }),
      ]),
    ]),
    /* The label is the surface a reader drags under `scrub`, and says so with the cursor. */
    on('label', [
      web([
        rule({ scrub: true }, { cursor: 'ew-resize', touchAction: 'none', userSelect: 'none' }),
        rule({ formDisabled: true, scrub: true }, { cursor: 'default' }),
        rule({ readonly: true, scrub: true }, { cursor: 'default' }),
      ]),
    ]),
    /* A control prints the value it holds. */
    include(printExact),
    /* The steppers stay out of an inline field. The arrow keys step it, as
       they do a spreadsheet's number, and two buttons in a line of text are
       most of it. */
    on(
      {
        part: 'decrement',
        selector:
          ':host([emphasis="ghost"]) [part="decrement"], :host([emphasis="ghost"]) [part="increment"]',
      },
      [web([rule({ display: 'none' })])],
    ),
  ],
)
