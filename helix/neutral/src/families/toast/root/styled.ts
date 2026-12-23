import { inherit, native, product, safeArea, scheme, sum, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Toast's styled tier.
 *
 * **The host draws nothing. The stack is the `region` layer**, a column along
 * the window's bottom edge, or its top edge under a `top-` placement, kept
 * `--toast-inset` from the edges, with the newest message nearest the edge,
 * at the start, the middle, or the end of the line as `placement` says. The
 * stack has no surface of its own and takes no touch between its messages,
 * so the page beside a message stays pressable. **Below a window of 30rem
 * a phone's message takes the whole width of the stack.** A phone keeps the
 * messages clear of the home indicator and the status bar.
 *
 * **A phone's stack scrolls once it stands taller than the window**, so every
 * message can be reached at the largest text size, and it stands at the edge
 * with the newest message showing. The web's stack keeps `overflow: visible`,
 * and past the window its oldest messages stand off the screen.
 *
 * **The messages are drawn in the scheme opposite the page's**, unless the
 * stack names its own mode with `data-color-mode`. The stack is not printed,
 * being an overlay.
 */
export default styles(
  root,
  {
    prefix: 'toast',
    hooks: {
      backgroundColor: scheme(token('color-surface-raised'), token('color-surface-sunken')),
      borderColor: 'transparent',
      borderWidth: 0,
      descriptionColor: token('color-foreground-muted'),
      gap: token('space-xs'),
      inset: token('space-lg'),
      radius: token('radii-floating'),
      shadow: token('shadow-floating'),
    },
    own: { toastEnter: null, toastGap: null, toastInset: null, toastWidth: null },
    stylesheet: 'toast/root/toast-root.generated.css',
  },
  ({ hook, keyframes, on, own, rule }) => {
    return [
      on('host', [
        rule({ own: { toastInset: hook.inset }, display: 'contents' }),
        /* Which way the nearest edge is, which a message arrives from and leaves toward. */
        rule({ placement: false }, { own: { toastEnter: token('space-lg') } }),
        rule(
          { placement: ['bottom-center', 'bottom-end', 'bottom-start'] },
          { own: { toastEnter: token('space-lg') } },
        ),
        rule(
          { placement: ['top-center', 'top-end', 'top-start'] },
          { own: { toastEnter: product(token('space-lg'), '-1') } },
        ),
        rule({ print: true }, { display: 'none' }),
      ]),
      /* Fixed to the window and transparent to a pointer, with the browser's
         popover box undone, since the stack has no surface of its own. */
      on('region', [
        rule({
          own: { toastGap: hook.gap },
          web: { background: 'none' },
          blockSize: web('auto'),
          border: web('none'),
          color: web(inherit()),
          display: 'flex',
          flexDirection: 'column',
          inlineSize: web('auto'),
          inset: web('auto'),
          insetInline: web(own.toastInset),
          margin: web(token('space-none')),
          maxBlockSize: web('none'),
          maxInlineSize: web('none'),
          overflow: web('visible'),
          padding: web(token('space-none')),
          pointerEvents: web('none'),
          position: web('fixed'),
          zIndex: web(token('layer-toast')),
        }),
        /* The stack moves off a modal's surface as the surface arrives, at the
           pace a bottom sheet rises. */
        web([
          rule(
            { reducedMotion: false },
            { transition: ['translate', token('duration-normal'), token('easing-decelerate')] },
          ),
        ]),
        rule(
          { placement: false },
          { web: { insetBlockEnd: sum(own.toastInset, safeArea('bottom')) } },
        ),
        rule(
          { placement: ['bottom-center', 'bottom-end', 'bottom-start'] },
          { web: { insetBlockEnd: sum(own.toastInset, safeArea('bottom')) } },
        ),
        rule(
          { placement: ['top-center', 'top-end', 'top-start'] },
          { web: { insetBlockStart: sum(own.toastInset, safeArea('top')) } },
        ),
        rule(
          { placement: ['top-center', 'top-end', 'top-start'] },
          { flexDirection: 'column-reverse' },
        ),
        rule({ placement: false }, { alignItems: 'flex-end' }),
        rule({ placement: ['bottom-start', 'top-start'] }, { alignItems: 'flex-start' }),
        rule({ placement: ['bottom-end', 'top-end'] }, { alignItems: 'flex-end' }),
        rule({ placement: ['bottom-center', 'top-center'] }, { alignItems: 'center' }),
        /* The web's message keeps its own width at every window, no wider than the region,
           and a phone's takes the whole width of the stack where its window is narrow. */
        web([rule({ own: { toastWidth: '22rem' } })]),
        native([rule({ window: { below: '30rem' } }, { own: { toastWidth: '100%' } })]),
        /* A phone's stack shrinks to the window and scrolls. Its inset is padding on
           what scrolls, so the frame clips no message's shadow, and keeps every
           message clear of the home indicator and of the status bar. */
        native([
          rule({
            flexShrink: 1,
            overflowY: 'auto',
            paddingBlockEnd: sum(own.toastInset, safeArea('bottom')),
            paddingBlockStart: sum(own.toastInset, safeArea('top')),
            paddingInline: own.toastInset,
          }),
          rule({ lacks: 'data-color-mode' }, { colorScheme: scheme('dark', 'light') }),
        ]),
      ]),
      /* **How many messages wait behind, on the message's own ground**, at the far
         end of the stack, where the oldest message is: above a stack at the bottom
         and, the column being reversed, under one at the top. It is a count and
         not a message, so it is smaller, quieter, and only as wide as its words. */
      on('more', [
        web([
          rule({
            backgroundColor: hook.backgroundColor,
            border: [hook.borderWidth, 'solid', hook.borderColor],
            borderRadius: hook.radius,
            boxShadow: hook.shadow,
            color: hook.descriptionColor,
            fontFamily: token('font-sans'),
            fontSize: token('text-xs'),
            fontVariantNumeric: 'tabular-nums',
            lineHeight: token('leading-normal'),
            marginBlockStart: own.toastGap,
            order: '-1',
            padding: [token('space-2xs'), token('space-sm')],
          }),
          /* The edge the ground stands for, as a message draws it. */
          rule({ forcedColors: true }, { border: [token('border-thin'), 'solid', 'CanvasText'] }),
          rule(
            { reducedMotion: false },
            {
              animation: ['helix-toast-more', token('duration-normal'), token('easing-decelerate')],
            },
          ),
          /* The count appears with no fade. */
          rule({ reducedMotion: true }, { animation: 'none' }),
        ]),
      ]),
      keyframes('helix-toast-more', { from: { opacity: 0 } }),
      /* The UA hides a popover that is not showing, said again since `display: flex` takes it away. */
      /* Written out: the vocabulary names no `:popover-open`. */
      on({ part: 'region', selector: '[part="region"]:not(:popover-open)' }, [
        web([rule({ display: 'none' })]),
      ]),
      /* Only the messages take a pointer. */
      on({ region: 'default', slotted: '*' }, [web([rule({ pointerEvents: 'auto' })])]),
    ]
  },
)
