import glassPress from '../../../fragments/glass-press.js'
import { oneOf } from '../../../render.js'
import {
  first,
  fn,
  hookOf,
  list,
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
 * Card's styled tier.
 *
 * **The host is the surface**: a grid of one column, with one inset for every
 * region so they narrow together, packed at the top with the slack at the
 * bottom. The media is the one region that escapes the inset.
 *
 * **A lift in the light, and a hairline in the dark**, under `elevated`,
 * because a shadow is a light-mode device. `filled` is told apart by its own
 * color, and `plain` has no frame. **`outlined` is an edge and no fill**, so the
 * page shows through, and an unset card keeps its fill inside the same edge. A
 * `material` comes after and still sets the fill.
 *
 * **Served, the actions stand at the end of their line already.** Before the
 * element is defined there is no row around them, so the card is a grid of
 * two columns. A phone's view is never undefined, and draws none of it.
 *
 * **What a card holds steps off it**: inside an elevated card, in dark, the
 * surfaces, the overlay and the lines restate themselves a step above its
 * fill, as Dialog's do, and inside an unset or filled card the lines and the
 * filled wash do. Nothing inside is rounder than the small radius. A ghost
 * button among the actions stands its words on the card's inset.
 *
 * **Glass is a pair**: a backdrop filter behind a translucent ground, which a
 * phone draws through expo-blur, as the native README says.
 */
export default styles(
  root,
  {
    prefix: 'card',
    hooks: {
      align: 'start',
      backdrop: null,
      backgroundColor: null,
      borderColor: token('color-border'),
      borderWidth: token('border-surface'),
      color: token('color-foreground-muted'),
      gap: token('space-field'),
      headingColor: token('color-foreground'),
      lineHeight: token('leading-normal'),
      mediaBlockSize: 'auto',
      mediaFit: 'cover',
      mediaSize: '12rem',
      padding: token('space-control'),
      radius: token('radii-md'),
      shadow: token('shadow-surface'),
    },
    own: {
      cardCorner: null,
      cardElevated: null,
      cardFill: null,
      cardGap: null,
      cardGround: null,
      cardInset: null,
      cardLine: null,
      cardMedia: null,
      cardNest: null,
      cardOverlay: null,
      cardRaised: null,
      cardSurface: null,
      headingInk: null,
    },
    props: {
      material: oneOf(['clear', 'frosted', 'glass', 'transparent']),
      orientation: oneOf(['horizontal', 'vertical']),
      separation: oneOf(['elevated', 'filled', 'outlined', 'plain']),
    },
    stylesheet: 'card/root/card-root.generated.css',
  },
  ({ hook, include, on, own, rule, variants }) => [
    include(glassPress),
    on('host', [
      rule({
        backgroundColor: hook.backgroundColor(token('color-surface')),
        border: [hook.borderWidth, 'solid', hook.borderColor],
        borderRadius: own.cardCorner,
        boxShadow: hook.shadow,
        color: hook.color,
        alignContent: hook.align,
        display: 'grid',
        gap: own.cardGap,
        gridTemplateColumns: 'minmax(0, 1fr)',
        lineHeight: hook.lineHeight,
        /* It clips a long unbroken word too, so the word breaks. */
        overflow: 'hidden',
        web: { overflowWrap: 'anywhere' },
        padding: own.cardInset,
        transition: list(
          ['border-color', token('duration-feedback'), token('easing-feedback')],
          ['box-shadow', token('duration-feedback'), token('easing-feedback')],
        ),
        own: {
          cardCorner: hook.radius,
          cardFill: hook.backgroundColor(token('color-surface')),
          cardGap: hook.gap,
          cardInset: hook.padding,
          cardLine: token('color-border'),
          cardOverlay: token('color-surface-overlay'),
          cardMedia: hook.mediaSize,
          headingInk: hook.headingColor,
        },
      }),
      variants('separation', {
        elevated: {
          /* A hairline of the ink under the lift in light, so a white card on a white
             page has an edge; dark draws its own border. */
          '--card-shadow': list(
            [0, 0, 0, token('border-thin'), scheme(token('color-wash-md'), 'transparent')],
            token('shadow-md'),
          ),
          /* **In dark, the floating edge**, lighter than the fill whatever rung it is
             on: the page's line drew a dark ring round an elevated card in a Dialog. */
          borderColor: scheme('transparent', token('color-border-floating')),
        },
        /* `surface-filled`, a wash that steps off whatever the card is on, and again
           inside another filled card. */
        filled: {
          '--card-shadow': 'none',
          backgroundColor: hook.backgroundColor(token('color-surface-filled')),
          borderColor: 'transparent',
        },
        outlined: { backgroundColor: hook.backgroundColor('transparent') },
        plain: {
          '--card-shadow': 'none',
          backgroundColor: 'transparent',
          borderColor: 'transparent',
        },
      }),
      /* Served, before the element is defined: two columns, the actions in
         the second, beside what they belong to. */
      rule(
        { defined: false },
        { columnGap: token('space-none'), gridTemplateColumns: 'minmax(0, 1fr) auto' },
      ),
      /* Sideways: the same stack, with the media out of flow beside it. */
      rule(
        { orientation: 'horizontal' },
        { paddingInlineStart: sum(own.cardMedia, own.cardInset), position: 'relative' },
      ),
      rule({ reducedMotion: true }, { transition: 'none' }),
      /* Full ink: muted ink over a busy page falls under 4.5:1 through glass. `clear`,
         the most see-through, is for controls over a photo or a video. */
      rule(
        { material: ['glass', 'clear'] },
        {
          backdropFilter: hook.backdrop(token('material-backdrop')),
          backgroundColor: hook.backgroundColor(token('material-panel')),
        },
      ),
      variants('material', {
        frosted: {
          backdropFilter: hook.backdrop(fn('blur', token('material-blur-lg'))),
          backgroundColor: hook.backgroundColor(token('material-translucent-strong')),
        },
        transparent: { backdropFilter: 'none', backgroundColor: 'transparent' },
      }),
      /* Elevated, in dark **a step above the overlay rung**, 0.025 of lightness
         over it: #1e1e1e on the page, 1.08 above a filled card's #161616. From the
         overlay rung, which each panel and well below restates, so the step holds
         inside them (the owner, November 4, 2026). **In light, the overlay rung as
         well**, white, set apart by its ring and its shadow: at `surface` it was
         #fafafa on a white page, darker than its ground. */
      web([
        rule(
          { separation: 'elevated' },
          {
            own: {
              cardElevated: scheme(
                own.cardNest(token('color-surface-overlay')),
                fn('oklch', ['from', token('color-surface-overlay'), sum('l', 0.025), 'c', 'h']),
              ),
              cardGround: hook.backgroundColor(own.cardElevated),
              cardRaised: token('color-surface-raised'),
              cardSurface: token('color-surface'),
            },
            backgroundColor: hook.backgroundColor(own.cardElevated),
          },
        ),
        /* **A filled card's steps are taken from the raised rung as it stands
           outside**, since its own fill is a wash with no color of its own:
           the raised rung sits on or a code above that wash on the page, in a
           well, in a panel, and in another card, so nothing stepped from it
           falls under the card. */
        rule(
          { material: false, separation: 'filled' },
          {
            own: {
              cardGround: hook.backgroundColor(token('color-surface-raised')),
              cardRaised: token('color-surface-raised'),
              cardSurface: token('color-surface'),
            },
          },
        ),
      ]),
      /* The lift is a shadow, which printers drop into a gray smear, and the
         edge carries it. */
      rule({ print: true }, { backgroundColor: 'transparent', boxShadow: 'none' }),
    ]),
    /* Media runs edge to edge, outside the inset. */
    on({ region: 'media', slotted: '*' }, [
      rule({
        blockSize: hook.mediaBlockSize,
        display: 'block',
        inlineSize: sum('100%', product(own.cardInset, 2)),
        margin: product(own.cardInset, '-1'),
        marginBlockEnd: 0,
        objectFit: hook.mediaFit,
      }),
      rule(
        { mediaPlacement: 'end' },
        { marginBlockEnd: product(own.cardInset, '-1'), marginBlockStart: 0, order: 1 },
      ),
      rule(
        { orientation: 'horizontal' },
        {
          blockSize: '100%',
          inlineSize: own.cardMedia,
          insetBlock: 0,
          insetInlineStart: 0,
          margin: token('space-none'),
          position: 'absolute',
        },
      ),
    ]),
    /* The header reads as the card's own voice. */
    on({ region: 'header', slotted: '*' }, [
      rule({ color: own.headingInk }),
      rule({ within: 'header-row' }, { flex: '1 1 auto', minInlineSize: 0 }),
    ]),
    /* **One row of actions however many are passed in**, as Dialog groups them:
       each was a grid item of its own. Only while the card has a footer, or the
       empty slot would take a row and a gap of its own. */
    on({ region: 'footer' }, [
      rule(
        { filled: 'footer' },
        {
          display: 'flex',
          flexWrap: 'wrap',
          gap: token('space-xs'),
          justifyContent: 'flex-end',
          minInlineSize: 0,
        },
      ),
    ]),
    on({ region: 'footer', slotted: '*' }, [
      rule({ justifySelf: 'end' }),
      /* In its row, the footer sits on the row's center line, where a phone
         would read `justify-self` as an alignment across the row. */
      native([rule({ within: 'footer-row' }, { justifySelf: 'auto' })]),
    ]),
    /* A line of its own, with its actions at the end, which a narrow card
       puts under what they belong to. */
    on(
      ['header-row', 'footer-row'],
      [
        rule({
          alignItems: 'center',
          display: 'flex',
          flexWrap: 'wrap',
          gap: own.cardGap,
          minInlineSize: 0,
        }),
      ],
    ),
    /* **The slot takes the margin, and its controls sit together in it**: each
       took `auto` for itself, so with two the first stranded mid-row. */
    on({ region: 'footer-actions' }, [
      rule(
        { within: 'footer-row' },
        { display: 'flex', flexWrap: 'wrap', gap: token('space-xs'), marginInlineStart: 'auto' },
      ),
    ]),
    on({ region: '*', slotted: '*' }, [rule({ defined: false }, { gridColumn: '1 / -1' })]),
    on({ region: ['header', 'footer'], slotted: '*' }, [
      rule({ defined: false }, { gridColumn: 1 }),
    ]),
    /* The actions are always in a row of their own, where `justify-self`
       places nothing: the web keeps it from before rows were drawn. Last, so
       their place before the upgrade stands over every region's and the
       footer row's. */
    on({ region: ['header-actions', 'footer-actions'], slotted: '*' }, [
      rule({ flex: 'none' }),
      web([rule({ justifySelf: 'end' })]),
      rule({ defined: false }, { alignSelf: 'center', gridColumn: 2, marginInlineStart: hook.gap }),
    ]),
    /* What the card holds steps off it in dark, its rungs a step above the fill. */
    on({ region: '*' }, [
      web([
        rule(
          { separation: 'elevated' },
          {
            own: { cardNest: own.cardOverlay },
            '--helix-color-surface-overlay': scheme(
              own.cardOverlay,
              mix(token('color-foreground'), 12, own.cardGround),
            ),
            '--helix-color-surface-raised': scheme(
              own.cardRaised,
              mix(token('color-foreground'), 9, own.cardGround),
            ),
            '--helix-color-surface': scheme(
              own.cardSurface,
              mix(token('color-foreground'), 3, own.cardGround),
            ),
            '--helix-color-surface-filled': scheme(
              token('color-wash-sm'),
              mix(token('color-foreground'), 6, 'transparent'),
            ),
            '--helix-color-border': scheme(
              mix(token('color-foreground'), 7, own.cardGround),
              mix(token('color-foreground'), 12, own.cardGround),
            ),
          },
        ),
        rule(
          { material: false, separation: false },
          {
            own: { cardNest: own.cardOverlay },
            '--helix-color-border': scheme(
              mix(token('color-foreground'), 7, own.cardFill),
              mix(token('color-foreground'), 14, own.cardFill),
            ),
            '--helix-color-surface-overlay': scheme(
              own.cardOverlay,
              mix(token('color-foreground'), 12, own.cardFill),
            ),
            '--helix-color-surface-filled': scheme(
              token('color-wash-sm'),
              mix(token('color-foreground'), 6, 'transparent'),
            ),
          },
        ),
        /* **In dark, what stands on a filled card steps up from it, as it
           does on an elevated one**: 3% of the ink for a card, 9% for the
           raised rung, and 12% for an overlay, with an elevated card a step
           above that and a filled card's wash at 6%. The page's rungs left a
           default card inside at #0c0c0c, a hole in the #161616 card, and an
           elevated card at #1e1e1e under a filled one at #2a2a2a. Light keeps
           its rungs, and an elevated card inside takes the overlay rung. */
        rule(
          { material: false, separation: 'filled' },
          {
            own: { cardNest: own.cardOverlay },
            '--helix-color-surface-overlay': scheme(
              own.cardOverlay,
              mix(token('color-foreground'), 12, own.cardGround),
            ),
            '--helix-color-surface-raised': scheme(
              own.cardRaised,
              mix(token('color-foreground'), 9, own.cardGround),
            ),
            '--helix-color-surface': scheme(
              own.cardSurface,
              mix(token('color-foreground'), 3, own.cardGround),
            ),
            '--helix-color-surface-filled': scheme(
              token('color-wash-sm'),
              mix(token('color-foreground'), 6, 'transparent'),
            ),
            '--helix-color-border': scheme(
              mix(token('color-foreground'), 5, own.cardLine),
              mix(token('color-foreground'), 6, own.cardLine),
            ),
          },
        ),
        /* Nothing inside is rounder than the small radius, or than the card. */
        rule(
          { separation: { not: 'plain' } },
          { '--helix-radii-md': fn('min', token('radii-sm'), own.cardCorner) },
        ),
      ]),
    ]),
    /* A ghost button among the actions stands its words on the card's inset. */
    on(
      {
        region: ['footer', 'header-actions', 'footer-actions'],
        slotted: 'helix-button[emphasis="ghost"]',
      },
      [
        web([
          rule({
            marginInlineEnd: product(
              first(hookOf('button', 'padding-inline'), token('space-control')),
              '-1',
            ),
          }),
        ]),
      ],
    ),
    on({ region: 'footer', slotted: 'helix-button[emphasis="ghost"]' }, [
      web([
        rule(
          { within: 'footer-row' },
          /* **Moved where it is drawn, not where it is laid out**: a negative margin
             came off the footer's own width and cut a lone ghost button's label. */
          {
            insetInlineStart: product(
              first(hookOf('button', 'padding-inline'), token('space-control')),
              '-1',
            ),
            marginInline: 0,
            position: 'relative',
          },
        ),
      ]),
    ]),
  ],
)
