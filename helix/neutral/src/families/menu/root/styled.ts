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
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Menu's styled tier.
 *
 * **The panel is the floating surface**, with its edge, its shadow and the
 * house radius, at least `12rem` wide. Its rows take the step below the
 * control that opened them, from `row`, and icons stay small beside them. It scrolls where it is
 * taller than the room below the trigger. The inset is the rows', so a
 * row's light reaches the panel's edges. `glass` and `frosted` are the
 * translucent grounds over the theme's blur, which a row's flyout reads too.
 *
 * **A page keeps a column before its labels and one after them** only while
 * a row on it fills one: something before its label, and a check or a
 * caret after it. The panel hands each row the two widths.
 *
 * **It grows out of the side it opened on**, from a little smaller and a
 * little toward its trigger, once it is placed, and arrives at once under
 * reduced motion. **As a sheet it stands on the window's bottom edge**,
 * square where it meets the edge, its last row clear of the home indicator,
 * over a scrim, and it rises from under the edge: the `sheet` entry's on the
 * web, with a grip a finger drags it down by, and the layer's on a phone. The
 * header over a page below the top holds the way back
 * and the page's name. The words shown in place of rows are quiet and
 * centered, and rows that are already there dim while new ones load. Print
 * leaves the menu out, and is the web's.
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
      menuBleed: null,
      menuFrom: null,
      menuItemGlide: null,
      menuItemRadius: null,
      menuMaterialBackdrop: null,
      menuMaterialFill: null,
      menuSectionHeading: null,
      menuTravel: null,
    },
    props: { bleed: oneOf(['none']), material: oneOf(['frosted', 'glass']) },
    stylesheet: 'menu/root/menu-root.generated.css',
  },
  ({ hook, on, own, rule, variants }) => {
    const fast = token('duration-fast')
    const ring = [token('size-focus-ring'), 'solid', token('color-focus-ring')] as const
    const column = sum(token('size-icon'), token('space-xs'))
    const hover = token('color-hover')
    return [
      /* No box of its own: the trigger is passed in and the panel is in the top layer. */
      on('host', [
        rule({ display: 'contents' }),
        rule({ print: true }, { display: 'none' }),
        /* **In a panel, the words stay where the section headings are**, a step
           in from its edge, and the fill reaches the bleed past them, so a
           highlighted row is a rounded fill inset from the panel rather than a
           band across it. Read by every item, a submenu's included. */
        rule(
          { bleed: { not: 'none' } },
          { own: { menuBleed: hook.bleed, menuItemRadius: token('radii-sm') } },
        ),
      ]),
      /* The trigger's box on a phone, as wide as the trigger, which the panel is placed against. */
      on('trigger', [rule({ platform: 'native' }, { inlineSize: 'fit-content' })]),
      on('surface', [
        rule({
          /* The fill, which the web sheet's grip reads to match it. */
          '--_floating-background-color': web(hook.backgroundColor(token('color-surface-overlay'))),
          backgroundColor: hook.backgroundColor(token('color-surface-overlay')),
          border: [
            hook.borderWidth(token('border-floating')),
            'solid',
            hook.borderColor(token('color-border-floating')),
          ],
          borderRadius: token('radii-sm'),
          boxShadow: hook.shadow(token('shadow-floating')),
          inset: web('auto'),
          margin: token('space-none'),
        }),
        /* A phone's sheet stands on the window's bottom edge, square where it
           meets it. The web's is the `sheet` entry's. */
        rule(
          { platform: 'native', sheet: true },
          {
            borderEndEndRadius: token('radii-none'),
            borderEndStartRadius: token('radii-none'),
          },
        ),
      ]),
      /* Closed, by the server's `hidden` and by the popover's own closed state. */
      on('surface', [rule({ part: { hidden: true }, platform: 'web' }, { display: 'none' })]),
      /* Written out: the vocabulary names no `:popover-open`. */
      on({ part: 'surface', selector: '[part="surface"]:not(:popover-open)' }, [
        rule({ platform: 'web' }, { display: 'none' }),
      ]),
      /* It travels a little out of the edge it opened against, once placed. */
      on('surface', [
        rule({
          own: { menuTravel: product(token('space-2xs'), '-1'), menuFrom: 0.96 },
          opacity: 0,
          scale: own.menuFrom,
          transform: fn('translateY', own.menuTravel),
          transition: list(
            ['opacity', fast, token('easing-standard')],
            ['scale', fast, token('easing-emphasized')],
            ['transform', fast, token('easing-emphasized')],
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
        rule({ placedBottom: true }, { transformOrigin: [measured('floating-arrow-x', '50%'), 0] }),
        /* A phone's sheet rises from under the edge. */
        rule({ platform: 'native', sheet: true }, { own: { menuFrom: 1, menuTravel: '100%' } }),
        rule({ part: { 'data-placed': true } }, { opacity: 1, scale: 1, transform: 'none' }),
        rule(
          { reducedMotion: true },
          {
            scale: 1,
            transform: 'none',
            transition: 'none',
          },
        ),
        rule(
          { platform: 'web', supports: 'not (overlay: auto)' },
          { transitionBehavior: 'normal' },
        ),
      ]),
      on('surface', [
        rule({
          /* Two fifths of the region's control, an even size: 12, 16 and 20 at `sm`,
             `md` and `lg`, the tight icon step List and Option rows draw. */
          '--helix-size-icon': fn('round', product(token('size-control'), 0.4), '2px'),
          '--helix-size-icon-loose': fn('round', product(token('size-icon'), 1.2), '2px'),
          '--helix-size-icon-tight': fn('round', product(token('size-icon'), 0.8), '2px'),
          '--menu-item-start': '0px',
          '--menu-item-end': '0px',
          maxBlockSize: hook.maxBlockSize(measured('floating-available-block-size', 'none')),
          overflowY: 'auto',
          minInlineSize: hook.minInlineSize('12rem'),
          /* Its own stack, so the web's highlight sits behind the rows and still
             above the fill. */
          isolation: web('isolate'),
          paddingBlock: token('space-xs'),
          paddingInline: token('space-none'),
        }),
        /* A phone's sheet is never taller than most of the window, and its
           last row is clear of the home indicator. */
        rule(
          { platform: 'native', sheet: true },
          {
            maxBlockSize: hook.maxBlockSize(difference('100dvh', token('space-3xl'))),
            paddingBlockEnd: sum(token('space-xs'), safeArea('bottom')),
          },
        ),
        variants('material', {
          glass: {
            own: {
              menuMaterialFill: token('material-panel'),
              menuMaterialBackdrop: hook.backdrop(token('material-backdrop')),
            },
            '--_floating-background-color': web(hook.backgroundColor(own.menuMaterialFill)),
            backgroundColor: hook.backgroundColor(own.menuMaterialFill),
            backdropFilter: own.menuMaterialBackdrop,
          },
          frosted: {
            own: {
              menuMaterialFill: token('material-translucent-strong'),
              menuMaterialBackdrop: hook.backdrop(fn('blur', token('material-blur-lg'))),
            },
            '--_floating-background-color': web(hook.backgroundColor(own.menuMaterialFill)),
            backgroundColor: hook.backgroundColor(own.menuMaterialFill),
            backdropFilter: own.menuMaterialBackdrop,
          },
        }),
        /* A row on the page has a mark before its label, so every row on it
           keeps the column. */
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
          borderBlockEnd: [token('border-thin'), 'solid', token('color-border')],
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
      ]),
      on('back-mark', [
        rule({ blockSize: token('size-icon'), inlineSize: token('size-icon') }),
        /* The caret points back along the line, so it turns in a
           right-to-left page, as the web's mirror rule turns it. */
        rule({ dir: 'rtl', platform: 'native' }, { scale: '-1 1' }),
      ]),
      on('back', [
        rule({ hover: true }, { backgroundColor: hover, color: token('color-foreground') }),
        rule(
          { focusVisible: true },
          { outline: ring, outlineOffset: product(token('size-focus-offset'), '-1') },
        ),
      ]),
      on('title', [
        rule({
          color: token('color-foreground'),
          fontSize: token('text-xs'),
          fontWeight: token('weight-medium'),
        }),
      ]),
      /* A rule between runs of rows. */
      on({ region: 'default', slotted: 'helix-divider' }, [
        rule({ marginBlock: token('space-2xs') }),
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
      /* A phone's sections and rules, which hold no row of a page below the top. */
      on({ region: 'default', slotted: 'helix-divider' }, [
        rule({ platform: 'native', drilled: true }, { display: 'none' }),
      ]),
      on({ region: 'default', slotted: 'helix-menu-section' }, [
        rule({ platform: 'native', drilled: true }, { own: { menuSectionHeading: 'none' } }),
      ]),
      /* **The highlight, one wash that glides from row to row** as focus
         moves, in place of each row's own, which goes while the menu is
         `gliding`. It lands where focus arrives and fades in, and slides only
         once `data-gliding` says it has arrived. Behind the rows, so their
         words and a pressed row's fill stay on top. Each row draws its own
         system highlight under forced colors. A phone lights the row. */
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
          /* **It follows a pointer or a key, so it leaves at full speed and does not
             overshoot.** A sweep across the strip restarts it on every item, and on
             `normal` and `emphasized` each restart left at rest: the mark moved 4% of
             the way in the first frame, and a sweep down a Menu left it 38px behind
             on 32px rows. On `fast` and `feedback` it is 53% and 12px. */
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
            {
              backgroundColor: hookOf(
                'menu',
                'item-hover-background-color',
                mix(token('color-danger'), 12, 'transparent'),
              ),
            },
          ),
          rule({ forcedColors: true }, { display: 'none' }),
        ]),
      ]),
      /* Each row's own wash goes while the highlight draws it. A flyout's rows
         take it back, since they inherit this through their parent. */
      on({ part: 'host', selector: ':host(:state(gliding)) ::slotted(*)' }, [
        web([
          rule({ own: { menuItemGlide: 'transparent' } }),
          rule({ forcedColors: true }, { own: { menuItemGlide: 'initial' } }),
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
      /* Rows that are already there dim, and hold still, while new ones load. */
      on('surface', [native([rule({ loading: true }, { opacity: token('opacity-busy') })])]),
      /* Written out: the rows dim while new ones load, and the loading and empty lines keep
         full ink. */
      on(
        {
          part: 'surface',
          selector: ':host([loading]) [part="surface"] > :not([part~="loading"], [part~="empty"])',
        },
        [web([rule({ opacity: token('opacity-busy') })])],
      ),
    ]
  },
)
