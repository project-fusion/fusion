import printEconomy from '../../../fragments/print-economy.js'
import { fn, product, quotient, token } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Empty's styled tier.
 *
 * **Centered with space around it.** An empty view is the only thing on
 * screen, and pressed against the top edge it looks broken.
 *
 * **Each region styles what is passed into it**: the icon's size and color,
 * the heading's type, and the message's color and measure. The message's
 * color and size are on the region, which the words inherit, and its margin
 * and measure on each element passed in.
 */
export default styles(
  root,
  {
    prefix: 'empty',
    hooks: {
      actionMinInlineSize: '8rem',
      actionsGap: token('space-sm'),
      gap: token('space-sm'),
      headingColor: token('color-foreground'),
      headingSize: token('text-lg'),
      iconColor: token('color-foreground-subtle'),
      /* A third over the `lg` step, so the icon moves with density: at the step
         itself it stood under the heading as a detail. 32 is the picture the
         heading names. */
      iconSize: fn('round', quotient(product(token('size-icon-lg'), 4), 3), '1px'),
      messageColor: token('color-foreground-muted'),
      messageMeasure: '46ch',
      messageSize: token('text-sm'),
      padding: token('space-2xl'),
    },
    stylesheet: 'empty/root/empty-root.generated.css',
  },
  ({ hook, include, on, rule }) => [
    on('host', [
      /* **An action is at least a set width, and as wide as its words above
         it**, so a short label such as "Start a Task" does not sit stubby under
         a line twice its width. A Button reads it as its least width. Set on the
         host and inherited, so a page that sets `--button-inline-size` on the
         Empty, such as to `--helix-size-button`, keeps its own: set on the
         slotted button, it overrode that and drew the example's 200 at 128. */
      rule({
        '--button-inline-size': hook.actionMinInlineSize,
        alignItems: 'center',
        display: 'flex',
        flexDirection: 'column',
        gap: hook.gap,
        /* A long unbroken word breaks inside the block. */
        web: { overflowWrap: 'anywhere' },
        padding: hook.padding,
        position: 'relative',
        textAlign: 'center',
      }),
    ]),
    /* The `lg` step, not a raw rem, so the icon moves with density. */
    on({ region: 'icon', slotted: '*' }, [
      rule({
        '--icon-size': hook.iconSize,
        color: hook.iconColor,
      }),
    ]),
    /* A heading passed in is set as the one `heading` draws.

       **It sits as close to its message as to its icon.** One gap separates all
       three, and the message's half leading added to it below the heading, so the
       words stood further from their heading than the picture did (December 11,
       2026). The heading gives back a step under it. */
    on({ region: 'heading', slotted: '*' }, [
      rule({
        color: hook.headingColor,
        fontSize: hook.headingSize,
        fontWeight: token('weight-semibold'),
        letterSpacing: token('tracking-tight'),
        margin: [token('space-none'), token('space-none'), product(token('space-2xs'), '-1')],
      }),
    ]),
    on('heading', [
      rule({
        color: hook.headingColor,
        fontSize: hook.headingSize,
        fontWeight: token('weight-semibold'),
        letterSpacing: token('tracking-tight'),
        margin: [token('space-none'), token('space-none'), product(token('space-2xs'), '-1')],
      }),
    ]),
    /* The inherited half on the region, the rest on what is passed in. */
    on({ region: 'default' }, [
      rule({
        color: hook.messageColor,
        fontSize: hook.messageSize,
      }),
    ]),
    /* The explanation runs to a measure even though the block is centered:
       centered text past about 50 characters loses the reader on the return
       sweep. */
    on({ region: 'default', slotted: '*' }, [
      rule({ margin: token('space-none'), maxInlineSize: hook.messageMeasure }),
    ]),
    on({ region: 'actions', slotted: '*' }, [rule({ marginBlockStart: hook.actionsGap })]),
    /* A notice on paper, and no panel. */
    include(printEconomy),
  ],
)
