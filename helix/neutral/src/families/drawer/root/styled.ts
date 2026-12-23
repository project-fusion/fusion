import drawerDismiss from '../../../fragments/drawer-dismiss.js'
import drawerPlacement from '../../../fragments/drawer-placement.js'
import glassPress from '../../../fragments/glass-press.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  first,
  fn,
  inherited,
  list,
  measured,
  mix,
  native,
  product,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Drawer's styled tier.
 *
 * **The panel is the floating surface along an edge**, as long as the
 * window and as wide as `--drawer-size` across it, square where it meets
 * the window. The scrim is the layer's backdrop, and `glass`, `clear` and
 * `frosted` are the translucent grounds over the theme's blur.
 *
 * **It slides in from past its edge and back out**, and follows the finger
 * while a drag moves it, where the web writes the snap point it rests at as
 * `--drawer-swipe-x` and `--drawer-swipe-y`, and fades the scrim by
 * `--drawer-drag-progress`. The content between header and footer scrolls.
 * **Its first and last rows keep clear of the window's safe area**.
 *
 * **The close control sits in the corner by the title**, out of the flow,
 * and the title keeps room for it. Print leaves the drawer out, and is the
 * web's.
 */
export default styles(
  root,
  {
    prefix: 'drawer',
    hooks: ({ own }) => ({
      backdrop: null,
      backgroundColor: null,
      borderColor: token('color-border-floating'),
      borderWidth: token('border-floating'),
      padding: null,
      paddingBlockStart: null,
      radius: token('radii-floating'),
      scrim: own.drawerScrim,
      shadow: token('shadow-floating'),
      size: '20rem',
      swipeX: 0,
      swipeY: 0,
    }),
    own: {
      drawerAway: null,
      drawerBorder: null,
      drawerGround: null,
      drawerInset: null,
      drawerInsetTop: null,
      drawerLead: null,
      drawerMd: null,
      drawerRaised: null,
      drawerScrim: null,
      drawerSize: null,
      drawerSurface: null,
      drawerTrail: null,
    },
    props: { material: oneOf(['clear', 'frosted', 'glass']) },
    stylesheet: 'drawer/root/drawer-root.generated.css',
  },
  ({ hook, include, on, own, rule }) => {
    const move = token('duration-normal')
    const padding = hook.padding(own.drawerInset)
    const paddingTop = first(hook.paddingBlockStart, hook.padding, own.drawerInsetTop)
    /* The rungs a panel restates inside it in dark, as Dialog's do: the Card's lift
       inside a card stops at the panel, a panel opened from inside stands above it, the
       rungs step by 3%, 9%, and 12% of the ink, a line sits the step above the panel that
       it sits above the page, and nothing inside is rounder than the panel. */
    const step = rule({
      '--_card-nest': 'initial',
      '--helix-color-surface-overlay': scheme(
        own.drawerGround,
        mix(token('color-foreground'), 12, own.drawerGround),
      ),
      '--helix-color-surface-raised': scheme(
        own.drawerRaised,
        mix(token('color-foreground'), 9, own.drawerGround),
      ),
      '--helix-color-surface': scheme(
        own.drawerSurface,
        mix(token('color-foreground'), 3, own.drawerGround),
      ),
      '--helix-color-border': scheme(
        own.drawerBorder,
        mix(token('color-foreground'), 12, own.drawerGround),
      ),
      '--helix-radii-md': fn('min', own.drawerMd, hook.radius(token('radii-sm'))),
    })
    /* Written out: a modal panel, the one with a scrim, under glass or clear. */
    const modal =
      ':host([material="glass"]) [part="panel"]:modal, :host([material="clear"]) [part="panel"]:modal'
    /* Under reduced motion the panel and the scrim fade over `duration-fade`. */
    const fade = token('duration-fade')
    const fading = list(
      ['opacity', fade, token('easing-standard')],
      ['display', fade, 'allow-discrete'],
      ['overlay', fade, 'allow-discrete'],
    )
    return [
      include(glassPress),
      /* The host draws nothing, and holds the panel's size and the scrim's tint. */
      on('host', [
        rule({ own: { drawerSize: hook.size }, display: 'contents' }),
        /* **A released panel goes back on the spring**, over at most the slow step, and
           off the edge at the speed it was let go. Its script reads these. */
        web([
          rule({
            '--drawer-release-duration': token('duration-slow'),
            '--drawer-release-easing': token('easing-spring'),
          }),
        ]),
        rule({
          own: {
            drawerGround: hook.backgroundColor(token('color-surface-overlay')),
            drawerScrim: token('color-overlay'),
            /* The page's own rungs, read here for the panel to restate in light. */
            drawerRaised: token('color-surface-raised'),
            drawerSurface: token('color-surface'),
            drawerBorder: token('color-border'),
            drawerMd: token('radii-md'),
            /* **The inset follows the region's density**, as Dialog's does, 24 at `md`.
             **Above the title it is that and a fixed `lg` more**, 42, 48 and 60. */
            drawerInset: product(token('space-control'), 1.5),
            drawerInsetTop: sum(own.drawerInset, token('space-lg')),
          },
        }),
        rule({ print: true }, { display: 'none' }),
      ]),
      /* The scrim fades in as the panel slides, and **leaves on the panel's curve**, as
         Dialog's does. WebKit has no `overlay` transition and closes it at once. */
      on({ backdrop: 'panel' }, [
        rule({
          backgroundColor: hook.scrim,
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
        web([
          rule({ supports: 'not (overlay: auto)' }, { transitionBehavior: 'normal' }),
          rule({ open: true, supports: 'not (overlay: auto)' }, { transitionBehavior: 'normal' }),
          /* **The scrim fades with the drag**, from whole at the smallest snap
             point to gone off the edge. A `::backdrop` takes custom properties
             from its dialog. */
          rule([{ dragging: true }, { dragging: true, open: true }], {
            opacity: difference(1, measured('drawer-drag-progress', 0)),
            transition: 'none',
          }),
        ]),
      ]),
      on('panel', [
        step,
        rule({
          borderRadius: hook.radius,
          margin: token('space-none'),
          border: 'none',
          maxInlineSize: 'none',
          maxBlockSize: 'none',
          inset: web('auto'),
          inlineSize: 'auto',
          blockSize: 'auto',
          backgroundColor: own.drawerGround,
          padding,
          paddingBlockStart: own.drawerLead(paddingTop),
          paddingBlockEnd: own.drawerTrail(padding),
          display: 'flex',
          flexDirection: 'column',
          outline: 'none',
          position: web('fixed'),
          transform: own.drawerAway,
          /* Out on the accelerating curve, and in on the decelerating one below, as
             Dialog's note gives. */
          transition: list(
            ['transform', move, token('easing-accelerate')],
            ['display', move, 'allow-discrete'],
            ['overlay', move, 'allow-discrete'],
          ),
          zIndex: web(token('layer-overlay')),
        }),
      ]),
      /* Written out: a closed drawer is not drawn, as the UA's sheet has it, and the
         `display` transition holds it until the slide out has finished. */
      on({ part: 'panel', selector: '[part="panel"]:not([open])' }, [
        web([rule({ display: 'none' }), rule({ reducedMotion: true }, { opacity: 0 })]),
      ]),
      on('panel', [
        rule(
          { material: ['glass', 'clear'] },
          {
            /* **The one glass coverage**, `material-panel`, as every glass panel draws
               it, by the owner's decision of November 3, 2026, and `clear` with it. */
            backdropFilter: hook.backdrop(token('material-backdrop')),
            backgroundColor: hook.backgroundColor(token('material-panel')),
          },
        ),
        rule(
          { material: 'frosted' },
          {
            backdropFilter: hook.backdrop(fn('blur', token('material-blur-lg'))),
            backgroundColor: hook.backgroundColor(token('material-translucent-strong')),
          },
        ),
      ]),
      include(drawerPlacement),
      on('panel', [
        /* Home, less however far a swipe or a snap point has moved it toward
           its edge, which is nothing at rest. */
        rule(
          { open: true },
          {
            border: [hook.borderWidth, 'solid', hook.borderColor],
            boxShadow: hook.shadow,
            transform: fn('translate', hook.swipeX, hook.swipeY),
            transition: list(
              ['transform', move, token('easing-decelerate')],
              ['display', move, 'allow-discrete'],
              ['overlay', move, 'allow-discrete'],
            ),
          },
        ),
        /* **An edge only where it meets the page**, as the corners are square only
           where it meets the window: a line along the window's own edge shows nothing. */
        rule(
          [
            { open: true, placement: false },
            { open: true, placement: 'end' },
          ],
          { borderBlockWidth: 0, borderInlineEndWidth: 0 },
        ),
        rule(
          { open: true, placement: 'start' },
          { borderBlockWidth: 0, borderInlineStartWidth: 0 },
        ),
        rule({ open: true, placement: 'bottom' }, { borderBlockEndWidth: 0, borderInlineWidth: 0 }),
        rule({ open: true, placement: 'top' }, { borderBlockStartWidth: 0, borderInlineWidth: 0 }),
      ]),
      /* A modal drawer's glass lifts the page back from under its scrim in light, as a
         glass Dialog's does. `:modal`, since only a modal panel has the scrim. */
      on({ part: 'panel', selector: modal }, [
        web([
          rule({
            backdropFilter: hook.backdrop([
              token('material-backdrop'),
              fn('brightness', inherited('helix-material-scrim-lift')),
            ]),
          }),
        ]),
      ]),
      /* Glass opened inside the drawer steps off it in dark. See Dialog's note. */
      on({ part: 'panel', selector: '[part="panel"] > *' }, [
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
      /* **The content region keeps its own vertical scrolling**, and gives up only the
         pan across the drag, while the drawer marks it for the drag. */
      on({ part: 'content', selector: '[part="content"]:not([data-drags])' }, [
        web([rule({ touchAction: 'pan-y' })]),
      ]),
      on('panel', [
        /* **At its snap point from the first move until the release lands**, with no
           transition, after the open rule it has to beat. A phone moves it itself. */
        web([
          rule([{ dragging: true }, { dragging: true, open: true }], {
            transform: fn('translate', hook.swipeX, hook.swipeY),
            transition: 'none',
            userSelect: 'none',
          }),
        ]),
        /* **Under reduced motion the panel fades in place and does not slide**, and
           a finger still moves it through the script's `translate`. */
        rule(
          { reducedMotion: true },
          { transform: fn('translate', hook.swipeX, hook.swipeY), transition: fading },
        ),
        rule(
          { open: true, reducedMotion: true },
          { transform: fn('translate', hook.swipeX, hook.swipeY), transition: fading },
        ),
        rule(
          { startingStyle: true, open: true, reducedMotion: true },
          { opacity: 0, transform: 'none' },
        ),
        /* The slide in starts from past the edge. */
        rule({ startingStyle: true, open: true }, { transform: own.drawerAway }),
        web([rule({ supports: 'not (overlay: auto)' }, { transitionBehavior: 'normal' })]),
      ]),
      on('header', [rule({ flex: '0 0 auto' })]),
      /* The title, whatever was passed in, set as a title and a step clear of
         the content under it. */
      on({ region: 'header', slotted: '*' }, [
        rule({
          color: token('color-foreground'),
          display: 'block',
          fontFamily: token('font-sans'),
          fontSize: token('text-lg'),
          fontWeight: token('weight-semibold'),
          letterSpacing: token('tracking-tight'),
          margin: token('space-none'),
          /* The control inset, 12, 16 and 24 with the density. */
          marginBlockEnd: token('space-control'),
        }),
        /* `tight`, **rounded to a whole pixel** on the web, so the rows below start on
           one, as Dialog's title is. */
        web([rule({ lineHeight: fn('round', product('1em', token('leading-tight')), '1px') })]),
        native([rule({ lineHeight: token('leading-tight') })]),
      ]),
      /* **One row of actions at the trailing edge, however many are passed in**, as
         Dialog groups them: each button was a full-width row of its own. */
      on('footer', [
        rule({
          flex: '0 0 auto',
          display: 'flex',
          flexWrap: 'wrap',
          gap: token('space-xs'),
          justifyContent: 'flex-end',
        }),
      ]),
      on({ region: 'footer', slotted: '*' }, [
        /* The dismissive first and the primary last, in source order as on screen, as a
           Dialog's are (the owner, November 3, 2026). */
        rule({
          display: 'flex',
          flexWrap: 'wrap',
          gap: token('space-xs'),
          justifyContent: 'flex-end',
          marginBlockStart: token('space-control'),
        }),
      ]),
      /* The content scrolls between them, with room for a focus ring at its
         sides, taken back by its margin. */
      on('content', [
        /* **The content's children stand a step apart**, the gap Dialog's body takes,
           and each keeps its own height while the region scrolls. */
        rule({
          display: 'flex',
          flex: '1 1 auto',
          flexDirection: 'column',
          gap: token('space-control'),
          minBlockSize: 0,
          marginInline: product(token('size-focus-reach'), '-1'),
          overflowY: 'auto',
          paddingInline: token('size-focus-reach'),
        }),
      ]),
      on({ part: 'content', selector: '[part="content"] > slot::slotted(*)' }, [
        web([rule({ flexShrink: 0 })]),
      ]),
      include(drawerDismiss),
      /* Room for it at the end of the title, so a long title wraps before it. */
      on({ region: 'header', slotted: '*' }, [
        rule(
          { dismissible: true },
          { paddingInlineEnd: sum(token('size-control-tight'), token('space-xs')) },
        ),
      ]),
    ]
  },
)
