import { token } from '../style.js'
import { fragment } from '../table.js'
import visuallyHidden from './visually-hidden.js'

/**
 * The label, hint, and feedback every field draws, styled once: what the shared
 * field sheet holds, for a family whose table writes its stylesheet. A family takes it in with `include(field)`, and
 * with `field-inline` or `field-stacked` for where its label sits.
 *
 * **Every placeholder is left to the field that has one.** `::placeholder`
 * matches nothing in a checkbox, a radio, a switch, or a group of them, and a
 * text field writes its own rule.
 */
export default fragment(
  'field',
  {
    parts: ['label', 'hint', 'feedback'],
    own: { fieldDisabledOpacity: null, fieldHintColor: null },
  },
  ({ on, own, rule }) => [
    on('label', [
      rule({
        color: token('color-foreground'),
        fontFamily: token('font-sans'),
        fontWeight: token('weight-medium'),
        /* The leading is `field-stacked`'s or `field-inline`'s, the one each
           family takes beside this. */
        /* A long unbroken word breaks inside the column it was given. */
        overflowWrap: 'anywhere',
      }),
      /* Named but not shown, which is what an `aria-label` on the host becomes. */
      rule({ part: { 'data-hidden': true } }, [visuallyHidden]),
    ]),
    /* The mark is drawn and not named: a screen reader says "required" from
     the control's own state. The empty alternative names it nothing where a
     browser can say so. */
    on({ after: 'label' }, [
      rule(
        { has: 'required' },
        { color: token('color-danger'), content: '"*"', marginInlineStart: token('space-2xs') },
      ),
      rule(
        { has: 'required', platform: 'web', supports: '(content: "*" / "")' },
        { content: '"*" / ""' },
      ),
    ]),
    /* The space above is the one margin here that is not zero. */
    on(
      ['hint', 'feedback'],
      [
        rule({
          fontFamily: token('font-sans'),
          fontSize: token('text-xs'),
          lineHeight: token('leading-normal'),
          margin: token('space-none'),
          marginBlockStart: token('space-2xs'),
          /* A path or an address in a hint breaks inside the field's own width. */
          web: { overflowWrap: 'anywhere' },
        }),
      ],
    ),
    /* A family that fades its whole host sets this while disabled, so the hint
       stays readable through the fade. */
    on('hint', [rule({ color: own.fieldHintColor(token('color-foreground-muted')) })]),
    /* Instead of the hint, never beside it, a step heavier. */
    on('feedback', [rule({ color: token('color-danger'), fontWeight: token('weight-medium') })]),
    /* A family that fades its whole host sets the first to 1, so a label fades
       once, and the second to the page's ink, as the hint above says. */
    on('host', [
      rule({
        own: {
          fieldDisabledOpacity: token('opacity-disabled'),
          fieldHintColor: token('color-foreground-muted'),
        },
      }),
    ]),
    /* The label and never the hint, which often says why the field is disabled. */
    on('label', [
      rule({ disabled: true }, { opacity: own.fieldDisabledOpacity(token('opacity-disabled')) }),
    ]),
  ],
)
