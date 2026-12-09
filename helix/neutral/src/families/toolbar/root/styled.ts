import densitySm from '../../../fragments/density-sm.js'
import { oneOf } from '../../../render.js'
import { difference, fn, product, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Toolbar's styled tier.
 *
 * **Dense by nature, and it says so once.** The host sets the small steps
 * of every control size, so a control put in it takes them without being
 * told, and `size` sets larger ones for all of them together. Each step is
 * written before the ones derived from it, which a phone resolves in order.
 *
 * **It draws no frame of its own** until its hooks give it a fill, an edge,
 * or padding, so it does not add a second frame inside whatever already
 * frames the bar.
 *
 * **A divider runs across the toolbar.** In a column it is a horizontal line
 * as wide as the column, which a column of controls centered on its axis
 * would shrink to nothing.
 */
export default styles(
  root,
  {
    prefix: 'toolbar',
    hooks: {
      align: 'center',
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      borderWidth: 0,
      gap: token('space-2xs'),
      padding: token('space-none'),
      radius: token('radii-none'),
      separatorGap: 0,
    },
    props: { scrollable: false, size: oneOf(['sm', 'md', 'lg']) },
    stylesheet: 'toolbar/root/toolbar-root.generated.css',
  },
  ({ hook, include, on, rule, variants }) => [
    include(densitySm),
    on('host', [
      rule({ display: 'inline-flex', maxInlineSize: '100%' }),

      variants('size', {
        md: {
          '--helix-size-checkbox': token('size-checkbox-md'),
          '--helix-size-checkbox-loose': fn('round', product(token('size-checkbox'), 1.2), '1px'),
          '--helix-size-checkbox-tight': fn('round', product(token('size-checkbox'), 0.8), '1px'),
          '--helix-size-icon': token('size-icon-md'),
          '--helix-size-icon-loose': fn('round', product(token('size-icon'), 1.2), '2px'),
          '--helix-size-icon-tight': fn('round', product(token('size-icon'), 0.8), '2px'),
          '--helix-size-control': token('size-control-md'),
          '--helix-size-control-loose': fn('round', product(token('size-control'), 1.2), '1px'),
          '--helix-size-control-tight': fn('round', product(token('size-control'), 0.8), '1px'),
          '--helix-size-switch': token('size-switch-md'),
          '--helix-text-control': token('text-control-md'),
          '--helix-space-control': token('space-md'),
          '--helix-text-field': token('text-md'),
          '--helix-text-field-label': token('text-sm'),
          '--helix-space-field': token('space-sm'),
          '--helix-space-row-bleed': token('space-xs'),
          '--helix-size-tag': token('size-tag-md'),
        },
        lg: {
          '--helix-size-checkbox': token('size-checkbox-lg'),
          '--helix-size-checkbox-loose': fn('round', product(token('size-checkbox'), 1.2), '1px'),
          '--helix-size-checkbox-tight': fn('round', product(token('size-checkbox'), 0.8), '1px'),
          '--helix-size-icon': token('size-icon-lg'),
          '--helix-size-icon-loose': fn('round', product(token('size-icon'), 1.2), '2px'),
          '--helix-size-icon-tight': fn('round', product(token('size-icon'), 0.8), '2px'),
          '--helix-size-control': token('size-control-lg'),
          '--helix-size-control-loose': fn('round', product(token('size-control'), 1.2), '1px'),
          '--helix-size-control-tight': fn('round', product(token('size-control'), 0.8), '1px'),
          '--helix-size-switch': token('size-switch-lg'),
          '--helix-text-control': token('text-control-lg'),
          '--helix-space-control': token('space-lg'),
          '--helix-text-field': token('text-md'),
          '--helix-text-field-label': token('text-sm'),
          '--helix-space-field': token('space-md'),
          '--helix-space-row-bleed': token('space-sm'),
          '--helix-size-tag': token('size-tag-lg'),
        },
      }),
      /* Not printed: a row of controls is ink spent on actions a page cannot
         take. */
      rule({ print: true }, { display: 'none' }),
    ]),
    on('toolbar', [
      rule({
        /* Across the toolbar's axis: centered, or `stretch` for a column of
           controls as wide as the toolbar. */
        alignItems: hook.align,
        backgroundColor: hook.backgroundColor,
        border: [hook.borderWidth, 'solid', hook.borderColor],
        borderRadius: hook.radius,
        display: 'flex',
        /* Wraps where it runs out of room, so a row of controls cannot widen the
           page. Measured October 31, 2026: seven controls took a 390 page to 644. */
        flexWrap: 'wrap',
        /* The box the web's focus ring travels in is placed against. */
        position: web('relative'),
        gap: hook.gap,
        /* A control wider than the toolbar cuts its label, so the row stays inside it. */
        flex: '1 1 auto',
        maxInlineSize: '100%',
        minInlineSize: 0,
        padding: hook.padding,
      }),
      /* Where the pointer is coarse, the gap makes up a control's height to a target. */
      rule(
        { coarsePointer: true },
        {
          gap: hook.gap(
            fn('max', token('space-2xs'), difference(token('size-target'), token('size-control'))),
          ),
        },
      ),
      rule(
        { scrollable: true },
        { flexWrap: 'nowrap', overflowX: 'auto', web: { scrollbarWidth: 'none' } },
      ),
      rule({ orientation: 'vertical' }, { flexDirection: 'column' }),
      /* At the toolbar's own dense size, a glyph never under the small icon step, so it
         keeps its proportion to the control around it. */
      rule(
        { size: false },
        {
          '--helix-size-icon-tight': fn(
            'max',
            fn('round', product(token('size-icon'), 0.8), '2px'),
            token('size-icon-sm'),
          ),
        },
      ),
    ]),
    on({ slotted: '*' }, [
      rule({ maxInlineSize: '100%', minInlineSize: 0 }),
      rule({ scrollable: true }, { flex: 'none' }),
    ]),
    /* **Pagination takes the toolbar's control height**, as its buttons and
       fields do, and not its own tighter step: on its own it is 26 tall, and
       beside 32 pixel controls it sat off their line (round 22). */
    on({ slotted: 'helix-pagination' }, [rule({ '--pagination-size': token('size-control') })]),
    /* A divider between controls, and the space either side of it along the
       toolbar's axis. None unless set: the toolbar's gap already parts them. */
    /* A divider standing at the wrapped line's edge draws nothing. */
    on({ slotted: 'helix-divider[data-line-edge]' }, [web([rule({ display: 'none' })])]),
    on({ slotted: 'helix-divider' }, [
      rule({ marginInline: hook.separatorGap }),
      rule(
        { orientation: 'vertical' },
        { alignSelf: 'stretch', marginBlock: hook.separatorGap, marginInline: 0 },
      ),
    ]),
  ],
)
