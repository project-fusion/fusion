import iconButtonFloating from '../../../fragments/icon-button-floating.js'
import iconButtonTones from '../../../fragments/icon-button-tones.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  first,
  fn,
  hookOf,
  inherit,
  list,
  mix,
  native,
  product,
  quotient,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Icon Button's styled tier.
 *
 * **Button's two axes, resting elsewhere.** A text button rests outlined,
 * because a button with words in it is a thing you are meant to see. An icon
 * button rests as a ghost, because a toolbar of framed squares is a toolbar of
 * boxes. So the resting ink is muted, and it lifts to the full foreground
 * under a pointer.
 *
 * **Every rule that colors the button reads through two pressed values**,
 * `icon-button-pressed-fill` and `icon-button-pressed-ink`, which are set only
 * while the button is down and only from the `-active` hooks. With neither
 * hook set, a press looks as the state under it does.
 *
 * **The private colors each tone sets are `icon-button-tones`**, and the
 * ground and lift of a button over a busy surface are
 * `icon-button-floating`, which Copy Button takes in with the rest of Icon
 * Button's rules.
 */
export default styles(
  root,
  {
    prefix: 'icon-button',
    hooks: ({ own }) => ({
      backgroundColor: null,
      backgroundColorActive: null,
      backgroundColorHover: null,
      borderColor: null,
      borderWidth: token('border-thin'),
      foregroundColor: null,
      foregroundColorActive: null,
      radius: token('radii-sm'),
      shadow: null,
      size: token('size-control'),
      spinnerColor: 'currentColor',
      spinnerDuration: own.iconButtonTurn,
      spinnerSize: '1.15em',
    }),
    own: {
      iconButtonCrawl: null,
      iconButtonEdge: null,
      iconButtonFill: null,
      iconButtonFillHover: null,
      iconButtonFillPress: null,
      iconButtonGlyph: null,
      iconButtonInk: null,
      iconButtonInkHover: null,
      iconButtonOnTone: null,
      iconButtonPressedFill: null,
      iconButtonPressedInk: null,
      iconButtonSize: null,
      iconButtonSubtleDark: null,
      iconButtonTone: null,
      iconButtonTurn: null,
      iconButtonWash: null,
    },
    props: {
      emphasis: oneOf(['ghost', 'outlined', 'solid', 'subtle']),
      material: oneOf(['clear', 'frosted', 'glass', 'transparent']),
      raised: false,
      shape: oneOf(['circle']),
      tone: oneOf(['accent', 'danger', 'info', 'neutral', 'primary', 'success', 'warning']),
    },
    stylesheet: 'icon-button/root/icon-button-root.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule }) => {
    const tone = own.iconButtonTone
    const subtleDark = own.iconButtonSubtleDark('14%')
    /* The press, 16% in light and 20% in dark, and `subtle`'s, 30% and the
       dark step 16 past its rest. On the web each keeps
       `material-inner-press-ink` of itself: all of it, and none on glass or
       clear, where the glass press below takes its place. */
    const press = scheme(mix(tone, 16, 'transparent'), mix(tone, 20, 'transparent'))
    const subtlePress = scheme(
      mix(tone, 30, 'transparent'),
      fn('color-mix', ['in', 'oklab'], [tone, sum(subtleDark, '16%')], 'transparent'),
    )
    const pressInk = fn(
      'color-mix',
      ['in', 'oklab'],
      [press, token('material-inner-press-ink')],
      'transparent',
    )
    const subtlePressInk = fn(
      'color-mix',
      ['in', 'oklab'],
      [subtlePress, token('material-inner-press-ink')],
      'transparent',
    )
    return [
      on('host', [
        rule({
          display: 'inline-flex',
          own: {
            /* The glyph's step, the region's tight icon: 12 at `sm`, 16 at `md`
             and 20 at `lg`. **Three sizes, three glyphs**: a floor of 16 drew
             `sm` and `md` alike, and the owner put `sm` back at 12 in November
             2026. A Toolbar and an App Header raise their own tight step to
             16, so the bars keep a 16 pixel glyph. */
            iconButtonGlyph: token('size-icon-tight'),
            iconButtonSize: hook.size,
          },
        }),
      ]),
      /* What is passed in reads the glyph's step as its icon size, and the steps derived
       from it, rounded as the token layer rounds them. */
      on({ region: '*', slotted: '*' }, [
        rule({
          '--helix-size-icon': own.iconButtonGlyph,
          '--helix-size-icon-loose': fn('round', product(token('size-icon'), 1.2), '2px'),
          '--helix-size-icon-tight': fn('round', product(token('size-icon'), 0.8), '2px'),
        }),
      ]),
      include(iconButtonTones),
      on('host', [
        rule({
          own: {
            iconButtonWash: token('color-hover'),
          },
        }),
        rule(
          { has: 'tone', tone: { not: 'neutral' } },
          {
            own: {
              /* 12% in dark, as a row's hover is. */
              iconButtonWash: scheme(
                mix(own.iconButtonTone, 8, 'transparent'),
                mix(own.iconButtonTone, 12, 'transparent'),
              ),
            },
          },
        ),
      ]),
      /* Square by construction: one length for both sides, so the control stays
       the same box whatever glyph it holds. The edge is written in longhands,
       so `--icon-button-border-width` takes one to four widths, for a control
       one side of whose edge is another's. */
      on('button', [
        rule({
          alignItems: 'center',
          backgroundColor: first(own.iconButtonPressedFill, hook.backgroundColor, 'transparent'),
          blockSize: own.iconButtonSize,
          borderColor: hook.borderColor('transparent'),
          borderStyle: 'solid',
          borderWidth: hook.borderWidth,
          /* A corner apiece, read from Button's corner hooks, so a Button Group
           flattens the corners it joins on an icon button as on a button. */
          borderEndEndRadius: first(
            hookOf('button', 'radius-end-end'),
            hookOf('button', 'radius-end'),
            hook.radius,
          ),
          borderEndStartRadius: first(
            hookOf('button', 'radius-end-start'),
            hookOf('button', 'radius-start'),
            hook.radius,
          ),
          borderStartEndRadius: first(
            hookOf('button', 'radius-start-end'),
            hookOf('button', 'radius-end'),
            hook.radius,
          ),
          borderStartStartRadius: first(
            hookOf('button', 'radius-start-start'),
            hookOf('button', 'radius-start'),
            hook.radius,
          ),
          color: first(own.iconButtonPressedInk, hook.foregroundColor, own.iconButtonInk),
          web: { cursor: 'pointer' },
          display: 'inline-flex',
          /* A browser gives a button its own font, which the first content that
           is not an icon would show. */
          font: inherit(),
          inlineSize: own.iconButtonSize,
          justifyContent: 'center',
          padding: token('space-none'),
          position: 'relative',
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['color', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        /* A wash of the tone under the pointer, which is a step away from whatever
         the button sits on in either mode. A rung of the surface ladder vanished
         inside a menu, a dialog, or a popover in dark mode. */
        rule(
          { formDisabled: false, hover: true },
          {
            backgroundColor: first(
              own.iconButtonPressedFill,
              hook.backgroundColorHover,
              hook.backgroundColor,
              own.iconButtonWash,
            ),
            color: first(own.iconButtonPressedInk, hook.foregroundColor, own.iconButtonInkHover),
          },
        ),
        /* Pressed: the two values every color rule reads through, from the
         `-active` hooks alone. */
        rule(
          { active: true, formDisabled: false },
          {
            own: {
              iconButtonPressedFill: hook.backgroundColorActive(),
              iconButtonPressedInk: hook.foregroundColorActive(),
            },
          },
        ),
        rule({ shape: 'circle' }, { borderRadius: token('radii-full') }),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: token('size-focus-offset'),
          },
        ),
        /* The three departures from the resting ghost. */
        rule(
          { emphasis: 'solid' },
          {
            backgroundColor: first(
              own.iconButtonPressedFill,
              hook.backgroundColor,
              own.iconButtonFill,
            ),
            borderColor: hook.borderColor('transparent'),
            color: first(own.iconButtonPressedInk, hook.foregroundColor, own.iconButtonOnTone),
          },
        ),
        rule(
          { formDisabled: false, emphasis: 'solid', hover: true },
          {
            backgroundColor: first(
              own.iconButtonPressedFill,
              hook.backgroundColorHover,
              hook.backgroundColor,
              own.iconButtonFillHover,
            ),
            color: first(own.iconButtonPressedInk, hook.foregroundColor, own.iconButtonOnTone),
          },
        ),
        /* Framed, for a control beside a field, with no fill, as Button has, so a
         row of an icon button and a text button reads as one kind of control. */
        rule(
          { emphasis: 'outlined' },
          {
            backgroundColor: first(own.iconButtonPressedFill, hook.backgroundColor, 'transparent'),
            borderColor: first(hook.borderColor, own.iconButtonEdge),
            color: first(own.iconButtonPressedInk, hook.foregroundColor, own.iconButtonTone),
          },
        ),
        rule(
          { formDisabled: false, emphasis: 'outlined', hover: true },
          {
            backgroundColor: first(
              own.iconButtonPressedFill,
              hook.backgroundColorHover,
              hook.backgroundColor,
              mix(own.iconButtonTone, 12, 'transparent'),
            ),
            color: first(own.iconButtonPressedInk, hook.foregroundColor, own.iconButtonTone),
          },
        ),
        /* In dark a status tone washes `subtleDark`, 22%, and 8 more under the
         pointer, as Button's does. A phone keeps one strength in both modes. */
        rule(
          { emphasis: 'subtle' },
          {
            backgroundColor: web(
              first(
                own.iconButtonPressedFill,
                hook.backgroundColor,
                scheme(
                  mix(tone, 14, 'transparent'),
                  fn('color-mix', ['in', 'oklab'], [tone, subtleDark], 'transparent'),
                ),
              ),
            ),
            borderColor: hook.borderColor('transparent'),
            color: first(own.iconButtonPressedInk, hook.foregroundColor, own.iconButtonTone),
          },
        ),
        rule(
          { formDisabled: false, emphasis: 'subtle', hover: true },
          {
            backgroundColor: web(
              first(
                own.iconButtonPressedFill,
                hook.backgroundColorHover,
                hook.backgroundColor,
                scheme(
                  mix(tone, 22, 'transparent'),
                  fn('color-mix', ['in', 'oklab'], [tone, sum(subtleDark, '8%')], 'transparent'),
                ),
              ),
            ),
            color: first(own.iconButtonPressedInk, hook.foregroundColor, own.iconButtonTone),
          },
        ),
        native([
          rule(
            { emphasis: 'subtle' },
            {
              backgroundColor: first(
                own.iconButtonPressedFill,
                hook.backgroundColor,
                mix(tone, 14, 'transparent'),
              ),
            },
          ),
          rule(
            { formDisabled: false, emphasis: 'subtle', hover: true },
            {
              backgroundColor: first(
                own.iconButtonPressedFill,
                hook.backgroundColorHover,
                hook.backgroundColor,
                mix(tone, 22, 'transparent'),
              ),
            },
          ),
        ]),
        /* `:disabled` on the host, which a form's disabled fieldset sets too.

         **Drawn by its color rather than faded whole.** A glyph is a mark, held to
         3:1 rather than text's 4.5, and a resting glyph is already
         `foreground-muted`, so the disabled one takes `foreground-subtle`, the
         quieter ink for marks, and a filled emphasis gives up its tone for the
         hover wash. Faded, a disabled trash glyph measured 2.78:1 on the light
         page; the muted ink the label of a disabled `Button` takes drew a
         disabled arrow in Edit Overlay's tools the same as the live arrow beside
         it. */
        rule(
          { formDisabled: true },
          { color: token('color-foreground-subtle'), web: { cursor: 'not-allowed' } },
        ),
        rule(
          { emphasis: ['solid', 'subtle'], formDisabled: true },
          { backgroundColor: token('color-hover'), borderColor: 'transparent' },
        ),
        /* **Pending: the icon stays where it is, unseen, and a ring turns over
         it**, as on Button. The ring is the `spinner` part, drawn only while
         pending. */
        rule({ pending: true }, { web: { cursor: 'progress' } }),
      ]),
      /* **Pressed by a Button Group, the solid fill**, as a Button takes it. The
       web group writes these hooks onto a pressed button's control. A phone's
       icon button reads the group's own hooks, with the same fallbacks. */
      on('host', [
        native([
          rule(
            { pressed: true },
            {
              '--icon-button-background-color': hookOf(
                'button-group',
                'pressed-background-color',
                token('color-foreground'),
              ),
              '--icon-button-border-color': first(
                hookOf('button-group', 'pressed-border-color'),
                hookOf('button-group', 'pressed-background-color'),
                token('color-foreground'),
              ),
              '--icon-button-foreground-color': hookOf(
                'button-group',
                'pressed-color',
                token('color-background'),
              ),
            },
          ),
        ]),
      ]),
      on({ region: '*' }, [rule({ pending: true }, { visibility: 'hidden' })]),
      on('spinner', [
        rule({
          animation: ['helix-icon-button-turn', hook.spinnerDuration, 'linear', 'infinite'],
          blockSize: hook.spinnerSize,
          border: [token('border-thick'), 'solid', mix(hook.spinnerColor, 30, 'transparent')],
          borderBlockStartColor: hook.spinnerColor,
          borderRadius: token('radii-full'),
          boxSizing: 'border-box',
          inlineSize: hook.spinnerSize,
          inset: 0,
          margin: 'auto',
          position: 'absolute',
        }),
        /* Whole pixels, so the ring turns on its own center and does not wobble. */
        web([
          rule({
            blockSize: hook.spinnerSize(fn('round', '1.15em', '1px')),
            inlineSize: hook.spinnerSize(fn('round', '1.15em', '1px')),
          }),
        ]),
        /* Slowed to a fixed rate, as Loader does. The base layer sets every
         duration token to 0.01ms under the preference, so a rate scaled from one
         turned the ring about eight thousand times a second. */
        rule({ reducedMotion: true }, { animationDuration: own.iconButtonCrawl }),
      ]),
      keyframes('helix-icon-button-turn', { to: { rotate: '1turn' } }),
      include(iconButtonFloating),
      on('button', [
        rule(
          { active: true, formDisabled: false },
          {
            backgroundColor: web(first(own.iconButtonPressedFill, hook.backgroundColor, pressInk)),
          },
        ),
        native([
          rule(
            { active: true, formDisabled: false },
            { backgroundColor: first(own.iconButtonPressedFill, hook.backgroundColor, press) },
          ),
        ]),
        /* The tone's press token, a step past its hover fill. */
        rule(
          { active: true, emphasis: 'solid', formDisabled: false },
          {
            backgroundColor: first(
              own.iconButtonPressedFill,
              hook.backgroundColor,
              own.iconButtonFillPress,
            ),
          },
        ),
        rule(
          { active: true, emphasis: 'outlined', formDisabled: false },
          {
            backgroundColor: web(first(own.iconButtonPressedFill, hook.backgroundColor, pressInk)),
          },
        ),
        rule(
          { active: true, emphasis: 'subtle', formDisabled: false },
          {
            backgroundColor: web(
              first(own.iconButtonPressedFill, hook.backgroundColor, subtlePressInk),
            ),
          },
        ),
        native([
          rule(
            { active: true, emphasis: 'outlined', formDisabled: false },
            { backgroundColor: first(own.iconButtonPressedFill, hook.backgroundColor, press) },
          ),
          rule(
            { active: true, emphasis: 'subtle', formDisabled: false },
            {
              backgroundColor: first(
                own.iconButtonPressedFill,
                hook.backgroundColor,
                mix(tone, 30, 'transparent'),
              ),
            },
          ),
        ]),
        /* **On glass or clear, the press of glass**, for one that sits there
         without carrying the material: a white wash over its ground and a
         swell, carried by `material-inner-press-*`, which are nothing
         elsewhere. A solid one keeps its fill's press. Decided by the owner
         on December 9, 2026. */
        rule(
          {
            active: true,
            emphasis: { not: 'solid' },
            formDisabled: false,
            material: false,
            raised: false,
          },
          {
            boxShadow: token('material-inner-press-wash'),
            scale: token('material-inner-press-scale'),
          },
        ),
        /* **The press of glass**, on glass and clear: it brightens by
         `material-press-highlight`, a wash under the icon, and swells by
         `material-press-scale`. Nothing swells where motion is reduced, and
         nothing brightens where glass goes solid. A raised one keeps its
         lift, with the brighter edge on top. */
        rule(
          { active: true, formDisabled: false, material: ['glass', 'clear'] },
          { boxShadow: token('material-press-highlight'), scale: token('material-press-scale') },
        ),
        rule(
          {
            active: true,
            emphasis: { not: 'solid' },
            formDisabled: false,
            material: ['glass', 'clear'],
            raised: true,
          },
          {
            borderWidth: hook.borderWidth(token('border-floating')),
            boxShadow: list(
              token('material-press-highlight'),
              token('material-highlight'),
              hook.shadow(token('shadow-floating')),
            ),
          },
        ),
        /* **Brighter than at rest and than the hover.** In light the hover's ink
         darkens the ground, so the press wash lies over the ground itself; in
         dark the ink lightens it, so the wash lies over the hovered ground:
         over the ground itself the press measured 46 against the hover's 42. */
        rule(
          {
            active: true,
            emphasis: { not: 'solid' },
            formDisabled: false,
            material: ['glass', 'clear'],
          },
          {
            backgroundColor: first(
              own.iconButtonPressedFill,
              hook.backgroundColor,
              scheme(
                token('material-panel'),
                mix(token('color-foreground'), 10, token('material-panel')),
              ),
            ),
          },
        ),
      ]),
      /* The press reaches `--helix-size-target`, in a transparent box, so nothing
       drawn moves. Where the control is already that size the box sits inside it. */
      on({ after: 'button' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      /* A control is not printed. */
      on('host', [rule({ print: true }, { display: 'none' })]),
    ]
  },
)
