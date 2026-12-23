import { oneOf } from '../../../render.js'
import { token } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * An accordion's styled tier.
 *
 * **Plain by default: a hairline seam between neighbors and nothing around
 * the stack.** The seam is drawn on every section but the first, since
 * `::slotted()` takes one compound selector and `* + *` matched nothing.
 *
 * **Outlined frames each section, not the stack.** A frame around a stack
 * of sections that seams already separate says again that they are one set.
 * Framed one by one, each section is a thing that opens, and the set is said
 * by their alignment. No seam while each section carries its own frame.
 *
 * **Print draws a seam and no surface.** Print is the web's.
 */
export default styles(
  root,
  {
    prefix: 'accordion',
    hooks: {
      bleed: token('space-row-bleed'),
      borderColor: token('color-border'),
      gap: token('space-xs'),
      radius: token('radii-md'),
    },
    own: { accordionBleed: null, accordionRule: null },
    props: { bleed: false, separation: oneOf(['outlined', 'plain']) },
    stylesheet: 'accordion/root/accordion-root.generated.css',
  },
  ({ hook, on, rule }) => [
    on('host', [
      rule({ display: 'block' }),
      rule({ separation: 'outlined' }, { display: 'flex', flexDirection: 'column', gap: hook.gap }),
      /* **The words on the accordion's own edge, and the fills past it.** Each
         item reads this as a negative margin and as its inline inset, so a
         heading's words and its body sit on the column a field or a heading
         beside the accordion is set on, and a hover or an open heading is drawn
         this much wider. The parent leaves the room, as for List's `bleed`. */
      rule(
        { bleed: true, separation: { not: 'outlined' } },
        { own: { accordionBleed: hook.bleed } },
      ),
      rule({ print: true }, { printColorAdjust: 'economy' }),
    ]),
    on({ region: 'default', slotted: '*' }, [
      rule(
        { separation: 'outlined' },
        {
          border: [token('border-surface'), 'solid', hook.borderColor],
          boxShadow: token('shadow-surface'),
          borderRadius: hook.radius,
          /* Clips the trigger's own hover fill to the section's corners. */
          overflow: 'hidden',
        },
      ),
    ]),
    /* One rule between neighbors rather than one per section, so the seam is
       a single pixel, and none while each section carries its own frame. The
       trigger gives the seam's pixel back, as a divided List row does, so the
       rows keep the pitch: 33, 41 and 49 after the first, in round 19. */
    on({ region: 'default', slotted: '*' }, [
      rule(
        { child: 'later', separation: { not: 'outlined' } },
        {
          own: { accordionRule: token('border-thin') },
          borderBlockStart: [token('border-thin'), 'solid', hook.borderColor],
        },
      ),
    ]),
  ],
)
