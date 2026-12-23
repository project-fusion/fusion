import { oneOf } from '../../../render.js'
import {
  difference,
  first,
  fn,
  hookOf,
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
import button from './headless.js'

/**
 * Button's styled tier.
 *
 * **Two axes.** Each tone sets the private colors, and each emphasis reads
 * them. Written out, `outlined` and `neutral` select nothing and land on the
 * base rule, which is the resting state.
 *
 * **Every hover is gated on the control being live.** Disabled sets no fill
 * of its own on an outlined or a ghost Button, so an ungated fill would still
 * deepen under the pointer: a button that refuses the press and lights up as
 * though it took it. **A press is one step past each hover**: a touch screen
 * has no hover, and a tap showed nothing until the button acted.
 *
 * **Every emphasis names its own hover, including the ones whose fill does
 * not change.** The generic hover is four class-equivalents and an emphasis
 * rule is three, so without a hover of its own an emphasis loses its fill the
 * moment a pointer touches it.
 */
export default styles(
  button,
  {
    prefix: 'button',
    /* The fills and the label's color differ with the emphasis, so each rule
       gives its own. The corners fall back one to the next, through `first()`. */
    hooks: ({ own }) => ({
      backgroundColor: null,
      backgroundColorHover: null,
      borderColor: own.buttonEdge,
      foregroundColor: null,
      gap: token('space-xs'),
      inlineSize: 'auto',
      paddingInline: token('space-control'),
      radius: token('radii-sm'),
      radiusEnd: null,
      radiusEndEnd: null,
      radiusEndStart: null,
      radiusStart: null,
      radiusStartEnd: null,
      radiusStartStart: null,
      size: token('size-control'),
      spinnerColor: 'currentColor',
      spinnerDuration: own.buttonTurn,
      spinnerSize: '1.15em',
    }),
    own: {
      buttonCrawl: null,
      buttonEdge: null,
      buttonFill: null,
      buttonFillHover: null,
      buttonFillPress: null,
      buttonInk: null,
      buttonOnTone: null,
      buttonSubtleDark: null,
      buttonTone: null,
      buttonToneHover: null,
      buttonTurn: null,
    },
    props: {
      bleed: false,
      emphasis: oneOf(['ghost', 'outlined', 'solid', 'subtle']),
      tone: oneOf(['accent', 'danger', 'info', 'neutral', 'primary', 'success', 'warning']),
      width: oneOf(['auto', 'full']),
    },
    stylesheet: 'button/root/button-root.generated.css',
  },
  ({ hook, keyframes, on, own, rule, variants }) => {
    /* The ink press, 16% in light and 20% in dark, and on the web that wash
       at `material-inner-press-ink` of itself. */
    const press = scheme(
      mix(own.buttonTone, 16, 'transparent'),
      mix(own.buttonTone, 20, 'transparent'),
    )
    const inkPress = fn(
      'color-mix',
      ['in', 'oklab'],
      [press, token('material-inner-press-ink')],
      'transparent',
    )
    return [
      on('host', [
        /* **On the keyline**, under `bleed`, the owner's rule of December 18,
           2026. A ghost button has no edge to put on the keyline, so its words
           go there: the inset is the fill outdent less the clear edge, and the
           button is pulled back by the outdent, so its hover and its press fill
           start 12px before the words, as a selected row's fill does. An inset of
           your own moves both together. */
        rule(
          { bleed: true, emphasis: 'ghost' },
          {
            '--button-padding-inline': difference(
              token('space-fill-outdent'),
              token('border-thin'),
            ),
            marginInlineStart: product(sum(hook.paddingInline, token('border-thin')), '-1'),
          },
        ),
        /* `auto` is the initial value, so an unset hook changes nothing. */
        rule({
          display: 'inline-flex',
          minInlineSize: hook.inlineSize,
          maxInlineSize: '100%',
        }),
        native([rule({ flexDirection: 'column' })]),
        rule({
          own: {
            buttonEdge: token('color-border'),
            /* The solid fill is separate from the tone, and it has to be.
             Measured: primary 2.80, warning 1.84. */
            buttonFill: own.buttonTone,
            buttonFillHover: own.buttonToneHover,
            /* The label wherever it sits on a wash of its own tone, deepened
             toward the foreground. The `subtle` emphasis below says why. */
            buttonInk: mix(own.buttonTone, 78, token('color-foreground')),
            buttonOnTone: token('color-background'),
            buttonTone: token('color-foreground'),
            /* Loader's own turn and crawl, the two motion tokens, so two rings on one
             page agree. */
            buttonCrawl: token('duration-crawl'),
            buttonTurn: token('duration-turn'),
            /* Softened toward the page, because neutral's tone is already the
             darkest ink there is and there is nothing past it to go to. Every
             press is a token, so Icon Button and the `data-button` recipe press
             the same way. */
            buttonToneHover: token('color-neutral-surface-hover'),
            buttonFillPress: token('color-neutral-surface-active'),
          },
        }),
        /* Each tone takes the same seven values, so a consumer learns one tone
         and knows the rest. */
        variants('tone', {
          primary: {
            own: {
              buttonEdge: token('color-primary'),
              buttonFill: token('color-primary-surface'),
              buttonFillHover: token('color-primary-surface-hover'),
              buttonFillPress: token('color-primary-surface-active'),
              buttonOnTone: token('color-foreground-on-primary'),
              buttonTone: token('color-primary'),
              buttonToneHover: token('color-primary-hover'),
            },
          },
          accent: {
            own: {
              buttonEdge: token('color-accent'),
              buttonFill: token('color-accent-surface'),
              buttonFillHover: token('color-accent-surface-hover'),
              buttonFillPress: token('color-accent-surface-active'),
              buttonOnTone: token('color-foreground-on-accent'),
              buttonTone: token('color-accent'),
              buttonToneHover: token('color-accent-hover'),
            },
          },
          danger: {
            own: {
              buttonEdge: token('color-danger'),
              buttonFill: token('color-danger-surface'),
              buttonFillHover: token('color-danger-surface-hover'),
              buttonFillPress: token('color-danger-surface-active'),
              buttonSubtleDark: '22%',
              buttonOnTone: token('color-foreground-on-status'),
              buttonTone: token('color-danger'),
              /* Mixed toward the ink, for the ink states. */
              buttonToneHover: mix(token('color-danger'), 86, token('color-foreground')),
            },
          },
          /* A status reads the same on a button as on the tag beside it. */
          info: {
            own: {
              buttonEdge: token('color-info'),
              buttonFill: token('color-info-surface'),
              buttonFillHover: token('color-info-surface-hover'),
              buttonFillPress: token('color-info-surface-active'),
              buttonSubtleDark: '22%',
              buttonOnTone: token('color-foreground-on-status'),
              buttonTone: token('color-info'),
              buttonToneHover: mix(token('color-info'), 86, token('color-foreground')),
            },
          },
          success: {
            own: {
              buttonEdge: token('color-success'),
              buttonFill: token('color-success-surface'),
              buttonFillHover: token('color-success-surface-hover'),
              buttonFillPress: token('color-success-surface-active'),
              buttonSubtleDark: '22%',
              buttonOnTone: token('color-foreground-on-status'),
              buttonTone: token('color-success'),
              buttonToneHover: mix(token('color-success'), 86, token('color-foreground')),
            },
          },
          warning: {
            own: {
              buttonEdge: token('color-warning'),
              /* The warning mark, as a solid warning Tag's is, under the page's ink. */
              buttonFill: token('color-warning-solid'),
              buttonFillHover: fn('oklch', [
                'from',
                token('color-warning-solid'),
                'calc(l - 0.03)',
                'c',
                'h',
              ]),
              buttonFillPress: fn('oklch', [
                'from',
                token('color-warning-solid'),
                'calc(l - 0.06)',
                'c',
                'h',
              ]),
              buttonOnTone: token('color-background'),
              buttonSubtleDark: '22%',
              buttonTone: token('color-warning'),
              buttonToneHover: mix(token('color-warning'), 86, token('color-foreground')),
            },
          },
        }),
        /* **Pressed by a Button Group, the solid fill.** The web group writes
         these hooks onto a pressed button's control. A phone's button reads
         the group's own hooks, with the same fallbacks. */
        native([
          rule(
            { pressed: true },
            {
              '--button-background-color': hookOf(
                'button-group',
                'pressed-background-color',
                token('color-foreground'),
              ),
              '--button-border-color': first(
                hookOf('button-group', 'pressed-border-color'),
                hookOf('button-group', 'pressed-background-color'),
                token('color-foreground'),
              ),
              '--button-foreground-color': hookOf(
                'button-group',
                'pressed-color',
                token('color-background'),
              ),
            },
          ),
        ]),
        /* Block-level at full width. */
        rule({ width: 'full' }, { display: 'flex', inlineSize: '100%' }),
        /* A control is not printed. */
        rule({ print: true }, { display: 'none' }),
      ]),
      on('button', [
        /* `all: unset` first, so the browser's own button styling is gone
         before anything below lands. At rest, an edge and no fill, as
         `outlined` is on every axis. A container that has already sized its own row
         sets `size` and `padding-inline`: a crumb is 28px, between `sm` at 32
         and nothing, so a button slotted into one stepped the whole trail. */
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          position: 'relative',
          alignItems: 'center',
          backgroundColor: hook.backgroundColor('transparent'),
          blockSize: hook.size,
          border: [token('border-thin'), 'solid', hook.borderColor],
          boxSizing: 'border-box',
          color: hook.foregroundColor(own.buttonInk),
          display: 'inline-flex',
          fontFamily: token('font-sans'),
          fontSize: token('text-control'),
          fontWeight: token('weight-medium'),
          gap: hook.gap,
          inlineSize: '100%',
          justifyContent: 'center',
          letterSpacing: token('tracking-normal'),
          lineHeight: token('leading-tight'),
          paddingInline: hook.paddingInline,
          textDecoration: 'none',
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['border-color', token('duration-feedback'), token('easing-feedback')],
            ['box-shadow', token('duration-feedback'), token('easing-feedback')],
            ['color', token('duration-feedback'), token('easing-feedback')],
            ['scale', token('duration-slow'), token('easing-spring')],
          ),
          whiteSpace: 'nowrap',
        }),
        /* A phone resolves a share against the room its parent has, where the web's
         button resolves it against the host's own fit, and a row grows an item to
         that room too, so a button in a row that scrolls stood as wide as the frame.
         The host stacks, and the button stretches to whatever width the host has. */
        native([rule({ inlineSize: 'auto', minInlineSize: 0 })]),
        /* A corner apiece, so a group can flatten the ones it needs to. `start`
         and `end` name the two inline sides, which is all a row of buttons
         needs: the first keeps its leading corners and the last its trailing
         ones. */
        rule({
          borderEndEndRadius: first(hook.radiusEndEnd, hook.radiusEnd, hook.radius),
          borderEndStartRadius: first(hook.radiusEndStart, hook.radiusStart, hook.radius),
          borderStartEndRadius: first(hook.radiusStartEnd, hook.radiusEnd, hook.radius),
          borderStartStartRadius: first(hook.radiusStartStart, hook.radiusStart, hook.radius),
        }),
        /* Hover deepens the wash. */
        rule(
          { formDisabled: false, interaction: ['hover', 'active'] },
          {
            backgroundColor: first(
              hook.backgroundColorHover,
              hook.backgroundColor,
              mix(own.buttonTone, 12, 'transparent'),
            ),
          },
        ),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: token('size-focus-offset'),
          },
        ),
        rule(
          { emphasis: 'solid' },
          {
            backgroundColor: hook.backgroundColor(own.buttonFill),
            borderColor: 'transparent',
            color: hook.foregroundColor(own.buttonOnTone),
          },
        ),
        rule(
          {
            formDisabled: false,
            emphasis: 'solid',
            interaction: ['hover', 'active'],
          },
          {
            backgroundColor: first(
              hook.backgroundColorHover,
              hook.backgroundColor,
              own.buttonFillHover,
            ),
            borderColor: 'transparent',
          },
        ),
        /* A wash with no line, for a button that reads as colored without
         reading as the one thing to press.

         **A label on a wash of its own tone is deepened**, here and wherever
         else one is: `button-ink`, 78% of the tone mixed toward the
         foreground. A theme the engine derives solves each tone to clear the
         target on the page with nothing to spare, so any wash of the tone
         under it takes it below. Measured in Chromium on October 10, 2026,
         across the shipped theme and 34 the engine derives, the bare tone
         read as low as 4.04:1 on the resting `outlined` wash, 3.66:1 on its
         hover, and 3.92:1 on a `ghost` hover. At 78% every pair clears its
         target in every theme measured but a #4a4a4a dark page. The `ghost`
         label at rest keeps the bare tone, which stands on the page alone
         and clears it there.

         Toward the foreground, because the foreground turns over with the
         mode and a fixed step of the tone does not. */
        rule(
          { emphasis: 'subtle' },
          {
            backgroundColor: web(
              hook.backgroundColor(
                scheme(
                  mix(own.buttonTone, 14, 'transparent'),
                  fn(
                    'color-mix',
                    ['in', 'oklab'],
                    [own.buttonTone, own.buttonSubtleDark('14%')],
                    'transparent',
                  ),
                ),
              ),
            ),
            /* **In dark a status tone's wash is 22%, hover 30%, and press 38%.** A status
             ink is darker than the white foreground, so at neutral's 14% the danger
             wash measured 1.13:1 on the black page beside neutral's 1.35. */
            borderColor: 'transparent',
            color: hook.foregroundColor(own.buttonInk),
          },
        ),
        native([
          rule(
            { emphasis: 'subtle' },
            { backgroundColor: hook.backgroundColor(mix(own.buttonTone, 14, 'transparent')) },
          ),
        ]),
        rule(
          {
            formDisabled: false,
            emphasis: 'subtle',
            interaction: ['hover', 'active'],
          },
          {
            backgroundColor: web(
              first(
                hook.backgroundColorHover,
                hook.backgroundColor,
                scheme(
                  mix(own.buttonTone, 22, 'transparent'),
                  fn(
                    'color-mix',
                    ['in', 'oklab'],
                    [own.buttonTone, sum(own.buttonSubtleDark('14%'), '8%')],
                    'transparent',
                  ),
                ),
              ),
            ),
            borderColor: 'transparent',
          },
        ),
        native([
          rule(
            {
              formDisabled: false,
              emphasis: 'subtle',
              interaction: ['hover', 'active'],
            },
            {
              backgroundColor: first(
                hook.backgroundColorHover,
                hook.backgroundColor,
                mix(own.buttonTone, 22, 'transparent'),
              ),
            },
          ),
        ]),
        rule(
          { emphasis: 'ghost' },
          {
            backgroundColor: hook.backgroundColor('transparent'),
            borderColor: 'transparent',
            color: hook.foregroundColor(own.buttonTone),
          },
        ),
        /* A wash of the tone. A fixed sunken surface was a 1.39 step darker
         than a raised dialog panel in dark mode, which reads as a hole. */
        rule(
          {
            formDisabled: false,
            emphasis: 'ghost',
            interaction: ['hover', 'active'],
          },
          {
            /* 12% in dark, as a row's hover is: at 8% a danger ghost measured 1.065:1 on a
             black page. */
            backgroundColor: first(
              hook.backgroundColorHover,
              hook.backgroundColor,
              scheme(mix(own.buttonTone, 8, 'transparent'), mix(own.buttonTone, 12, 'transparent')),
            ),
            borderColor: 'transparent',
            color: hook.foregroundColor(own.buttonInk),
          },
        ),
        /* A press, one step past each hover. After the hovers, since a press
         happens under the pointer. **16% in light and 20% in dark**, where 16% stood
         1.13:1 from the 12% hover. **On glass or clear none of it**: the wash
         keeps `material-inner-press-ink` of itself, all of it elsewhere and
         none there, where the glass press below takes its place. */
        rule(
          { active: true, formDisabled: false },
          { backgroundColor: web(hook.backgroundColor(inkPress)) },
        ),
        native([
          rule(
            { active: true, formDisabled: false },
            { backgroundColor: hook.backgroundColor(press) },
          ),
        ]),
        rule(
          { active: true, emphasis: 'solid', formDisabled: false },
          { backgroundColor: hook.backgroundColor(own.buttonFillPress) },
        ),
        rule(
          { active: true, emphasis: 'subtle', formDisabled: false },
          {
            backgroundColor: web(
              hook.backgroundColor(
                fn(
                  'color-mix',
                  ['in', 'oklab'],
                  [
                    scheme(
                      mix(own.buttonTone, 30, 'transparent'),
                      fn(
                        'color-mix',
                        ['in', 'oklab'],
                        [own.buttonTone, sum(own.buttonSubtleDark('14%'), '16%')],
                        'transparent',
                      ),
                    ),
                    token('material-inner-press-ink'),
                  ],
                  'transparent',
                ),
              ),
            ),
          },
        ),
        native([
          rule(
            { active: true, emphasis: 'subtle', formDisabled: false },
            { backgroundColor: hook.backgroundColor(mix(own.buttonTone, 30, 'transparent')) },
          ),
        ]),
        rule(
          { active: true, emphasis: 'ghost', formDisabled: false },
          { backgroundColor: web(hook.backgroundColor(inkPress)) },
        ),
        native([
          rule(
            { active: true, emphasis: 'ghost', formDisabled: false },
            { backgroundColor: hook.backgroundColor(press) },
          ),
        ]),
        /* **On glass or clear, the press of glass**: a white wash over the
         ground and a swell, where its own ink wash would darken a control on
         a surface that brightens. `material-inner-press-*` carry them there and
         nothing elsewhere. A solid Button keeps its fill's press. Decided by
         the owner on December 9, 2026. */
        rule(
          { active: true, emphasis: { not: 'solid' }, formDisabled: false },
          {
            boxShadow: token('material-inner-press-wash'),
            scale: token('material-inner-press-scale'),
          },
        ),
        /* `:disabled` on the host, which a form's disabled fieldset sets too.

         **Drawn by its color rather than faded whole.** At `opacity-disabled` the
         label faded with its fill, so a disabled danger Button measured 2.97:1 in
         light and a primary one on a brand fill in dark less again. The label takes
         `foreground-muted`, and a filled emphasis gives up its tone for the hover
         wash, the pair the muted ink is solved against. An outlined Button keeps
         its edge and a ghost its lack of one, so each still reads as the control
         it is. Last, so it wins over every emphasis and tone. */
        rule(
          { formDisabled: true },
          { color: token('color-foreground-muted'), web: { cursor: 'not-allowed' } },
        ),
        rule(
          { emphasis: ['solid', 'subtle'], formDisabled: true },
          { backgroundColor: token('color-hover'), borderColor: 'transparent' },
        ),
        /* **Pending: the words stay where they are, unseen, and a ring turns
         over them**, so the button keeps its width and nothing beside it
         moves. The ring is the `spinner` part, drawn only while pending. The
         cursor says the press is held. */
        rule({ pending: true }, { web: { cursor: 'progress' } }),
      ]),
      /* **The letters at the middle, in any font.** The line box is centered
       and the letters sit in it where the font's ascent and descent put
       them: in Source Sans 3, 1.3px high in a 40px button. Trimmed to the
       capitals and the baseline, with equal padding for the descenders, the
       box is the letters. The slot is a box so the trim has something to
       apply to. The icons stay their own flex items in `start` and `end`.
       Only where the trim is supported, the padding being only a taller line
       without it. */
      on({ region: 'default' }, [
        web([
          rule(
            { supports: '(text-box: trim-both cap alphabetic)' },
            {
              display: 'block',
              paddingBlock: token('space-2xs'),
              textBox: 'trim-both cap alphabetic',
            },
          ),
          /* A label longer than the button cuts at the end, so the button stays
           inside a narrow column. */
          /* The end of the label's own direction, since the slot takes `dir="auto"`, and
           aligned as the button is. */
          rule({
            display: 'block',
            minInlineSize: 0,
            overflow: 'hidden',
            textAlign: 'match-parent',
            textOverflow: 'ellipsis',
          }),
        ]),
      ]),
      /* Icons scale with the label, so a large button does not draw a small
       glyph beside big text. An icon reads `--icon-size`, and a phone stops
       it growing at the largest standard text size. */
      on({ region: '*', slotted: 'helix-icon' }, [
        /* Rounded down to an even pixel on the web, so a glyph's strokes land on whole pixels. */
        web([rule({ '--icon-size': fn('round', 'down', '1.15em', '2px') })]),
        native([rule({ '--icon-size': '1.15em' })]),
      ]),
      on({ region: '*' }, [rule({ pending: true }, { visibility: 'hidden' })]),
      on('spinner', [
        rule({
          animation: ['helix-button-turn', hook.spinnerDuration, 'linear', 'infinite'],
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
        /* Slowed, as Loader does: a ring that holds still reads as broken. The
         crawl is a fixed rate. The base layer sets every duration token to
         0.01ms under the preference, so a rate scaled from one turned the
         ring about eight thousand times a second. */
        rule({ reducedMotion: true }, { animationDuration: own.buttonCrawl }),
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
      keyframes('helix-button-turn', { to: { rotate: '1turn' } }),
      /* **Forced colors keep the emphasis.** Every fill turns Canvas and every edge the
       text color, so the four were one box. A solid button takes the system's button
       colors reversed and opts out of forcing, a ghost loses its edge, and the two
       between keep the box. GrayText is the disabled state, drawn whole. The
       `[data-button]` recipe says the same. */
      on('button', [
        web([
          rule(
            [
              { emphasis: 'solid', forcedColors: true },
              { emphasis: 'solid', forcedColors: true, formDisabled: false, hover: true },
              { active: true, emphasis: 'solid', forcedColors: true, formDisabled: false },
            ],
            {
              backgroundColor: 'ButtonText',
              borderColor: 'ButtonText',
              color: 'ButtonFace',
              forcedColorAdjust: 'none',
            },
          ),
          /* **The ring in the system's own focus color**, since opting out of
           adjustment took its outline with it: the solid button's ring stayed
           the token's ink while the outlined one's became `Highlight` (round 18). */
          rule(
            { emphasis: 'solid', focusVisible: true, forcedColors: true },
            { outlineColor: 'Highlight' },
          ),
          rule(
            { forcedColors: true, formDisabled: true },
            {
              borderColor: 'GrayText',
              color: 'GrayText',
              opacity: 1,
            },
          ),
          rule(
            { emphasis: 'solid', forcedColors: true, formDisabled: true },
            {
              backgroundColor: 'GrayText',
              borderColor: 'GrayText',
              color: 'ButtonFace',
            },
          ),
          rule(
            [
              { emphasis: 'ghost', forcedColors: true },
              { emphasis: 'ghost', forcedColors: true, formDisabled: false, hover: true },
            ],
            { borderColor: 'Canvas' },
          ),
        ]),
      ]),
    ]
  },
)
