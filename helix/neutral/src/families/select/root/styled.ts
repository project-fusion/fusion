import field from '../../../fragments/field.js'
import fieldStacked from '../../../fragments/field-stacked.js'
import floatingEntrance from '../../../fragments/floating-entrance.js'
import floatingMaterial from '../../../fragments/floating-material.js'
import floatingPanel from '../../../fragments/floating-panel.js'
import printExact from '../../../fragments/print-exact.js'
import selectGhost from '../../../fragments/select-ghost.js'
import visuallyHidden from '../../../fragments/visually-hidden.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  fn,
  list,
  measured,
  mix,
  native,
  product,
  quotient,
  safeArea,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Select's styled tier.
 *
 * **The trigger wears the frame an input wears**, since in a form it stands in a row
 * with them, and a control that looks like a button among fields reads as an action.
 * **`emphasis="ghost"` drops the fill and the edge**, takes the width of what is in
 * it, and comes down a step, for a select in a row of tools or of prose. Focus still
 * draws an edge there.
 *
 * **The panel is the floating panel and its entrance**, handed the family's hooks. It
 * is as wide as its content with the trigger's width as the floor, both capped by the
 * window, and never taller than the room measured under the trigger. Its rows are
 * square, since they run the full width of the panel, and the list inside brings no
 * frame of its own.
 *
 * **The value stays on one line**, so a long answer does not make the closed control
 * taller than the fields beside it. **The indicator flips** as the panel opens.
 */
export default styles(
  root,
  {
    prefix: 'select',
    hooks: {
      borderColor: null,
      borderWidth: null,
      fieldBorderColor: token('color-border'),
      shadow: null,
      surfaceMaxBlockSize: '14rem',
    },
    own: {
      floatingBorderColor: null,
      selectRing: null,
      floatingBorderWidth: null,
      floatingShadow: null,
    },
    props: { emphasis: oneOf(['ghost']), material: oneOf(['clear', 'frosted', 'glass']) },
    stylesheet: 'select/root/select-root.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule, variants }) => {
    const caret = {
      '--icon-size': token('size-icon-tight'),
      blockSize: token('size-icon-tight'),
      color: token('color-foreground-muted'),
      flex: '0 0 auto',
      inlineSize: token('size-icon-tight'),
    } as const
    const room = difference('100vw', product(token('space-xs'), 2))
    return [
      /* Before the rest, so a sheet below can still place its region. */
      on('live', [
        rule([visuallyHidden]),
        web([rule({ insetBlockStart: 0, insetInlineStart: 0 })]),
      ]),
      include(field),
      include(fieldStacked),
      include(floatingPanel),
      include(floatingMaterial),
      include(floatingEntrance),
      on('host', [
        rule({
          display: 'flex',
          flexDirection: 'column',
          gap: token('space-2xs'),
          /* A long answer gives way in a row: the value ends in an ellipsis.
             **Never under three control heights**, 120 at `md`: with no floor
             a Select in a `1fr` track beside a long Tag shrank to nothing, its
             label one letter to a line. A length and not `min(100%, …)`,
             which Chromium resolves against the track while sizing it, to
             nothing. */
          minInlineSize: product(token('size-control'), 3),
          position: web('relative'),
        }),
      ]),
      on('held', [native([rule({ display: 'none' })])]),
      on('trigger', [
        rule({
          all: web('unset'),
          position: web('relative'),
          alignItems: 'center',
          backgroundColor: token('color-well'),
          blockSize: token('size-control'),
          border: [token('border-thin'), 'solid', hook.fieldBorderColor],
          borderRadius: token('radii-sm'),
          boxSizing: 'border-box',
          color: token('color-foreground'),
          cursor: web('pointer'),
          display: 'flex',
          flexDirection: 'row',
          fontFamily: token('font-sans'),
          fontSize: fn('max', token('text-field-min'), token('text-field')),
          fontWeight: token('weight-medium'),
          gap: token('space-xs'),
          justifyContent: 'space-between',
          paddingInline: token('space-field'),
          transition: web(
            list(
              ['background-color', token('duration-feedback'), token('easing-feedback')],
              ['border-color', token('duration-feedback'), token('easing-feedback')],
            ),
          ),
        }),
      ]),
      /* Written out: `:host(:disabled)`, a fieldset's too, and never `[disabled]`,
         and not read-only, which offers nothing to press. */
      on(
        { part: 'trigger', selector: ':host(:not(:disabled, [readonly])) [part="trigger"]:hover' },
        [web([rule({ borderColor: token('color-border-hover') })])],
      ),
      on('trigger', [
        rule(
          { focusVisible: true },
          {
            borderColor: token('color-focus-ring'),
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: 0,
          },
        ),
      ]),
      on({ part: 'trigger', selector: ':host(:state(invalid)) [part="trigger"]' }, [
        web([rule({ borderColor: token('color-danger'), outlineColor: token('color-danger') })]),
      ]),
      on({ part: 'trigger', selector: ':host(:state(invalid)) [part="trigger"]:hover' }, [
        web([rule({ borderColor: token('color-danger'), outlineColor: token('color-danger') })]),
      ]),
      on({ part: 'trigger', selector: ':host(:state(invalid)) [part="trigger"]:focus-visible' }, [
        web([rule({ borderColor: token('color-danger'), outlineColor: token('color-danger') })]),
      ]),
      /* A list that could not load says so while the panel is shut. */
      on(
        {
          part: 'trigger',
          selector:
            ':host(:state(error)) [part="trigger"],\n:host(:state(error)) [part="trigger"]:hover,\n:host(:state(error)) [part="trigger"]:focus-visible',
        },
        [web([rule({ borderColor: token('color-danger'), outlineColor: token('color-danger') })])],
      ),
      on('trigger', [native([rule({ error: true }, { borderColor: token('color-danger') })])]),
      /* Read-only: flush with its ground, as a read-only field is, and the
         caret says the panel does not open. */
      on('trigger', [
        rule({ readonly: true }, { backgroundColor: 'transparent', cursor: web('default') }),
      ]),
      on('trigger', [native([rule({ invalid: true }, { borderColor: token('color-danger') })])]),
      /* **Drawn by its color rather than faded whole**, as every field is in
         `field-frame`: the value in `foreground-muted` on the hover wash, with
         no edge. */
      on({ part: 'trigger', selector: ':host(:disabled) [part="trigger"]' }, [
        web([
          rule({
            backgroundColor: token('color-hover'),
            borderColor: 'transparent',
            color: token('color-foreground-muted'),
            cursor: 'not-allowed',
          }),
        ]),
      ]),
      on('trigger', [
        native([
          rule(
            { formDisabled: true },
            {
              backgroundColor: token('color-hover'),
              borderColor: 'transparent',
              color: token('color-foreground-muted'),
            },
          ),
        ]),
      ]),
      on('host', [variants('emphasis', { ghost: { inlineSize: 'fit-content' } })]),
      on('trigger', [
        variants('emphasis', {
          ghost: {
            backgroundColor: 'transparent',
            blockSize: token('size-control-tight'),
            borderColor: 'transparent',
            justifyContent: 'start',
            paddingInline: token('space-2xs'),
          },
        }),
      ]),
      on(
        {
          part: 'trigger',
          selector: ':host([emphasis="ghost"]:not(:disabled, [readonly])) [part="trigger"]:hover',
        },
        [
          web([
            rule({
              backgroundColor: token('color-hover'),
              borderColor: 'transparent',
            }),
          ]),
        ],
      ),
      on(
        { part: 'trigger', selector: ':host([emphasis="ghost"]) [part="trigger"]:focus-visible' },
        [web([rule({ borderColor: token('color-focus-ring') })])],
      ),
      /* A value its page refuses, as `aria-invalid` says, rings in the danger color. */
      on(
        {
          part: 'trigger',
          selector: ':host([emphasis="ghost"][aria-invalid="true"]) [part="trigger"]:focus-visible',
        },
        [web([rule({ borderColor: token('color-danger'), outlineColor: token('color-danger') })])],
      ),
      on('value', [
        rule({
          flex: web(1),
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          /* Aligned to the page's start, whatever direction its letters take. */
          web: { textAlign: 'match-parent' },
        }),
        /* A phone's zero basis would leave no room in a ghost trigger as wide as its value. */
        native([rule({ flexGrow: 1, flexShrink: 1 })]),
        /* Nothing chosen yet, drawn as a field's `::placeholder` is, so "Choose" does
           not read as an answer. */
        rule(
          { part: { 'data-placeholder': true } },
          { color: token('color-foreground-muted'), fontWeight: token('weight-regular') },
        ),
      ]),
      on('surface', [
        rule({
          own: {
            floatingBorderColor: hook.borderColor(token('color-border-floating')),
            floatingBorderWidth: hook.borderWidth(token('border-floating')),
            floatingShadow: hook.shadow(token('shadow-floating')),
          },
          '--option-radius': token('radii-none'),
          inlineSize: web('max-content'),
          maxBlockSize: measured('floating-available-block-size', 'none'),
          maxInlineSize: web(room),
          minInlineSize: fn('min', measured('floating-anchor-inline-size', '100%'), room),
          paddingBlock: token('space-xs'),
          paddingInline: token('space-none'),
        }),
      ]),
      on('surface', [
        native([
          rule(
            { sheet: true },
            {
              borderEndEndRadius: token('radii-none'),
              borderEndStartRadius: token('radii-none'),
              paddingBlockEnd: sum(token('space-xs'), safeArea('bottom')),
            },
          ),
        ]),
      ]),
      on({ backdrop: 'surface' }, [
        native([rule({ sheet: true }, { backgroundColor: token('color-overlay') })]),
      ]),
      /* Flipped as the panel opens, as Accordion's chevron and Megamenu's
         caret are, over `normal` along `emphasized`, which crosses the flat
         middle of the flip in a few milliseconds. A down caret that turns
         and one that flips beside it read as two answers to one gesture. */
      on('indicator', [
        rule({
          transition: web(['scale', token('duration-normal'), token('easing-emphasized')]),
        }),
        native([rule({ scale: '1 1' })]),
        rule({ open: true }, { scale: '1 -1' }),
      ]),
      on({ region: 'indicator', slotted: '*' }, [
        rule({
          transition: web(['scale', token('duration-normal'), token('easing-emphasized')]),
        }),
        rule({ open: true }, { scale: '1 -1' }),
      ]),
      on('indicator', [rule({ readonly: true }, { opacity: token('opacity-disabled') })]),
      on({ region: 'indicator', slotted: '*' }, [
        rule({ readonly: true }, { opacity: token('opacity-disabled') }),
      ]),
      on('listbox-items', [
        rule({
          backgroundColor: 'transparent',
          border: 'none',
          borderRadius: token('radii-none'),
          maxBlockSize: hook.surfaceMaxBlockSize,
          padding: token('space-none'),
        }),
      ]),
      on({ part: 'listbox-items', selector: '[part="listbox"]::part(items):focus-visible' }, [
        web([rule({ outline: 'none' })]),
      ]),
      /* A caret of the page's own takes the same size and ink, so swapping it
         changes the glyph and nothing else. */
      on('indicator', [rule(caret)]),
      on({ region: 'indicator', slotted: '*' }, [rule(caret)]),
      /* Loading, and the closed control says so: the caret turns into the ring
         every spinner here draws, slowed rather than stopped under reduced
         motion. */
      on('indicator', [
        web([
          rule(
            { loading: true },
            {
              own: { selectRing: fn('round', product(token('size-icon-tight'), 0.75), '2px') },
              animation: ['helix-select-turn', token('duration-turn'), 'linear', 'infinite'],
              blockSize: own.selectRing,
              border: [token('border-thick'), 'solid', mix('currentColor', 30, 'transparent')],
              borderBlockStartColor: 'currentColor',
              borderRadius: token('radii-full'),
              boxSizing: 'border-box',
              fill: 'transparent',
              inlineSize: own.selectRing,
              margin: quotient(difference(token('size-icon-tight'), own.selectRing), 2),
            },
          ),
          rule(
            { loading: true, reducedMotion: true },
            { animationDuration: token('duration-crawl') },
          ),
        ]),
      ]),
      keyframes('helix-select-turn', { to: { rotate: '1turn' } }),
      /* A glyph at either end at the tight step every field glyph takes, in
         the muted ink. */
      on({ region: ['start', 'end'], slotted: '*' }, [
        rule({
          '--icon-size': token('size-icon-tight'),
          color: token('color-foreground-muted'),
          flex: '0 0 auto',
        }),
      ]),
      on('trigger', [
        rule(
          { active: true, formDisabled: false, readonly: false },
          { backgroundColor: token('color-press') },
        ),
      ]),
      /* The press reaches `--helix-size-target`, in a transparent box, so nothing
         drawn moves. Where the control is already that size the box sits inside it. */
      on({ after: 'trigger' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      include(printExact),
      include(selectGhost),
    ]
  },
)
