import { fn, token, web } from '../style.js'
import { fragment } from '../table.js'

const ring = [token('size-focus-ring'), 'solid', token('color-focus-ring')] as const

/**
 * The frame a text field wears, styled once: what the shared
 * field frame sheet holds, for a family whose table writes its stylesheet. Taken in with `field` and `field-stacked`,
 * before the family's own rules, which draw the frame's box.
 *
 * - **The host is a column**, so the label, the field, and the line under it
 *   stack with no margins. Flex, because a grid's one auto column is floored
 *   at the width of the `<input>` inside it.
 * - **The ring goes on the frame**, in the edge's own color and with no
 *   offset, so a focused field reads as one thicker edge. It is drawn while
 *   focus is anywhere inside the element, after the hover edge, so a focused
 *   field under the pointer keeps its ring.
 * - **A wrong field says so on the frame**, its edge and its ring, in a rule
 *   the family writes after taking this in, since a fragment declares no
 *   states. Under forced colors the family thickens the edge as well, since a
 *   danger edge is painted the system color.
 * - **A read-only field is flush with its ground**, `transparent`, in a rule a
 *   family with `readonly` writes, since a fragment cannot read a prop every
 *   family that takes it may not have.
 * - **The control is stripped**, so the caret, the selection, and a phone's
 *   keyboard stay the platform's. The value is `text-field`, a step over the
 *   label at every density, at least `--helix-text-field-min`, the size below
 *   which iOS Safari zooms into a focused field.
 * - **A placeholder is regular**, where the value is medium, in the muted ink.
 * - **A disabled field is drawn by its color rather than faded whole.** Each
 *   family faded its frame to `opacity-disabled`, which took the value down
 *   with the well under it. The value takes `foreground-muted` on the hover
 *   wash, the pair the muted ink is solved against, and the edge goes, so the
 *   field reads as out of reach with its words still readable. A ghost field
 *   keeps no fill, by the family's own rule.
 */
export default fragment('field-frame', { parts: ['field', 'control'] }, ({ on, rule }) => [
  on('host', [rule({ display: 'flex', flexDirection: 'column', gap: token('space-2xs') })]),
  /* **The text cursor across the whole frame, not only over the words** (the
     owner, December 14, 2026). A press on the frame's padding already focuses
     the control inside, since `delegatesFocus` sends it there, but the pointer
     showed an arrow over that padding and said the opposite. A family whose
     frame is a button, as Select's and File Input's are, sets its own pointer
     after taking this in. */
  on('field', [
    web([rule({ cursor: 'text' }), rule({ formDisabled: true }, { cursor: 'not-allowed' })]),
  ]),
  on('field', [
    rule({ formDisabled: false, hover: true }, { borderColor: token('color-border-hover') }),
    rule(
      { within: { host: ['focusWithin'] } },
      { borderColor: token('color-focus-ring'), outline: ring, outlineOffset: 0 },
    ),
    rule(
      { formDisabled: true },
      {
        backgroundColor: token('color-hover'),
        borderColor: 'transparent',
        color: token('color-foreground-muted'),
      },
    ),
  ]),
  on('control', [
    /* **A value longer than the field ends in an ellipsis** while the field is
       at rest. A long address was cut at the field's edge mid-letter, with
       nothing to say more of it was there (December 11, 2026). Focused, the
       browser scrolls the value instead, as it always has. */
    rule({
      web: { all: 'unset', textOverflow: 'ellipsis' },
      boxSizing: 'border-box',
      color: token('color-foreground'),
      flex: '1 1 auto',
      fontFamily: token('font-sans'),
      fontSize: fn('max', token('text-field-min'), token('text-field')),
      fontWeight: token('weight-medium'),
      minInlineSize: 0,
    }),
    /* The control states its own ink above, and WebKit paints a disabled
       input's text in its own fill color unless told otherwise. */
    rule(
      { formDisabled: true },
      {
        web: { WebkitTextFillColor: 'currentColor' },
        color: token('color-foreground-muted'),
      },
    ),
  ]),
  on({ placeholder: 'control' }, [
    rule({ color: token('color-foreground-muted'), fontWeight: token('weight-regular') }),
  ]),
])
