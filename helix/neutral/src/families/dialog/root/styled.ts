import dialogDismiss from '../../../fragments/dialog-dismiss.js'
import glassPress from '../../../fragments/glass-press.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  fn,
  inherited,
  list,
  mix,
  native,
  product,
  safeArea,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Dialog's styled tier.
 *
 * **The panel is the floating surface**, as wide as `size` says and never
 * wider or taller than the window less a margin. **Where its content is
 * longer, the body scrolls** between the title and the actions. The scrim is
 * the layer's backdrop. `glass`, `clear` and `frosted` are the translucent
 * grounds over the theme's blur.
 *
 * **It rises as it fades in, and falls as it fades out**. **Below a window of
 * 30rem it is a sheet**, pinned to the window's bottom edge, its last row
 * clear of the home indicator. A press on the scrim that the dialog keeps
 * open swells it and settles it.
 *
 * **The close control sits in the corner by the title**, out of the flow
 * and centered on the title's first line, and the title keeps room for it.
 * `text-align="center"` centers the mark, the title, the words and the
 * actions together. Print leaves the dialog out, and is the web's.
 */
export default styles(
  root,
  {
    prefix: 'dialog',
    hooks: ({ own }) => ({
      backdrop: null,
      backgroundColor: null,
      borderColor: token('color-border-floating'),
      borderWidth: token('border-floating'),
      color: token('color-foreground'),
      iconSize: product(token('size-icon-lg'), 2),
      inlineSize: '28rem',
      padding: own.dialogInset,
      radius: token('radii-floating'),
      rise: token('space-lg'),
      scrim: own.dialogScrim,
      shadow: token('shadow-floating'),
    }),
    own: {
      dialogBorder: null,
      dialogGround: null,
      dialogInset: null,
      dialogMd: null,
      dialogRaised: null,
      dialogScrim: null,
      dialogSurface: null,
      dialogWidth: null,
    },
    props: {
      material: oneOf(['clear', 'frosted', 'glass']),
      size: oneOf(['sm', 'md', 'lg', 'full']),
      textAlign: oneOf(['center', 'start']),
    },
    stylesheet: 'dialog/root/dialog-root.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule, variants }) => {
    const padding = hook.padding
    const focusRoom = sum(token('size-focus-ring'), token('size-focus-offset'))
    const rise = hook.rise
    const move = token('duration-normal')
    const step = rule({
      /* The panel is the ground an elevated Card inside stands on, so the Card's lift
         inside another card, the white of the overlay rung in light, stops here: on this
         white panel it drew white on white. */
      '--_card-nest': 'initial',
      /* A panel opened from inside takes `surface-overlay` too, a step above the dialog
         in dark, where a shadow does not show. In light the shadow separates them. */
      '--helix-color-surface-overlay': scheme(
        own.dialogGround,
        mix(token('color-foreground'), 12, own.dialogGround),
      ),
      /* A panel in the content reads `surface-raised`, which in dark is the dialog's own
         fill. **The rungs inside step by 3%, 9%, and 12% of the ink**, as Popover's do, so
         an elevated card, which takes the overlay rung, reads #343434 above a filled one at
         #2b2b2b, 1.13:1. */
      '--helix-color-surface-raised': scheme(
        own.dialogRaised,
        mix(token('color-foreground'), 9, own.dialogGround),
      ),
      /* A Card in the content reads `surface`, darker than the dialog's fill in dark, a
         hole: inside, the token sits a step above the dialog. */
      '--helix-color-surface': scheme(
        own.dialogSurface,
        mix(token('color-foreground'), 3, own.dialogGround),
      ),
      /* **And a line inside sits the step above the panel that it sits above the page.**
         12% of the foreground over the panel measures 1.33 against it and 1.25 against a
         card. Light keeps its own. */
      '--helix-color-border': scheme(
        own.dialogBorder,
        mix(token('color-foreground'), 12, own.dialogGround),
      ),
      /* Nothing inside is rounder than the panel (the owner, November 3, 2026). */
      '--helix-radii-md': fn('min', own.dialogMd, hook.radius),
    })
    /* The way in decelerates, coming to rest, and the way out accelerates, as Toast
       leaves: the transition a change runs is the one on the state it arrives at.
       WebKit has no `overlay` transition and closes it at once, left as its limit. */
    const leaving = list(
      ['opacity', move, token('easing-accelerate')],
      ['translate', move, token('easing-accelerate')],
      ['display', move, 'allow-discrete'],
      ['overlay', move, 'allow-discrete'],
    )
    const arriving = list(
      ['opacity', move, token('easing-standard')],
      ['translate', move, token('easing-decelerate')],
      ['display', move, 'allow-discrete'],
      ['overlay', move, 'allow-discrete'],
    )
    /* A sheet travels its whole height, so it comes in at the slow step. */
    const slow = token('duration-slow')
    const rising = list(
      ['opacity', move, token('easing-standard')],
      ['translate', slow, token('easing-decelerate')],
      ['display', slow, 'allow-discrete'],
      ['overlay', slow, 'allow-discrete'],
    )
    /* Under reduced motion the panel and the scrim fade, and nothing rises. */
    const fade = token('duration-fade')
    const fading = list(
      ['opacity', fade, token('easing-standard')],
      ['display', fade, 'allow-discrete'],
      ['overlay', fade, 'allow-discrete'],
    )
    return [
      include(glassPress),
      /* The host draws nothing, and holds the scrim's tint for the backdrop to read. */
      on('host', [
        rule({
          display: 'contents',
          own: {
            dialogGround: hook.backgroundColor(token('color-surface-overlay')),
            dialogScrim: token('color-overlay'),
            /* The page's own rungs, read here for the panel to restate in light. */
            dialogRaised: token('color-surface-raised'),
            dialogSurface: token('color-surface'),
            dialogBorder: token('color-border'),
            dialogMd: token('radii-md'),
            /* **The inset follows the density**, 1.5 control insets: 18, 24 and 36. */
            dialogInset: product(token('space-control'), 1.5),
          },
        }),
        /* **Opened over another modal surface, the panel stands a step above it in
           dark**: two panels at one fill read as one shape. The scrim parts them in light. */
        rule(
          { stacked: true },
          {
            own: {
              dialogGround: hook.backgroundColor(
                scheme(
                  token('color-surface-overlay'),
                  mix(token('color-foreground'), 8, token('color-surface-overlay')),
                ),
              ),
            },
          },
        ),
        rule({ print: true }, { display: 'none' }),
      ]),
      on('surface', [
        step,
        rule({
          own: { dialogWidth: hook.inlineSize },
          backgroundColor: own.dialogGround,
          border: [hook.borderWidth, 'solid', hook.borderColor],
          borderRadius: hook.radius,
          boxShadow: hook.shadow,
          boxSizing: 'border-box',
          color: hook.color,
          display: 'flex',
          flexDirection: 'column',
          /* The gap follows the density with the inset, the control inset. */
          gap: token('space-control'),
          inlineSize: fn('min', own.dialogWidth, difference('100vw', token('space-xl'))),
          maxBlockSize: difference('100dvh', token('space-xl')),
          padding,
        }),
        /* Whole, only where the title and the actions alone outgrow the window.
           A phone's panel holds still, or the body has no height to give up. */
        web([rule({ overflowY: 'auto' })]),
      ]),
      /* **The body gives up its height first** and scrolls, and the actions stay. */
      on('body', [
        rule({
          display: 'flex',
          flexDirection: 'column',
          flexShrink: 1,
          gap: token('space-control'),
          minBlockSize: 0,
          overflowY: 'auto',
        }),
        /* Room for a focus ring the scroller would clip, given back outside it. */
        web([rule({ margin: product(focusRoom, '-1'), padding: focusRoom })]),
      ]),
      /* Written out: a closed dialog is not drawn, as the UA's sheet has it, which the
         `display` above takes away. The vocabulary names no dialog's own `open`. */
      on({ part: 'surface', selector: '[part="surface"]:not([open])' }, [
        web([rule({ display: 'none' })]),
      ]),
      on('surface', [
        variants('size', {
          sm: { own: { dialogWidth: '22rem' } },
          md: { own: { dialogWidth: '28rem' } },
          lg: { own: { dialogWidth: '44rem' } },
          full: { own: { dialogWidth: '100vw' } },
        }),
        /* No ring on the panel itself. */
        rule({ outline: 'none' }),
      ]),
      on({ backdrop: 'surface' }, [rule({ backgroundColor: hook.scrim })]),
      on({ region: 'header', slotted: '*' }, [
        rule({
          color: token('color-foreground'),
          fontFamily: token('font-sans'),
          fontSize: token('text-xl'),
          fontWeight: token('weight-semibold'),
          letterSpacing: token('tracking-tight'),
          margin: token('space-none'),
          flexShrink: 0,
        }),
        /* **`tight`, rounded to a whole pixel** on the web, so the rows below start on
           one: 1.2 of the title's size is 28.8. A phone takes the leading as it is. */
        web([rule({ lineHeight: fn('round', product('1em', token('leading-tight')), '1px') })]),
        native([rule({ lineHeight: token('leading-tight') })]),
      ]),
      on({ region: 'footer', slotted: '*' }, [
        rule({
          display: 'flex',
          flexShrink: 0,
          gap: token('space-xs'),
          justifyContent: 'flex-end',
        }),
      ]),
      /* It arrives and it leaves, rising as it fades in. */
      on('surface', [
        rule({
          opacity: 0,
          transition: leaving,
          translate: [0, rise],
        }),
        /* A sheet below a phone's width, pinned to the window's bottom edge. */
        rule(
          { window: { below: '30rem' } },
          {
            marginBlockEnd: token('space-none'),
            marginBlockStart: 'auto',
            inlineSize: '100vw',
            maxInlineSize: '100vw',
            maxBlockSize: difference('100dvh', token('space-3xl')),
            borderStartStartRadius: token('radii-floating'),
            borderStartEndRadius: token('radii-floating'),
            borderEndStartRadius: token('radii-none'),
            borderEndEndRadius: token('radii-none'),
            /* Its last row clear of the home indicator. */
            paddingBlockEnd: sum(padding, safeArea('bottom')),
            translate: [0, '100%'],
          },
        ),
        rule({ open: true }, { opacity: 1, transition: arriving, translate: [0, 0] }),
        rule({ open: true, window: { below: '30rem' } }, { transition: rising }),
        rule({ startingStyle: true, open: true }, { opacity: 0, translate: [0, rise] }),
        rule(
          { startingStyle: true, open: true, window: { below: '30rem' } },
          { translate: [0, '100%'] },
        ),
        /* Saying no, by moving. */
        rule(
          { part: { 'data-refused': true } },
          { animation: ['helix-dialog-refuse', move, token('easing-emphasized')] },
        ),
        rule({ reducedMotion: true }, { transition: fading, translate: [0, 0] }),
        rule({ open: true, reducedMotion: true }, { transition: fading, translate: [0, 0] }),
        rule({ startingStyle: true, open: true, reducedMotion: true }, { translate: [0, 0] }),
        rule({ part: { 'data-refused': true }, reducedMotion: true }, { animation: 'none' }),
        web([rule({ supports: 'not (overlay: auto)' }, { transitionBehavior: 'normal' })]),
      ]),
      /* **The scrim leaves on the panel's curve**: on `standard` it was 88% gone
         while the panel was 37% gone. It arrives on the panel's opacity curve. */
      on({ backdrop: 'surface' }, [
        rule({
          opacity: 0,
          transition: list(
            ['opacity', move, token('easing-accelerate')],
            ['display', move, 'allow-discrete'],
            ['overlay', move, 'allow-discrete'],
          ),
        }),
        rule(
          { open: true },
          {
            opacity: 1,
            transition: list(
              ['opacity', move, token('easing-standard')],
              ['display', move, 'allow-discrete'],
              ['overlay', move, 'allow-discrete'],
            ),
          },
        ),
        rule({ startingStyle: true, open: true }, { opacity: 0 }),
        rule({ reducedMotion: true }, { transition: fading }),
        rule({ open: true, reducedMotion: true }, { transition: fading }),
        /* Where `overlay` cannot be transitioned, as in WebKit, a closing
           panel leaves the top layer at once while `display` holds it for the
           fade, and a fixed panel out of the top layer is placed against the
           nearest ancestor with a filter or a transform, so it closes at once. */
        web([
          rule({ supports: 'not (overlay: auto)' }, { transitionBehavior: 'normal' }),
          rule({ open: true, supports: 'not (overlay: auto)' }, { transitionBehavior: 'normal' }),
        ]),
      ]),
      keyframes('helix-dialog-refuse', { '50%': { scale: 1.02 } }),
      /* The mark above the title, for a dialog that warns. */
      on({ region: 'icon', slotted: '*' }, [
        rule({
          blockSize: hook.iconSize,
          display: 'block',
          flexShrink: 0,
          inlineSize: hook.iconSize,
        }),
      ]),
      /* Centered on the panel, and the actions and the mark with it. */
      on('surface', [rule({ textAlign: 'center' }, { textAlign: 'center' })]),
      on({ region: 'footer', slotted: '*' }, [
        rule({ textAlign: 'center' }, { justifyContent: 'center' }),
      ]),
      on({ region: 'icon', slotted: '*' }, [
        rule({ textAlign: 'center' }, { marginInline: 'auto' }),
      ]),
      include(dialogDismiss),
      /* Room for it at the end of the title, so a long title wraps before it. */
      on({ region: 'header', slotted: '*' }, [
        rule(
          { dismissible: true },
          { paddingInlineEnd: sum(token('size-control-tight'), token('space-xs')) },
        ),
      ]),
      on('surface', [
        /* `glass` is the one glass coverage, `material-panel`, as every glass panel
           draws it, and `clear` the most see-through, over a photo or a video. **The
           filter lifts the page back from under the scrim in light**, by
           `material-scrim-lift`: 240 on average over a white page, from 218. */
        rule(
          { material: ['glass', 'clear'] },
          {
            backdropFilter: hook.backdrop([
              token('material-backdrop'),
              fn('brightness', inherited('helix-material-scrim-lift')),
            ]),
            backgroundColor: hook.backgroundColor(token('material-panel')),
          },
        ),
        variants('material', {
          frosted: {
            backdropFilter: hook.backdrop(fn('blur', token('material-blur-lg'))),
            backgroundColor: hook.backgroundColor(token('material-translucent-strong')),
          },
        }),
      ]),
      /* **Glass opened inside the panel steps off it in dark**, as a solid panel opened
         inside does: the glass inside takes the overlay rung this panel restates, at the
         one glass coverage. In light that rung is white here as on the page, so the glass
         is unchanged. On the children, since the panel's own glass reads the page's. */
      on({ part: 'surface', selector: '[part="surface"] > *' }, [
        web([
          rule({
            '--helix-material-panel': fn(
              'color-mix',
              'in oklab',
              [
                token('color-surface-overlay'),
                fn('min', '100%', product(token('material-glass-opacity'), '100%')),
              ],
              'transparent',
            ),
          }),
        ]),
      ]),
    ]
  },
)
