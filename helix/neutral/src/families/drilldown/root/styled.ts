import collectionLoading from '../../../fragments/collection-loading.js'
import { list, native, product, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Drilldown's styled tier.
 *
 * **A region, not an overlay**: it sits where it is put, with a fill and a
 * width and no shadow, and clips the page that slides in. The header over a
 * page below the top holds the way back and the page's name, a step taller
 * than the rows. **The page slides in from the side it came from**, a
 * share of its width with a fade, and is simply there under reduced motion.
 * The words shown in place of rows are quiet and centered, as every
 * collection draws them, and rows that are already there dim while new ones
 * load. Print leaves it out, and is the web's.
 */
export default styles(
  root,
  {
    prefix: 'drilldown',
    hooks: {
      backColor: token('color-foreground-muted'),
      backHoverBackgroundColor: token('color-hover'),
      backgroundColor: token('color-surface'),
      duration: token('duration-normal'),
      headerBlockSize: token('size-control'),
      headerBorderColor: token('color-border'),
      inlineSize: '100%',
      pagePaddingBlock: token('space-2xs'),
      titleColor: token('color-foreground'),
      titleFontSize: token('text-sm'),
      titleFontWeight: token('weight-medium'),
      travel: '12%',
    },
    own: { drilldownLeavingTop: null, drilldownSign: null },
    stylesheet: 'drilldown/root/drilldown-root.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule }) => {
    const ring = [token('size-focus-ring'), 'solid', token('color-focus-ring')] as const
    const travel = product(hook.travel, own.drilldownSign(1))
    const duration = hook.duration
    return [
      on('host', [
        rule({
          backgroundColor: hook.backgroundColor,
          blockSize: 'fit-content',
          display: 'block',
          inlineSize: hook.inlineSize,
          overflow: 'hidden',
        }),
        rule({ print: true }, { display: 'none' }),
      ]),
      /* The way back and the page's name, a step taller than the rows. */
      on('header', [
        rule({
          alignItems: 'center',
          blockSize: hook.headerBlockSize,
          borderBlockEnd: [token('border-thin'), 'solid', hook.headerBorderColor],
          display: 'flex',
          gap: token('space-2xs'),
          paddingInline: token('space-2xs'),
        }),
      ]),
      on('back', [
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          alignItems: 'center',
          blockSize: token('size-control-tight'),
          borderRadius: token('radii-sm'),
          boxSizing: 'border-box',
          color: hook.backColor,
          display: 'flex',
          inlineSize: token('size-control-tight'),
          justifyContent: 'center',
          /* **The hover wash fades in and out**, over `feedback`, as Menu Item's does. */
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['color', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
      ]),
      on('back-mark', [
        rule({ blockSize: token('size-icon-tight'), inlineSize: token('size-icon-tight') }),
        /* The caret points back along the line, so it turns in a
           right-to-left page, as the web's mirror rule turns it. */
        native([rule({ dir: 'rtl' }, { scale: '-1 1' })]),
      ]),
      on({ region: 'back-icon', slotted: '*' }, [
        rule({ blockSize: token('size-icon-tight'), inlineSize: token('size-icon-tight') }),
      ]),
      on('back', [
        rule(
          { hover: true },
          {
            backgroundColor: hook.backHoverBackgroundColor,
            color: token('color-foreground'),
          },
        ),
        rule({ focusVisible: true }, { outline: ring, outlineOffset: token('size-focus-offset') }),
      ]),
      on('title', [
        rule({
          color: hook.titleColor,
          fontFamily: token('font-sans'),
          fontSize: hook.titleFontSize,
          fontWeight: hook.titleFontWeight,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }),
      ]),
      /* The page slides in from the side it came from, toward which the
         text runs going deeper. */
      on('page', [
        rule({
          own: { drilldownSign: 1 },
          paddingBlock: hook.pagePaddingBlock,
        }),
        rule({ dir: 'rtl' }, { own: { drilldownSign: '-1' } }),
        rule(
          { forward: true },
          { animation: ['drilldown-forward', duration, token('easing-decelerate')] },
        ),
        rule(
          { back: true },
          { animation: ['drilldown-back', duration, token('easing-decelerate')] },
        ),
      ]),
      keyframes('drilldown-forward', { from: { opacity: 0, translate: [travel, 0] } }),
      keyframes('drilldown-back', {
        from: { opacity: 0, translate: [product(travel, '-1'), 0] },
      }),
      /* **The page leaving**, a copy laid over the place it was, slides out
         the way the reader is going and fades as the next one arrives.
         `both`, so it holds its last frame until the element is taken away.
         A phone has no copy to make of a page, so its page simply arrives. */
      on('host', [web([rule({ position: 'relative' })])]),
      on('leaving', [
        web([
          rule({
            /* Where the page was, which the element writes as the move begins. */
            own: { drilldownLeavingTop: '0px', drilldownSign: 1 },
            insetBlockStart: own.drilldownLeavingTop,
            insetInline: 0,
            paddingBlock: hook.pagePaddingBlock,
            pointerEvents: 'none',
            position: 'absolute',
          }),
          rule({ dir: 'rtl' }, { own: { drilldownSign: '-1' } }),
          rule(
            { forward: true },
            {
              animation: ['drilldown-leave-forward', duration, token('easing-decelerate'), 'both'],
            },
          ),
          rule(
            { back: true },
            { animation: ['drilldown-leave-back', duration, token('easing-decelerate'), 'both'] },
          ),
        ]),
      ]),
      on({ part: 'leaving', selector: '[part="leaving"]:empty' }, [
        web([rule({ display: 'none' })]),
      ]),
      keyframes('drilldown-leave-forward', {
        to: { opacity: 0, translate: [product(travel, '-1'), 0] },
      }),
      keyframes('drilldown-leave-back', { to: { opacity: 0, translate: [travel, 0] } }),
      /* The instant swap: the header and the title still say where you are. */
      on('page', [
        rule({ reducedMotion: true, forward: true }, { animation: 'none' }),
        rule({ reducedMotion: true, back: true }, { animation: 'none' }),
      ]),
      on('leaving', [
        web([
          rule({ reducedMotion: true, forward: true }, { animation: 'none', display: 'none' }),
          rule({ reducedMotion: true, back: true }, { animation: 'none', display: 'none' }),
        ]),
      ]),
      /* What a collection says in place of rows, quiet and centered. */
      on(
        ['empty', 'loading'],
        [
          rule({
            color: token('color-foreground-muted'),
            fontFamily: token('font-sans'),
            fontSize: token('text-sm'),
            margin: token('space-none'),
            paddingBlock: token('space-md'),
            paddingInline: token('space-sm'),
            textAlign: 'center',
          }),
        ],
      ),
      include(collectionLoading),
      /* Rows that are already there dim, and hold still, while new ones load. */
      on('page', [native([rule({ loading: true }, { opacity: token('opacity-busy') })])]),
      /* Written out: the rows dim while new ones load, and the loading and empty lines keep
         full ink. */
      on(
        {
          part: 'page',
          selector:
            ':host([loading]) [part="page"] > :not([part~="loading"], [part~="empty"]), :host([loading]) ::slotted(:not([slot]))',
        },
        [web([rule({ opacity: token('opacity-busy') })])],
      ),
    ]
  },
)
