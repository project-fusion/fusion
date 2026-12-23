import { list, measured, native, scheme, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Tour's styled tier.
 *
 * **The root draws one thing: the light.** Everything else is a stop's.
 *
 * **The spotlight paints the scrim rather than being cut out of one**: a box
 * over the target, rounded, with a spread of 200vmax, so a target in one
 * corner of the window still dims the far corner, which a spread rounds by
 * the box's radius and the spread. It glides from one target to the next. A
 * phone draws the spread as a ring as wide as it, at the lit box the tour
 * measures in the window. The backdrop is the same tint over the whole
 * window, behind a dialog or a floating stop. Print leaves the tour out, and
 * is the web's.
 */
export default styles(
  root,
  {
    prefix: 'tour',
    hooks: {
      scrimColor: token('color-overlay'),
      spotlightRadius: token('radii-md'),
      spotlightRingColor: scheme('transparent', token('color-border-hover')),
    },
    stylesheet: 'tour/root/tour-root.generated.css',
  },
  ({ hook, on, rule }) => {
    const scrim = hook.scrimColor
    const normal = token('duration-normal')
    const standard = token('easing-standard')
    /* **Under reduced motion the opening moves at once and the tint still fades**,
       over `fade`: both appeared in one frame. */
    const fading = rule(
      { reducedMotion: true },
      { transition: ['opacity', token('duration-fade'), standard] },
    )
    return [
      on('host', [rule({ display: 'contents' }), rule({ print: true }, { display: 'none' })]),
      on('spotlight', [
        rule({
          borderRadius: hook.spotlightRadius,
          pointerEvents: 'none',
          web: { position: 'fixed' },
          transition: list(
            ['left', normal, standard],
            ['top', normal, standard],
            ['block-size', normal, standard],
            ['inline-size', normal, standard],
            ['opacity', normal, standard],
          ),
          zIndex: token('layer-overlay'),
        }),
        /* The scrim around the opening, which the web draws with its ring below. */
        native([rule({ boxShadow: [0, 0, 0, '200vmax', scrim] })]),
        /* **A ring around the opening in dark.** There the scrim over a black
           page is still black, so the opening drew nothing, measured by two
           scorers in round 16. The hover edge, 3:1, which light does not need,
           its scrim darkening a white page. */
        web([
          rule({
            boxShadow: list(
              [0, 0, 0, token('border-thin'), hook.spotlightRingColor],
              [0, 0, 0, '200vmax', scrim],
            ),
          }),
        ]),
        /* **The tint fades in as the tour starts**, over the page, rather
           than landing on it in one frame. */
        web([rule({ startingStyle: true }, { opacity: 0 })]),
        fading,
        /* The lit box the tour measures, which the web writes on the part. */
        native([
          rule({
            blockSize: measured('tour-spotlight-height', 0),
            inlineSize: measured('tour-spotlight-width', 0),
            left: measured('tour-spotlight-x', 0),
            position: 'absolute',
            top: measured('tour-spotlight-y', 0),
          }),
        ]),
      ]),
      on('backdrop', [
        rule({
          backgroundColor: scrim,
          inset: 0,
          pointerEvents: 'none',
          web: { position: 'fixed' },
          transition: ['opacity', normal, standard],
          zIndex: token('layer-overlay'),
        }),
        web([rule({ startingStyle: true }, { opacity: 0 })]),
        fading,
        native([rule({ position: 'absolute' })]),
      ]),
    ]
  },
)
