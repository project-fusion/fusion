import { fn, product, token, web } from '../style.js'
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
export default fragment(
  'field-frame',
  { own: { fieldGap: null }, parts: ['field', 'control'] },
  ({ on, own, rule }) => [
    on('host', [rule({ display: 'flex', flexDirection: 'column', gap: token('space-2xs') })]),
    /* The gap inside the frame. Written out at no more than an element's
       weight, so a family with another gap says it on the host. */
    on({ part: 'host', selector: ':host(:where(*))' }, [
      web([rule({ own: { fieldGap: token('space-2xs') } })]),
    ]),
    /* **The text cursor across the whole frame, not only over the words** (the
     owner, December 14, 2026). A press on the frame's padding already focuses
     the control inside, since `delegatesFocus` sends it there, but the pointer
     showed an arrow over that padding and said the opposite. A family whose
     frame is a button, as Select's and File Input's are, sets its own pointer
     after taking this in. */
    on('field', [
      web([rule({ cursor: 'text' }), rule({ formDisabled: true }, { cursor: 'not-allowed' })]),
    ]),
    /* A field that is read and not edited does not answer the pointer. Written
       out, since not every family's table reads `readonly`. */
    on(
      {
        part: 'field',
        selector: ':host(:where(:not(:disabled, [readonly]))) [part="field"]:where(:hover)',
      },
      [web([rule({ borderColor: token('color-border-hover') })])],
    ),
    /* An icon passed in at either end, a step under the words. */
    on({ part: 'field', selector: '::slotted([slot="start"]), ::slotted([slot="end"])' }, [
      web([rule({ '--icon-size': token('size-icon-tight') })]),
    ]),
    on('field', [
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
        web: { all: 'unset', inlineSize: '100%', textOverflow: 'ellipsis' },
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
    /* **A field takes no width from its words.** An input's own width is that of
     twenty characters, so a field in a narrow column pushed the column wider.
     The words are held to no width of their own, and an empty box after them
     asks for the same twenty characters, and gives them up first. Written out:
     a file's name is the field's content, so a file input keeps its width. */
    on({ part: 'control', selector: '[part="control"]:not([type="file"])' }, [
      web([
        rule({ contain: 'inline-size', containIntrinsicInlineSize: fn('round', '12.57em', '1px') }),
      ]),
    ]),
    on(
      {
        part: 'control',
        selector: '[part="field"] > [part="control"]:not([type="file"])',
      },
      [web([rule({ containIntrinsicInlineSize: '0px' })])],
    ),
    on(
      {
        part: 'field',
        selector: '[part="field"]:has(> [part="control"]:not([type="file"]))::after',
      },
      [
        web([
          rule({
            content: '""',
            display: 'grid',
            flex: '0 1000000 auto',
            fontSize: fn('max', token('text-field-min'), token('text-field')),
            gridTemplateColumns: fn('minmax', 0, fn('round', '12.57em', '1px')),
            marginInlineStart: product(own.fieldGap(token('space-2xs')), '-1'),
          }),
        ]),
      ],
    ),
    on({ placeholder: 'control' }, [
      rule({ color: token('color-foreground-muted'), fontWeight: token('weight-regular') }),
    ]),
  ],
)
