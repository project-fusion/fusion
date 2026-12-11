import { fn, list, measured, product, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * The entrance a floating panel makes on the web, what the shared entrance sheet
 * holds: it travels a little out of the edge it opened against, gated on
 * `data-placed`, so it never moves before the controller has said where it goes. A
 * phone's panel moves by the layer's own motion.
 *
 * **On `transform`, never on `translate`**, which the floating controller writes
 * the panel's position onto. A family that takes this in sets the `placed-` states.
 */
export default fragment(
  'floating-entrance',
  { parts: ['surface'], own: { floatingTravel: null } },
  ({ on, own, rule }) => {
    const fast = token('duration-fast')
    const decelerate = token('easing-decelerate')
    const accelerate = token('easing-accelerate')
    const fade = token('duration-fade')
    /* The panel still has to arrive, so what goes under reduced motion is the
       movement, not the appearance: **a short fade stays**, so the panel does not
       blink into being, as it did with every transition off. */
    const still = {
      scale: 1,
      transform: 'none',
      transition: list(
        ['opacity', fade, token('easing-standard')],
        ['display', fade, 'allow-discrete'],
        ['overlay', fade, 'allow-discrete'],
      ),
    }
    return [
      on({ part: 'surface', selector: '[part="surface"]' }, [
        web([
          rule({
            own: { floatingTravel: product(token('space-2xs'), '-1') },
            opacity: 0,
            scale: 0.96,
            transform: fn('translateY', own.floatingTravel),
            /* **The way out.** A change runs the transition of the state it arrives
               at, so the closed rule carries the exit: a panel accelerates away, as
               Popover's and Dialog's do, where Menu and Select left on the
               entrance's overshoot, swelling as they went. **WebKit closes it at
               once**: it has no `overlay` transition, so the exit never draws.
               Left as WebKit's limit (December 9, 2026): no script holds the
               close open. */
            transition: list(
              ['opacity', fast, accelerate],
              ['scale', fast, accelerate],
              ['transform', fast, accelerate],
              ['display', fast, 'allow-discrete'],
              ['overlay', fast, 'allow-discrete'],
            ),
          }),
          rule({ reducedMotion: true }, still),
          rule({ supports: 'not (overlay: auto)' }, { transitionBehavior: 'normal' }),
        ]),
      ]),
      /* Written out: a fragment declares no states. */
      on({ part: 'surface', selector: ':host(:state(placed-top)) [part="surface"]' }, [
        web([
          rule({
            own: { floatingTravel: token('space-2xs') },
            transformOrigin: [measured('floating-arrow-x', '50%'), '100%'],
          }),
        ]),
      ]),
      on({ part: 'surface', selector: ':host(:state(placed-bottom)) [part="surface"]' }, [
        web([rule({ transformOrigin: [measured('floating-arrow-x', '50%'), 0] })]),
      ]),
      on({ part: 'surface', selector: '[part="surface"][data-placed]' }, [
        web([
          rule({
            opacity: 1,
            scale: 1,
            transform: 'none',
            /* The way in, settling without overshoot (December 9, 2026): a
               panel arrives and stops, where a marker passes its place and
               comes back. */
            transition: list(
              ['opacity', fast, token('easing-standard')],
              ['scale', fast, decelerate],
              ['transform', fast, decelerate],
              ['display', fast, 'allow-discrete'],
              ['overlay', fast, 'allow-discrete'],
            ),
          }),
          rule({ reducedMotion: true }, still),
        ]),
      ]),
    ]
  },
)
