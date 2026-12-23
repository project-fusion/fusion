import collectionLoading from '../../../fragments/collection-loading.js'
import floatingEntrance from '../../../fragments/floating-entrance.js'
import floatingPanel from '../../../fragments/floating-panel.js'
import glassPress from '../../../fragments/glass-press.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  fn,
  hookOf,
  list,
  measured,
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
 * Menu's styled tier.
 *
 * **The panel is the floating surface**, at least `12rem` wide, its rows a step
 * below the control that opened them, from `row`. It scrolls where it is taller
 * than the room below the trigger, and the inset is the rows', so a row's light
 * reaches the panel's edges. `glass`, `clear` and `frosted` are the translucent
 * grounds over the theme's blur, which a row's flyout reads too.
 *
 * **A page keeps a column before its labels and one after them** only while a
 * row on it fills one. The panel hands each row the two widths.
 *
 * **It grows out of the side it opened on** once it is placed. **As a sheet it
 * stands on the window's bottom edge**, its last row clear of the home
 * indicator, over a scrim: the `sheet` entry's on the web, and the layer's on a
 * phone. A drilled page's header holds the way back and the page's name, rows
 * dim while new ones load, and print, the web's, leaves the menu out.
 */
export default styles(
  root,
  {
    prefix: 'menu',
    hooks: {
      backdrop: null,
      backgroundColor: null,
      bleed: token('space-row-bleed'),
      borderColor: null,
      borderWidth: null,
      maxBlockSize: null,
      minInlineSize: null,
      scrimColor: null,
      shadow: null,
    },
    own: {
      floatingBorderColor: null,
      floatingBorderWidth: null,
      floatingBackgroundColor: null,
      floatingShadow: null,
      menuBleed: null,
      menuFrom: null,
      menuItemGlide: null,
      menuItemGlidePress: null,
      menuItemGlidePressDanger: null,
      menuItemRadius: null,
      menuMaterialBackdrop: null,
      menuMaterialFill: null,
      menuSectionHeading: null,
      menuTravel: null,
    },
    props: { bleed: oneOf(['none']), material: oneOf(['clear', 'frosted', 'glass']) },
    stylesheet: 'menu/root/menu-root.generated.css',
  },
  ({ hook, include, on, own, rule, variants }) => {
    const fast = token('duration-fast')
    const ring = [token('size-focus-ring'), 'solid', token('color-focus-ring')] as const
    const column = sum(token('size-icon'), token('space-xs'))
    /* Two fifths of the control, even: 12, 16 and 20, List's and Option's step. */
    const fill = hook.backgroundColor(token('color-surface-overlay'))
    const glyph = fn('round', product(token('size-control'), 0.4), '2px')
    const hover = token('color-hover')
    const dangerWash = mix(token('color-danger'), 12, 'transparent')
    const unlit = { menuItemGlidePress: 'initial', menuItemGlidePressDanger: 'initial' }
    const material = {
      '--_floating-background-color': web(hook.backgroundColor(own.menuMaterialFill)),
      backgroundColor: hook.backgroundColor(own.menuMaterialFill),
      backdropFilter: own.menuMaterialBackdrop,
    }
    return [
      include(glassPress),
      /* No box of its own: the trigger is passed in and the panel is in the top layer. */
      on('host', [
        rule({ display: 'contents' }),
        rule({ print: true }, { display: 'none' }),
        /* **In a panel, the words stay where the section headings are**, and the
           rounded fill reaches the bleed past them. Read by every item. */
        rule(
          { bleed: { not: 'none' } },
          { own: { menuBleed: hook.bleed, menuItemRadius: token('radii-sm') } },
        ),
      ]),
      /* The trigger's box on a phone, as wide as the trigger, which the panel is placed against. */
      on('trigger', [rule({ platform: 'native' }, { inlineSize: 'fit-content' })]),
      /* The floating panel and its entrance, handed Menu's hooks. */
      include(floatingPanel),
      include(floatingEntrance),
      on('surface', [
        rule({
          own: {
            floatingBorderColor: hook.borderColor(token('color-border-floating')),
            floatingBorderWidth: hook.borderWidth(token('border-floating')),
            /* The fill, which the panel's line inside is mixed over, and
               which the web sheet's grip reads. */
            floatingBackgroundColor: fill,
            floatingShadow: hook.shadow(token('shadow-floating')),
          },
        }),
        /* A phone's sheet is square where it meets the bottom edge. */
        rule(
          { platform: 'native', sheet: true },
          {
            borderEndEndRadius: token('radii-none'),
            borderEndStartRadius: token('radii-none'),
          },
        ),
        /* A phone's panel travels a little out of the edge it opened against,
           once placed; the web's is the entrance fragment's. */
        native([
          rule({
            own: { menuTravel: product(token('space-2xs'), '-1'), menuFrom: 0.96 },
            opacity: 0,
            scale: own.menuFrom,
            transform: fn('translateY', own.menuTravel),
            transition: list(
              ['opacity', fast, token('easing-standard')],
              ['scale', fast, token('easing-decelerate')],
              ['transform', fast, token('easing-decelerate')],
              ['display', fast, 'allow-discrete'],
              ['overlay', fast, 'allow-discrete'],
            ),
          }),
          rule(
            { placedTop: true },
            {
              own: { menuTravel: token('space-2xs') },
              transformOrigin: [measured('floating-arrow-x', '50%'), '100%'],
            },
          ),
          rule(
            { placedBottom: true },
            { transformOrigin: [measured('floating-arrow-x', '50%'), 0] },
          ),
          /* A phone's sheet rises from under the edge. */
          rule({ sheet: true }, { own: { menuFrom: 1, menuTravel: '100%' } }),
          rule({ part: { 'data-placed': true } }, { opacity: 1, scale: 1, transform: 'none' }),
          rule({ reducedMotion: true }, { scale: 1, transform: 'none', transition: 'none' }),
        ]),
        rule({
          '--helix-size-icon': glyph,
          '--helix-size-icon-loose': fn('round', product(token('size-icon'), 1.2), '2px'),
          '--helix-size-icon-tight': fn('round', product(token('size-icon'), 0.8), '2px'),
          '--menu-item-start': '0px',
          '--menu-item-end': '0px',
          maxBlockSize: hook.maxBlockSize(measured('floating-available-block-size', 'none')),
          overflowY: 'auto',
          minInlineSize: hook.minInlineSize('12rem'),
          /* Its own stack: the web's highlight is behind the rows, above the fill. */
          isolation: web('isolate'),
          paddingBlock: token('space-xs'),
          paddingInline: token('space-none'),
        }),
        /* A touch glyph keeps Option's floor: at `sm` it drew 12 in a 44 row (round 16). */
        rule(
          { coarsePointer: true },
          {
            '--helix-size-icon': fn('max', glyph, token('size-icon-sm')),
            /* The steps derived from it move with it, as `[data-density]`
               redeclares them, or they keep the root's. */
            '--helix-size-icon-loose': fn('round', product(token('size-icon'), 1.2), '2px'),
            '--helix-size-icon-tight': fn('round', product(token('size-icon'), 0.8), '2px'),
          },
        ),
        /* A phone's sheet is shorter than the window, clear of the home indicator. */
        rule(
          { platform: 'native', sheet: true },
          {
            maxBlockSize: hook.maxBlockSize(difference('100dvh', token('space-3xl'))),
            paddingBlockEnd: sum(token('space-xs'), safeArea('bottom')),
          },
        ),
        rule(
          { material: ['glass', 'clear'] },
          {
            own: {
              menuMaterialFill: token('material-panel'),
              menuMaterialBackdrop: hook.backdrop(token('material-backdrop')),
            },
            ...material,
          },
        ),
        variants('material', {
          frosted: {
            own: {
              menuMaterialFill: token('material-translucent-strong'),
              menuMaterialBackdrop: hook.backdrop(fn('blur', token('material-blur-lg'))),
            },
            ...material,
          },
        }),
        /* A row with a mark before its label makes every row keep the column. */
        rule({ platform: 'web', start: true }, { '--menu-item-start': column }),
        rule({ platform: 'native', started: true }, { '--menu-item-start': column }),
        /* A row on the page can be ticked or opens a page. */
        rule({ platform: 'web', mark: true }, { '--menu-item-end': column }),
        rule({ platform: 'native', marked: true }, { '--menu-item-end': column }),
        /* Opening sideways, out of the edge it opened against. */
        rule(
          { placedLeft: true },
          { transformOrigin: ['100%', measured('floating-arrow-y', '50%')] },
        ),
        rule({ placedRight: true }, { transformOrigin: [0, measured('floating-arrow-y', '50%')] }),
      ]),
      /* The scrim behind a phone's sheet, which fades in as it rises. */
      on({ backdrop: 'surface' }, [
        rule({
          opacity: 0,
          transition: list(
            ['opacity', fast, token('easing-standard')],
            ['display', fast, 'allow-discrete'],
            ['overlay', fast, 'allow-discrete'],
          ),
        }),
        rule(
          { platform: 'native', sheet: true },
          { backgroundColor: hook.scrimColor(token('color-overlay')) },
        ),
        rule({ open: true, platform: 'native', sheet: true }, { opacity: 1 }),
        rule({ reducedMotion: true }, { transition: 'none' }),
        rule(
          { platform: 'web', supports: 'not (overlay: auto)' },
          { transitionBehavior: 'normal' },
        ),
      ]),
      /* The way back and the page's name, over the page. */
      on('header', [
        rule({
          alignItems: 'center',
          borderBlockEnd: [token('border-separator'), 'solid', token('color-border')],
          display: 'flex',
          gap: token('space-2xs'),
          marginBlockEnd: token('space-2xs'),
          padding: [token('space-2xs'), token('space-xs'), token('space-xs')],
        }),
      ]),
      on('back', [
        rule({
          alignItems: 'center',
          background: 'none',
          border: 'none',
          borderRadius: token('radii-sm'),
          color: token('color-foreground-muted'),
          web: { cursor: 'pointer' },
          display: 'inline-flex',
          justifyContent: 'center',
          blockSize: column,
          inlineSize: column,
          padding: token('space-none'),
        }),
        rule({ hover: true }, { backgroundColor: hover, color: token('color-foreground') }),
        rule(
          { focusVisible: true },
          { outline: ring, outlineOffset: product(token('size-focus-offset'), '-1') },
        ),
      ]),
      /* The caret points back along the line, so it turns in a right-to-left page. */
      on('back-mark', [
        rule({ blockSize: token('size-icon'), inlineSize: token('size-icon') }),
        rule({ dir: 'rtl', platform: 'native' }, { scale: '-1 1' }),
      ]),
      on('title', [
        rule({
          color: token('color-foreground'),
          fontSize: token('text-xs'),
          fontWeight: token('weight-medium'),
        }),
      ]),
      /* A rule between runs of rows, which a phone's page below the top holds none of. */
      on({ region: 'default', slotted: 'helix-divider' }, [
        rule({ marginBlock: token('space-2xs') }),
        rule({ platform: 'native', drilled: true }, { display: 'none' }),
      ]),
      /* What is not a row leaves with the top page. */
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'surface',
          selector: '[part="surface"][data-drilled] slot::slotted(:not(helix-menu-item))',
        },
        [rule({ platform: 'web' }, { display: 'none' })],
      ),
      on({ region: 'default', slotted: 'helix-menu-section' }, [
        rule({ platform: 'native', drilled: true }, { own: { menuSectionHeading: 'none' } }),
      ]),
      /* **The highlight, one wash that glides from row to row** in place of each
         row's own while the menu is `gliding`. It fades in where focus arrives, and
         slides once `data-gliding` says it has arrived, behind the rows. Forced
         colors draw each row's own system highlight. A phone lights the row. */
      on('highlight', [
        web([
          rule({
            backgroundColor: hookOf('menu', 'item-hover-background-color', token('color-hover')),
            blockSize: measured('indicator-block-size', 0),
            borderRadius: own.menuItemRadius(token('radii-none')),
            display: 'block',
            inlineSize: measured('indicator-inline-size', 0),
            insetBlockStart: 0,
            insetInlineStart: 0,
            opacity: 0,
            pointerEvents: 'none',
            position: 'absolute',
            transition: ['opacity', token('duration-feedback'), token('easing-feedback')],
            translate: [measured('indicator-x', '0px'), measured('indicator-y', '0px')],
            zIndex: token('layer-beneath'),
          }),
          rule({ part: { 'data-placed': true } }, { opacity: 1 }),
          /* **It follows a pointer or a key, so it leaves at full speed**: on `normal`
             a sweep down 32px rows left it 38px behind, on `fast` and `feedback` 12px. */
          rule(
            { part: { 'data-gliding': true } },
            {
              transition: list(
                ['translate', token('duration-fast'), token('easing-feedback')],
                ['inline-size', token('duration-fast'), token('easing-feedback')],
                ['block-size', token('duration-fast'), token('easing-feedback')],
                ['background-color', token('duration-feedback'), token('easing-feedback')],
                ['opacity', token('duration-feedback'), token('easing-feedback')],
              ),
            },
          ),
          /* On a destructive row, that row's wash, 12% of the danger hue. */
          rule(
            { part: { 'data-tone': 'danger' } },
            { backgroundColor: hookOf('menu', 'item-hover-background-color', dangerWash) },
          ),
          rule({ forcedColors: true }, { display: 'none' }),
        ]),
      ]),
      /* Each row's own wash goes while the highlight draws it. A flyout's rows
         take it back. **A press lies on the highlight, so the row draws only the
         rest of it**, 1 - 0.84 / 0.92 in light and 1 - 0.81 / 0.88 in dark, and for a
         destructive row the same against 16 and 20: stacked, the two drew 22.7% and
         29% against a List row's 16 and 19. A page's own hover hook moves it. */
      on({ part: 'host', selector: ':host(:state(gliding)) ::slotted(*)' }, [
        web([
          rule({
            own: {
              menuItemGlide: 'transparent',
              menuItemGlidePress: scheme(
                mix(token('color-foreground'), 8.7, 'transparent'),
                mix(token('color-foreground'), 7.95, 'transparent'),
              ),
              menuItemGlidePressDanger: scheme(
                mix(token('color-danger'), 4.55, 'transparent'),
                mix(token('color-danger'), 9.09, 'transparent'),
              ),
            },
          }),
          rule({ forcedColors: true }, { own: { menuItemGlide: 'initial', ...unlit } }),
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
      on('surface', [native([rule({ loading: true }, { opacity: token('opacity-busy') })])]),
      on(
        {
          part: 'surface',
          selector:
            ':host([loading]) [part="surface"] > :not([part~="loading"], [part~="empty"]), :host([loading]) ::slotted(:not([slot]))',
        },
        [web([rule({ opacity: token('opacity-busy') })])],
      ),
    ]
  },
)
