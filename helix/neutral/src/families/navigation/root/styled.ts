import {
  difference,
  fn,
  hookOf,
  list,
  measured,
  native,
  product,
  quotient,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import navigation from './headless.js'

/**
 * A navigation's styled tier.
 *
 * **One mark moves to the current destination**, placed by measurement: the
 * root measures the current destination and sets `--indicator-x`,
 * `--indicator-y` and its size, and the rules below draw the mark there as
 * each marker wants it. Unset, a pill on the destination; `underlined`, a
 * bar on a rule under the row; `segmented`, a raised pill in a sunken track.
 *
 * **The navigation hands its items their layout through private values**:
 * down a column an item fills the column and reads from its start, and in a
 * segmented track it takes the track's height. The page's own links read
 * the same from the `data-navigation-item` recipe, which is the web's.
 */
export default styles(
  navigation,
  {
    prefix: 'navigation',
    hooks: {
      blockSize: null,
      gap: token('space-2xs'),
      indicatorColor: null,
      indicatorRadius: null,
      indicatorShadow: null,
      indicatorThickness: token('border-thick'),
      ruleColor: token('color-border'),
    },
    own: {
      navigationFade: null,
      navigationItemAside: null,
      navigationItemBlockSize: null,
      navigationItemCorner: null,
      navigationItemDisplay: null,
      navigationItemEndPosition: null,
      navigationItemFloor: null,
      navigationItemHoverSurface: null,
      navigationItemJustify: null,
      navigationItemLabelClip: null,
      navigationItemLabelMax: null,
      navigationItemLabelPosition: null,
      navigationItemLabelPush: null,
      navigationItemPaddingInline: null,
      navigationItemTarget: null,
      navigationItemTile: null,
      navigationInset: null,
    },
    props: { bleed: false },
    stylesheet: 'navigation/root/navigation-root.generated.css',
  },
  ({ hook, keyframes, on, own, rule }) => {
    const ruled = hook.ruleColor
    /* The overflow button reads a Navigation Item's hooks, so it matches the
       destinations beside it. */
    const washed = {
      backgroundColor: hookOf(
        'navigation-item',
        'hover-background-color',
        token('color-hover-subtle'),
      ),
      color: hookOf('navigation-item', 'hover-color', token('color-foreground')),
    }
    const tight = {
      blockSize: token('size-icon-tight'),
      flex: '0 0 auto',
      inlineSize: token('size-icon-tight'),
    }
    const flipping = {
      transition: ['scale', token('duration-normal'), token('easing-emphasized')],
    } as const
    const glyph = {
      blockSize: token('size-icon'),
      flex: '0 0 auto',
      inlineSize: token('size-icon'),
    }
    return [
      on('host', [
        rule({ display: 'block' }),
        /* In App Header's middle region the host yields to the region, so
           the row can measure what does not fit and fold it. */
        web([rule({ minInlineSize: 0 })]),
        /* Down a column an item fills it and reads from its start, as every
           sidebar's does, and has no press box past its row. */
        rule(
          { orientation: 'vertical' },
          {
            own: {
              navigationItemDisplay: 'flex',
              navigationItemJustify: 'start',
              navigationItemLabelPush: 'auto',
              navigationItemTarget: 'none',
            },
          },
        ),
        /* **A collapsed column draws its items as square tiles** at a control's
           size: the icon alone, centered, with the name out of sight but still
           the link's name, a count over the tile's corner, and anything else at
           the end hidden. */
        rule(
          { collapsed: true, orientation: 'vertical' },
          {
            own: {
              navigationItemAside: 'hidden',
              navigationItemCorner: token('space-2xs'),
              navigationItemEndPosition: 'absolute',
              navigationItemFloor: token('size-control'),
              navigationItemJustify: 'center',
              navigationItemLabelClip: fn('inset', '50%'),
              navigationItemLabelMax: '1px',
              navigationItemLabelPosition: 'absolute',
              navigationItemPaddingInline: 0,
              navigationItemTile: token('size-control'),
            },
          },
        ),
        /* Inside a segmented track the items take the track's height, which
           is under the floor an item keeps in a bar. */
        rule({ marker: 'segmented' }, { own: { navigationItemFloor: '0px' } }),
        /* **On the keyline**, under `bleed`, the owner's rule of December 18,
           2026: each destination's inset is the fill outdent and the navigation
           is pulled out by its inset, so the words sit on the navigation's edge
           and a fill hangs past it. The margin reads the hook, so an inset of
           your own moves both together. */
        rule(
          { bleed: true, collapsed: false, marker: false },
          {
            '--navigation-item-padding-inline': token('space-fill-outdent'),
            marginInline: product(hookOf('navigation-item', 'padding-inline'), '-1'),
          },
        ),
        /* A segmented track hangs as Toggle Group's does: the thumb is the
           state fill, so it starts the outdent before the edge, and each
           destination's inset is the outdent. */
        rule(
          { bleed: true, marker: 'segmented' },
          { '--navigation-item-padding-inline': token('space-fill-outdent') },
        ),
        /* The gliding highlight draws the hover wash, so an item draws none. */
        rule({ gliding: true }, { own: { navigationItemHoverSurface: 'transparent' } }),
        /* On a touch screen a column's rows grow to the target, and a row of
           items keeps its drawn height in the bar that grows to the target. */
        rule(
          { coarsePointer: true, orientation: 'vertical' },
          { own: { navigationItemFloor: token('size-target') } },
        ),
        /* A collapsed tile grows to the target as well: the collapsed rule above
           kept the tile at a control's size. */
        rule(
          { coarsePointer: true, collapsed: true, orientation: 'vertical' },
          {
            own: {
              navigationItemFloor: token('size-target'),
              navigationItemTile: token('size-target'),
            },
          },
        ),
        rule(
          { coarsePointer: true, marker: { not: 'segmented' }, orientation: { not: 'vertical' } },
          { own: { navigationItemBlockSize: token('size-control-sm') } },
        ),
        /* Print: the bar, and the mark under it marks a page nobody is on. */
        rule({ print: true }, { display: 'none' }),
      ]),
      on('nav', [
        rule({
          alignItems: 'center',
          /* The fixed step, because it is the floor the items take, and the
             bar and its items have to agree. */
          blockSize: hook.blockSize(token('size-control-sm')),
          display: 'flex',
          gap: hook.gap,
          /* Long navigation folds into the overflow menu, or scrolls under
             `overflow="scroll"`, instead of widening the page. Folding
             measures this box, so its width is the host's. */
          minInlineSize: 0,
          overflowX: 'auto',
          /* The marker is positioned against this. */
          position: 'relative',
        }),
        /* A column, as tall as its destinations, each the column's width. */
        rule(
          { orientation: 'vertical' },
          {
            alignItems: 'stretch',
            blockSize: 'auto',
            flexDirection: 'column',
            overflowX: 'visible',
          },
        ),
        /* Underlined: a rule under the row, a background so it takes no room. */
        rule(
          { marker: 'underlined' },
          {
            backgroundImage: fn('linear-gradient', ruled, ruled),
            backgroundPosition: 'bottom',
            backgroundRepeat: 'repeat-x',
            backgroundSize: ['100%', token('border-thin')],
          },
        ),
        /* Segmented: the pill in a sunken, framed track, a control's height. */
        rule(
          { marker: 'segmented' },
          {
            backgroundColor: token('color-surface-sunken'),
            blockSize: hook.blockSize(token('size-control')),
            border: [token('border-thin'), 'solid', token('color-border')],
            borderRadius: token('radii-sm'),
            boxSizing: 'border-box',
            inlineSize: 'fit-content',
            maxInlineSize: '100%',
            padding: token('space-2xs'),
          },
        ),
        /* Down a column the rule stands along the inline end. */
        rule(
          { orientation: 'vertical', marker: 'underlined' },
          {
            backgroundPosition: 'right',
            backgroundRepeat: 'repeat-y',
            backgroundSize: [token('border-thin'), '100%'],
          },
        ),
        rule({ orientation: 'vertical', marker: 'segmented' }, { blockSize: 'auto' }),
        /* The bar scrolls, so on a touch screen it takes the target's height,
           and a link fills it. */
        rule(
          { coarsePointer: true, orientation: { not: 'vertical' } },
          { blockSize: hook.blockSize(token('size-target')) },
        ),
        /* The bar says when it scrolls, under `overflow="scroll"`, or where
           even a folded row does not fit: the edge with more behind it fades,
           as Table's does. A bar that fits is never masked. */
        web([
          rule({
            own: { navigationFade: 'to right' },
            maskImage: fn(
              'linear-gradient',
              own.navigationFade,
              'transparent',
              ['#000', measured('_navigation-fade-start', '0rem')],
              ['#000', difference('100%', measured('_navigation-fade-end', '0rem'))],
              'transparent',
            ),
          }),
          rule({ dir: 'rtl' }, { own: { navigationFade: 'to left' } }),
          rule(
            { supports: '(animation-timeline: scroll())' },
            {
              animation: ['navigation-edges', 'linear', 'both'],
              animationTimeline: fn('scroll', 'self inline'),
            },
          ),
          rule({ reducedMotion: true }, { animation: 'none' }),
          /* **A column has no edge fade.** It never scrolls, and a mask image
             hides everything outside the box it covers, so the row's fade, opaque
             with nothing to scroll, still cut what reached past the column's
             edge: a focus ring, a badge, and a pixel off each 40px item in a
             39px rail. */
          rule({ orientation: 'vertical' }, { animation: 'none', maskImage: 'none' }),
        ]),
        /* The track under `bleed` keeps its edge, drawn clear, and its padding,
           so the thumb sits the same inset in on every side, and the track starts
           the outdent and that inset before the edge. The thumb and the hover wash
           take a row fill's corner and the track that corner plus the inset, so the
           two nest at every density. The cap counts the hang: at `100%` the track
           came out narrower than its destinations by the hang. */
        rule(
          { bleed: true, marker: 'segmented' },
          {
            own: { navigationInset: sum(token('border-thin'), token('space-2xs')) },
            borderColor: 'transparent',
            borderRadius: sum(hook.indicatorRadius(token('radii-sm')), own.navigationInset),
            marginInlineStart: product(sum(token('space-fill-outdent'), own.navigationInset), '-1'),
            maxInlineSize: sum('100%', token('space-fill-outdent'), own.navigationInset),
          },
        ),
        /* The rule is a background, which has no logical position, so it
           moves to the left by hand in a right-to-left column. */
        rule(
          { dir: 'rtl', orientation: 'vertical', marker: 'underlined' },
          { backgroundPosition: 'left' },
        ),
      ]),
      /* A list of destinations lays out as bare links do: the list is the
         row, or the column, and its items lose their bullets. */
      on({ slotted: ':is(ul, ol, [role="list"])' }, [
        web([
          rule({
            alignItems: 'center',
            blockSize: '100%',
            display: 'flex',
            gap: hook.gap,
            listStyle: 'none',
            margin: token('space-none'),
            padding: token('space-none'),
          }),
          rule(
            { orientation: 'vertical' },
            { alignItems: 'stretch', blockSize: 'auto', flexDirection: 'column' },
          ),
        ]),
      ]),
      /* **A destination that folded takes no room on the row.** Important,
         because the base layer gives every link in the bar a `display`, and
         the page's rules outrank this sheet's for what is slotted. */
      on({ slotted: '[hidden]' }, [web([rule({ display: 'none !important' })])]),
      /* **The overflow button stands in the row as a destination does**: the
         same height, words, weight, and hover, with a caret after the words. */
      on('overflow', [
        web([
          rule({ alignItems: 'center', blockSize: '100%', display: 'flex', flex: '0 0 auto' }),
          rule({ part: { hidden: true } }, { display: 'none' }),
        ]),
      ]),
      on({ part: 'more', inner: '[hidden]' }, [web([rule({ display: 'none' })])]),
      on('more', [
        web([
          rule({
            alignItems: 'center',
            background: 'none',
            blockSize: '100%',
            border: 'none',
            borderRadius: hookOf('navigation-item', 'radius', token('radii-sm')),
            color: hookOf('navigation-item', 'color', token('color-foreground-muted')),
            cursor: 'pointer',
            display: 'inline-flex',
            fontFamily: token('font-sans'),
            fontSize: hookOf('navigation-item', 'font-size', token('text-sm')),
            fontWeight: hookOf('navigation-item', 'font-weight', token('weight-medium')),
            gap: token('space-2xs'),
            minBlockSize: token('size-control-sm'),
            paddingBlock: token('space-none'),
            paddingInline: [
              hookOf('navigation-item', 'padding-inline', token('space-sm')),
              token('space-xs'),
            ],
            position: 'relative',
            transition: list(
              ['background-color', token('duration-feedback'), token('easing-feedback')],
              ['color', token('duration-feedback'), token('easing-feedback')],
            ),
            whiteSpace: 'nowrap',
            zIndex: token('layer-raised'),
          }),
          rule({ hover: true }, washed),
          /* **On a touch screen the button keeps its drawn height**, as the
             destinations do, and reaches the target in a transparent box inside
             the taller bar. */
          rule(
            { coarsePointer: true, marker: { not: 'segmented' }, orientation: { not: 'vertical' } },
            { blockSize: token('size-control-sm') },
          ),
        ]),
      ]),
      on({ after: 'more' }, [
        web([
          rule(
            { coarsePointer: true, marker: { not: 'segmented' }, orientation: { not: 'vertical' } },
            {
              content: '""',
              insetBlock: quotient(difference('100%', token('size-target')), 2),
              insetInline: 0,
              position: 'absolute',
            },
          ),
        ]),
      ]),
      /* Open, the button keeps the wash it takes under the pointer. */
      on({ part: 'more', selector: ':host [part="more"]:where([aria-expanded="true"])' }, [
        web([rule(washed)]),
      ]),
      on('more', [
        web([
          rule({ active: true }, { backgroundColor: token('color-press') }),
          /* Naming the current destination, it reads as the current one does. */
          rule(
            { part: { 'data-current': true } },
            {
              color: hookOf('navigation-item', 'current-color', token('color-foreground')),
              fontWeight: hookOf(
                'navigation-item',
                'current-font-weight',
                token('weight-semibold'),
              ),
            },
          ),
          /* The ring turns inward, as a link's does, because the bar has no
             room to draw it outside. */
          rule(
            { focusVisible: true },
            {
              outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
              outlineOffset: product(token('size-focus-offset'), '-1'),
            },
          ),
          /* Too narrow for words, the button is a square around a glyph, as
             App Header's toggle is. */
          rule(
            { part: { 'data-compact': true } },
            {
              inlineSize: token('size-control-sm'),
              justifyContent: 'center',
              paddingInline: token('space-none'),
            },
          ),
        ]),
      ]),
      /* **The caret flips as its menu opens**, as Select's and Megamenu's do. */
      on('more-mark', [web([rule(tight), rule(flipping)])]),
      on({ region: 'more-icon', slotted: '*' }, [web([rule(tight), rule(flipping)])]),
      on(
        {
          part: 'more-mark',
          selector: '[part="more"][aria-expanded="true"] [part="more-mark"]',
        },
        [web([rule({ scale: '1 -1' })])],
      ),
      on(
        {
          part: 'more-mark',
          selector: '[part="more"][aria-expanded="true"] ::slotted([slot="more-icon"])',
        },
        [web([rule({ scale: '1 -1' })])],
      ),
      on('more-glyph', [web([rule(glyph)])]),
      on({ region: 'menu-icon', slotted: '*' }, [web([rule(glyph)])]),
      /* Behind the destinations and out of flow, so moving it reflows nothing. */
      on('indicator', [
        rule({
          /* **A `surface-sunken` pill**, a step past the 5% wash a link takes
             under the pointer. The selected wash was tried in its place, since
             the pill measures 1.05:1 on a dark glass header, and the owner
             chose the pill from before the rounds, November 10, 2026. */
          backgroundColor: hook.indicatorColor(token('color-surface-sunken')),
          blockSize: measured('indicator-block-size', 0),
          borderRadius: hook.indicatorRadius(token('radii-sm')),
          boxShadow: hook.indicatorShadow('none'),
          inlineSize: measured('indicator-inline-size', 0),
          insetBlockStart: '50%',
          insetInlineStart: 0,
          opacity: 0,
          position: 'absolute',
          translate: [measured('indicator-x', 0), '-50%'],
          transition: list(
            ['translate', token('duration-normal'), token('easing-emphasized')],
            ['inline-size', token('duration-normal'), token('easing-emphasized')],
            ['opacity', token('duration-fast'), token('easing-standard')],
          ),
          zIndex: token('layer-base'),
        }),
        /* Hidden until it has somewhere to be, so it fades in rather than
           sliding from a wrong place on first paint. */
        rule({ part: { 'data-placed': true } }, { opacity: 1 }),
        /* Forced colors paint every fill Canvas: the mark keeps a Highlight
           edge, and an underline is a Highlight bar. */
        web([
          rule({ forcedColors: true }, { border: [token('border-thick'), 'solid', 'Highlight'] }),
        ]),
        /* A phone's mark travels by the measured place alone, so it stands at
           the destination's top where the web centers it on the bar. Each
           destination fills the bar, so the two are one place. */
        native([
          rule(
            { orientation: false, marker: { not: 'underlined' } },
            {
              insetBlockStart: 0,
              translate: [measured('indicator-x', 0), measured('indicator-y', 0)],
            },
          ),
        ]),
        rule(
          { orientation: 'vertical' },
          {
            insetBlockStart: 0,
            translate: [measured('indicator-x', 0), measured('indicator-y', 0)],
          },
        ),
        /* Underlined: a bar on the rule, where `Tabs` draws its own. */
        rule(
          { marker: 'underlined' },
          {
            backgroundColor: hook.indicatorColor(token('color-primary')),
            blockSize: hook.indicatorThickness,
            borderRadius: hook.indicatorRadius(token('radii-none')),
            insetBlockEnd: 0,
            insetBlockStart: 'auto',
            translate: [measured('indicator-x', 0), 0],
          },
        ),
        /* Segmented: a raised pill in the track, `Tabs`' token for token. */
        rule(
          { marker: 'segmented' },
          {
            backgroundColor: hook.indicatorColor(token('color-surface-overlay')),
            /* Toggle Group's thumb corner, as segmented Tabs take it. */
            borderRadius: hook.indicatorRadius(token('radii-inset')),
            boxShadow: hook.indicatorShadow(token('shadow-sm')),
          },
        ),
        /* Under `bleed` the thumb takes a row fill's corner, which the track's
           corner is derived from. */
        rule(
          { bleed: true, marker: 'segmented' },
          { borderRadius: hook.indicatorRadius(token('radii-sm')) },
        ),
        /* Down a column the bar stands along the inline end, which logical
           insets carry to the left in a right-to-left document. */
        rule(
          { orientation: 'vertical', marker: 'underlined' },
          {
            blockSize: measured('indicator-block-size', 0),
            inlineSize: hook.indicatorThickness,
            insetBlockStart: 0,
            insetInlineEnd: 0,
            insetInlineStart: 'auto',
            translate: [0, measured('indicator-y', 0)],
          },
        ),
        web([
          rule(
            { forcedColors: true, marker: 'underlined' },
            { backgroundColor: 'Highlight', border: 'none', forcedColorAdjust: 'none' },
          ),
        ]),
      ]),
      /* **The hover wash, as one shape that glides** from destination to
         destination while a mouse or pen moves along the bar, in place of each
         destination's own, which the web's base sheet takes away while the bar
         is gliding. Placed where the pointer arrives and faded in; it slides
         only once `data-gliding` says it has arrived, so it never slides in
         from where it was last. A phone has no pointer to follow. */
      on('highlight', [
        web([
          rule({
            backgroundColor: hookOf(
              'navigation-item',
              'hover-background-color',
              token('color-hover-subtle'),
            ),
            blockSize: measured('indicator-block-size', 0),
            borderRadius: hookOf('navigation-item', 'radius', token('radii-sm')),
            /* Shown here: the headless tier keeps it hidden, out of the row's layout. */
            display: 'block',
            inlineSize: measured('indicator-inline-size', 0),
            insetBlockStart: '50%',
            insetInlineStart: 0,
            opacity: 0,
            pointerEvents: 'none',
            position: 'absolute',
            transition: ['opacity', token('duration-feedback'), token('easing-feedback')],
            translate: [measured('indicator-x', 0), '-50%'],
            zIndex: token('layer-base'),
          }),
          rule(
            { bleed: true, marker: 'segmented' },
            { borderRadius: hookOf('navigation-item', 'radius', token('radii-sm')) },
          ),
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
                ['opacity', token('duration-feedback'), token('easing-feedback')],
              ),
            },
          ),
          rule(
            { orientation: 'vertical' },
            {
              insetBlockStart: 0,
              translate: [measured('indicator-x', 0), measured('indicator-y', 0)],
            },
          ),
          /* Toggle Group's thumb corner, as the segmented mark takes it. */
          rule(
            { marker: 'segmented' },
            { borderRadius: hookOf('navigation-item', 'radius', token('radii-inset')) },
          ),
        ]),
      ]),
      /* The overflow button's own wash goes too while the shape draws it,
         unless its menu is open, which it marks on its own. */
      on(
        {
          part: 'more',
          selector: ':host(:state(gliding)) [part="more"]:hover:not([aria-expanded="true"])',
        },
        [web([rule({ backgroundColor: 'transparent' })])],
      ),
      keyframes('navigation-edges', {
        '0%': { '--_navigation-fade-end': token('space-xl'), '--_navigation-fade-start': '0rem' },
        '5%, 95%': {
          '--_navigation-fade-end': token('space-xl'),
          '--_navigation-fade-start': token('space-xl'),
        },
        '100%': { '--_navigation-fade-end': '0rem', '--_navigation-fade-start': token('space-xl') },
      }),
    ]
  },
)
