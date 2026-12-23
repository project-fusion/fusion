import { difference, fn, mix, native, quotient, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Motion Toggle's styled tier.
 *
 * **A quiet button on the floating surface**, as the controls over a map and
 * Aura's own pause are, so it reads over a page's header or over a drawing
 * alike: square with the icon alone, and as wide as its text with text.
 * Paused, it reads pressed, in the ink of a chosen control.
 *
 * **The icon is the small icon step.** The web sizes the drawn `<svg>` and an
 * icon passed in, which the vocabulary names with a selector of the web's own.
 * A phone sizes its glyph and an icon passed in with rules of its own.
 */
export default styles(
  root,
  {
    prefix: 'motion-toggle',
    hooks: {
      backgroundColor: token('color-surface-overlay'),
    },
    stylesheet: 'motion-toggle/root/motion-toggle-root.generated.css',
  },
  ({ hook, on, rule }) => [
    on('host', [
      rule({ display: 'inline-block' }),
      /* A pause control means nothing on paper, where nothing moves. */
      rule({ print: true }, { display: 'none' }),
    ]),
    on('button', [
      rule({
        alignItems: 'center',
        backgroundColor: hook.backgroundColor,
        border: [token('border-floating'), 'solid', token('color-border-floating')],
        borderRadius: token('radii-sm'),
        boxShadow: token('shadow-floating'),
        position: 'relative',
        color: token('color-foreground'),
        web: { cursor: 'pointer' },
        display: 'inline-flex',
        fontFamily: token('font-sans'),
        fontSize: token('text-sm'),
        gap: token('space-xs'),
        justifyContent: 'center',
        minBlockSize: token('size-control-sm'),
        minInlineSize: token('size-control-sm'),
        /* Room either side of the icon and any text beside it, which a square
           button with the icon alone keeps inside its least width. */
        padding: [0, token('space-xs')],
        /* **The hover wash fades in and out**, over `feedback` on its curve,
           as Menu Item and Button do; it snapped (round 17). */
        transition: ['background-color', token('duration-feedback'), token('easing-feedback')],
      }),
      rule(
        { hover: true },
        {
          backgroundColor: mix(token('color-foreground'), 10, hook.backgroundColor),
        },
      ),
      rule(
        { focusVisible: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
          outlineOffset: token('size-focus-offset'),
        },
      ),
      /* Paused: the button reads pressed, in the ink of a chosen control. */
      rule(
        { paused: true },
        {
          backgroundColor: mix(token('color-foreground'), 16, hook.backgroundColor),
        },
      ),
      /* A press, a step past the hover, laid over whatever fill is under it. */
      web([
        rule(
          { active: true },
          {
            backgroundImage: fn('linear-gradient', token('color-press'), token('color-press')),
          },
        ),
      ]),
      native([rule({ active: true }, { backgroundColor: token('color-press') })]),
      rule({ forcedColors: true }, { web: { borderColor: 'ButtonText' } }),
      rule(
        { forcedColors: true, paused: true },
        { web: { backgroundColor: 'Highlight', color: 'HighlightText' } },
      ),
    ]),
    /* The press reaches the target, in a transparent box, so nothing drawn
       moves. */
    on({ after: 'button' }, [
      web([
        rule({
          content: '""',
          inset: quotient(difference(token('size-target'), '100%'), '-2'),
          position: 'absolute',
        }),
      ]),
    ]),
    on('icon', [rule({ display: 'inline-flex' })]),
    /* Written out: an element the tree does not draw, beside what a region holds. */
    on({ part: 'icon', selector: '[part="icon"] svg,\n[part="icon"] ::slotted(*)' }, [
      web([rule({ blockSize: token('size-icon-sm'), inlineSize: token('size-icon-sm') })]),
    ]),
    on('glyph', [
      native([rule({ blockSize: token('size-icon-sm'), inlineSize: token('size-icon-sm') })]),
    ]),
    on({ region: 'icon', slotted: '*' }, [
      native([rule({ blockSize: token('size-icon-sm'), inlineSize: token('size-icon-sm') })]),
    ]),
  ],
)
