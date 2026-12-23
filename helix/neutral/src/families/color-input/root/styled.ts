import field from '../../../fragments/field.js'
import fieldFrame from '../../../fragments/field-frame.js'
import fieldStacked from '../../../fragments/field-stacked.js'
import floatingEntrance from '../../../fragments/floating-entrance.js'
import floatingMaterial from '../../../fragments/floating-material.js'
import floatingPanel from '../../../fragments/floating-panel.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  fn,
  list,
  measured,
  native,
  product,
  quotient,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import input from './headless.js'

/**
 * Color Input's styled tier.
 *
 * **The frame wraps the whole field**, so the trigger sits inside the same box
 * as the text and one ring surrounds the control. The trigger fills the
 * trailing end of the field with a swatch of the color, on a checkerboard so a
 * color with alpha looks transparent: a conic gradient tile on the web and a
 * dashed path on a phone.
 *
 * **The panel is the house floating surface**, its own width, and the picker
 * pads every row of it.
 */
export default styles(
  input,
  {
    prefix: 'color-input',
    hooks: {
      backgroundColor: token('color-well'),
      borderColor: token('color-border-floating'),
      borderWidth: token('border-floating'),
      panelSize: '264px',
      shadow: token('shadow-floating'),
      swatchRadius: token('radii-sm'),
      swatchSize: token('size-control'),
    },
    own: {
      colorInputTravel: null,
      floatingBorderColor: null,
      floatingBorderWidth: null,
      floatingShadow: null,
    },
    props: { material: oneOf(['clear', 'frosted', 'glass']) },
    stylesheet: 'color-input/root/color-input-root.generated.css',
  },
  ({ hook, include, on, own, rule }) => {
    const fast = token('duration-fast')
    const feedback = [token('duration-feedback'), token('easing-feedback')]
    const swatch = measured('color-input-swatch', 'transparent')
    const line = [token('border-thin'), 'solid', token('color-border')]
    return [
      include(field),
      include(fieldStacked),
      on('field', [
        rule({
          alignItems: 'center',
          backgroundColor: hook.backgroundColor,
          blockSize: token('size-control'),
          border: line,
          borderRadius: token('radii-sm'),
          display: 'flex',
          gap: token('space-2xs'),
          overflow: 'hidden',
          paddingInlineStart: token('space-field'),
          transition: list(['background-color', ...feedback], ['border-color', ...feedback]),
        }),
      ]),
      include(fieldFrame),
      on('field', [
        native([rule({ flexDirection: 'row' })]),
        rule(
          { invalid: true },
          { borderColor: token('color-danger'), outlineColor: token('color-danger') },
        ),
        /* Forced colors paint a danger edge the system color, so it thickens as well. */
        rule({ forcedColors: true, invalid: true }, { borderWidth: token('border-thick') }),
        rule({ readonly: true }, { backgroundColor: 'transparent' }),
        rule({ formDisabled: true }, { web: { cursor: 'not-allowed' } }),
        rule({ reducedMotion: true }, { transition: 'none' }),
        /* The swatch shape: the block of color is the whole control. */
        rule(
          { trigger: 'swatch' },
          {
            backgroundColor: 'transparent',
            border: 'none',
            inlineSize: web('max-content'),
            paddingInline: token('space-none'),
          },
        ),
        rule({ trigger: 'swatch', within: { host: ['focusWithin'] } }, { outline: 'none' }),
        native([rule({ trigger: 'swatch' }, { paddingInlineStart: token('space-none') })]),
      ]),
      /* The trigger fills the trailing end of the field, a square as tall as
         the control, and the color sits in it as a chip. */
      on('trigger', [
        rule({
          web: { all: 'unset', boxSizing: 'border-box', cursor: 'pointer' },
          position: 'relative',
          alignItems: 'center',
          alignSelf: 'stretch',
          display: 'flex',
          flex: 'none',
          inlineSize: token('size-control'),
          justifyContent: 'center',
        }),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: product(token('size-focus-offset'), '-1'),
          },
        ),
        web([rule({ formDisabled: true }, { cursor: 'not-allowed' })]),
        rule({ trigger: 'swatch' }, { blockSize: hook.swatchSize, inlineSize: hook.swatchSize }),
      ]),
      /* The press reaches `--helix-size-target`, in a transparent box, so nothing drawn
         moves. Where the control is already that size the box sits inside it. */
      on({ after: 'trigger' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      /* A chip at the region's icon size, edged and rounded on every side, as
         the mark a Select or a Date Input draws at its end. */
      on('preview', [
        rule({
          blockSize: token('size-icon'),
          border: line,
          borderRadius: token('radii-sm'),
          boxSizing: 'border-box',
          display: 'block',
          inlineSize: token('size-icon'),
        }),
        web([
          rule({
            backgroundImage: list(
              fn('linear-gradient', swatch, swatch),
              fn(
                'conic-gradient',
                [token('color-surface-sunken'), 0, '25%'],
                [token('color-surface'), 0, '50%'],
                [token('color-surface-sunken'), 0, '75%'],
                [token('color-surface'), 0],
              ),
            ),
            backgroundSize: list(['100%', '100%'], [token('space-xs'), token('space-xs')]),
          }),
        ]),
        native([rule({ overflow: 'hidden', position: 'relative' })]),
        rule(
          { trigger: 'swatch' },
          {
            blockSize: '100%',
            border: line,
            borderRadius: hook.swatchRadius,
            inlineSize: '100%',
          },
        ),
        /* With no color yet, an empty chip with a dashed edge in the mark ink,
           the place a color goes. The web's element marks it. */
        web([
          rule(
            { part: { 'data-empty': true } },
            {
              backgroundColor: 'transparent',
              backgroundImage: 'none',
              borderColor: token('color-foreground-subtle'),
              borderStyle: 'dashed',
            },
          ),
        ]),
      ]),
      on('preview-tile', [
        native([
          rule({
            backgroundColor: token('color-surface'),
            blockSize: product(token('space-sm'), 8),
            inlineSize: product(token('space-sm'), 128),
            insetBlockStart: 0,
            insetInlineStart: 0,
            position: 'absolute',
          }),
        ]),
      ]),
      on('preview-checker', [native([rule({ inset: 0, position: 'absolute' })])]),
      on('preview-squares', [
        native([
          rule({
            fill: 'none',
            stroke: token('color-surface-sunken'),
            strokeDasharray: '0.5 0.5',
            strokeWidth: 0.5,
          }),
        ]),
      ]),
      on('preview-fill', [
        native([rule({ backgroundColor: swatch, inset: 0, position: 'absolute' })]),
      ]),
      /* The floating panel and its entrance, handed the family's hooks. */
      include(floatingPanel),
      include(floatingMaterial),
      include(floatingEntrance),
      /* The panel, its own width, since a picker is not a longer text field. */
      on('surface', [
        rule({
          own: {
            floatingBorderColor: hook.borderColor,
            floatingBorderWidth: hook.borderWidth,
            floatingShadow: hook.shadow,
          },
          inlineSize: hook.panelSize,
          /* No taller than the room it opened into, scrolling inside it, as
             Date Input's panel and a Select's list are. */
          maxBlockSize: measured('floating-available-block-size', 'none'),
          overflowX: 'hidden',
          overflowY: 'auto',
          padding: token('space-none'),
          web: { position: 'absolute' },
        }),
      ]),
      /* A phone's panel travels a little out of the edge it opened against,
         once placed; the web's is the entrance fragment's. */
      on('surface', [
        native([
          rule({
            own: { colorInputTravel: product(token('space-2xs'), '-1') },
            opacity: 0,
            scale: 0.96,
            transform: fn('translateY', own.colorInputTravel),
            transition: list(
              ['opacity', fast, token('easing-standard')],
              ['scale', fast, token('easing-emphasized')],
              ['transform', fast, token('easing-emphasized')],
              ['display', fast, 'allow-discrete'],
              ['overlay', fast, 'allow-discrete'],
            ),
          }),
          rule({ placedTop: true }, { own: { colorInputTravel: token('space-2xs') } }),
          rule(
            { placedTop: true },
            { transformOrigin: [measured('floating-arrow-x', '50%'), '100%'] },
          ),
          rule(
            { placedBottom: true },
            { transformOrigin: [measured('floating-arrow-x', '50%'), 0] },
          ),
          rule({ part: { 'data-placed': true } }, { opacity: 1, scale: 1, transform: 'none' }),
          rule({ reducedMotion: true }, { scale: 1, transform: 'none', transition: 'none' }),
        ]),
      ]),
      /* Inset on every side, so the square's mark stands whole inside the panel. */
      on('picker', [
        rule({ display: 'block', padding: token('space-sm') }),
        /* A phone's drawn element takes its place from the box around it, its margins and no padding. */
        native([rule({ margin: token('space-sm'), padding: token('space-none') })]),
      ]),
      /* What a page puts above or below the picker takes the picker's inset. */
      on({ region: 'panel-header', slotted: '*' }, [
        rule({
          display: 'block',
          margin: [token('space-sm'), token('space-sm'), token('space-none')],
        }),
      ]),
      on({ region: 'panel-footer', slotted: '*' }, [
        rule({
          display: 'block',
          margin: [token('space-none'), token('space-sm'), token('space-sm')],
        }),
      ]),
      /* What sits at either end keeps its size, so the text gives way. */
      /* The color goes on the slot, where what is passed in inherits it: written on
         `::slotted`, it beat a slotted component's own `:host` color. */
      on({ region: ['start', 'end'] }, [rule({ color: token('color-foreground-muted') })]),
      on({ region: ['start', 'end'], slotted: '*' }, [rule({ flex: '0 0 auto' })]),
      on('host', [rule({ print: true }, { printColorAdjust: web('exact') })]),
    ]
  },
)
