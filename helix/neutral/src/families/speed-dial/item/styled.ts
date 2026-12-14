import { oneOf } from '../../../render.js'
import { inherit, list, mix, token } from '../../../style.js'
import { styles } from '../../../table.js'
import item from './headless.js'

/**
 * A speed dial action's styled tier. Its
 * hooks are the dial's, `--speed-dial-*`.
 *
 * **The name and the mark share a line**, the name first, so the marks line
 * up on the end the trigger is on, which the dial hands down. **The mark is
 * round and raised**, a step below the trigger, and lifts under the pointer.
 * **The name sits on a chip** of the overlay surface, since a dial floats
 * over a page, with the shortcut after it in the muted step. One ring shows
 * for the keyboard, on the mark. A disabled action fades. **`tone="danger"`
 * marks an action that destroys something**, its mark and name in the danger
 * ink and its mark's fill under the pointer a tint of it.
 */
export default styles(
  item,
  {
    prefix: 'speed-dial',
    hooks: {
      itemBackgroundColor: token('color-surface-overlay'),
      itemColor: token('color-foreground'),
      itemDisabledOpacity: token('opacity-disabled'),
      itemHoverBackgroundColor: mix(token('color-foreground'), 6, token('color-surface-overlay')),
      itemShadow: token('shadow-raised'),
      itemSize: token('size-control-tight'),
      labelBackgroundColor: token('color-surface-overlay'),
      labelColor: token('color-foreground'),
      labelFontSize: token('text-sm'),
      shortcutColor: token('color-foreground-muted'),
    },
    own: { speedDialLabelOpacity: null, speedDialRow: null },
    props: { tone: oneOf(['danger']) },
    stylesheet: 'speed-dial/item/speed-dial-item.generated.css',
  },
  ({ hook, on, own, rule }) => {
    const fast = token('duration-fast')
    const surface = hook.labelBackgroundColor
    return [
      on('host', [rule({ display: 'block' })]),
      on('item', [
        rule({
          alignItems: 'center',
          background: 'none',
          border: 'none',
          color: inherit(),
          cursor: 'pointer',
          display: 'inline-flex',
          flexDirection: own.speedDialRow('row-reverse'),
          font: inherit(),
          gap: token('space-sm'),
          padding: token('space-none'),
          textDecoration: 'none',
        }),
        rule({ disabled: true }, { cursor: 'not-allowed', opacity: hook.itemDisabledOpacity }),
      ]),
      on('icon', [
        rule({
          /* The small icon, for a well 32 tall: the default 20 outweighed the label. */
          '--icon-size': token('size-icon-sm'),
          alignItems: 'center',
          aspectRatio: 1,
          backgroundColor: hook.itemBackgroundColor,
          /* **The edge a floating panel has**, as Menu's and Popover's: in dark the
             overlay rung on the page's sunken stage measured 1.055:1, and the shadow
             does not show on black, so an open dial's actions had no outline at all,
             measured by two scorers in round 16. */
          border: [token('border-floating'), 'solid', token('color-border-floating')],
          borderRadius: token('radii-full'),
          boxShadow: hook.itemShadow,
          boxSizing: 'border-box',
          color: hook.itemColor,
          display: 'inline-flex',
          inlineSize: hook.itemSize,
          justifyContent: 'center',
          pointerEvents: 'auto',
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['box-shadow', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        rule(
          { lacks: 'disabled', within: { item: { hover: true } } },
          {
            backgroundColor: hook.itemHoverBackgroundColor,
            boxShadow: token('shadow-lg'),
          },
        ),
      ]),
      on('icon', [
        rule({ tone: 'danger' }, { color: hook.itemColor(token('color-danger')) }),
        rule(
          { lacks: 'disabled', tone: 'danger', within: { item: { hover: true } } },
          {
            backgroundColor: hook.itemHoverBackgroundColor(
              mix(token('color-danger'), 12, token('color-surface-overlay')),
            ),
          },
        ),
      ]),
      /* One ring, and on the mark. */
      on('item', [rule({ focusVisible: true }, { outline: 'none' })]),
      on('icon', [
        rule(
          { within: { item: { focusVisible: true } } },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: token('size-focus-offset'),
          },
        ),
      ]),
      /* A chip, its own surface, the one the mark takes. */
      on('label', [
        rule({
          backgroundColor: surface,
          borderRadius: token('radii-sm'),
          boxShadow: token('shadow-sm'),
          color: hook.labelColor,
          fontFamily: token('font-sans'),
          fontSize: hook.labelFontSize,
          fontWeight: token('weight-medium'),
          opacity: own.speedDialLabelOpacity(1),
          padding: [token('space-2xs'), token('space-xs')],
          transition: ['opacity', fast, token('easing-standard')],
          whiteSpace: 'nowrap',
        }),
        rule(
          [{ within: { item: { hover: true } } }, { within: { item: { focusVisible: true } } }],
          { opacity: 1 },
        ),
        rule({ canHover: false }, { opacity: 1 }),
        rule({ tone: 'danger' }, { color: hook.labelColor(token('color-danger')) }),
      ]),
      on('shortcut', [
        rule({
          color: hook.shortcutColor,
          marginInlineStart: token('space-sm'),
        }),
        rule({ hidden: true }, { display: 'none' }),
      ]),
    ]
  },
)
