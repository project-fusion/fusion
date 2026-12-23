import {
  difference,
  fn,
  inherited,
  list,
  measured,
  native,
  product,
  quotient,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/** The overshoot a reveal lets out past the panel's sides, so its shadow is not clipped. */
const out = product(token('space-xl'), '-1')

/**
 * Megamenu's styled tier.
 *
 * **The trigger is shaped as a destination of the bar**, quiet at rest, at
 * full strength under the pointer, and lit as the current destination while
 * its panel is open. The mark passed into `indicator` rests on its bottom
 * edge, which the panel hangs from.
 *
 * **The panel is the page's ground, revealed top to bottom**, laid out at
 * full size so nothing inside moves. On the web it is a card hung off the
 * trigger, its groups side by side in columns, that grows out of the corner
 * it hangs from; under `layout="band"`, and in a page narrower than
 * `band-below`, a band from edge to edge under the bar. **A phone draws the
 * band**: its layer stands under the trigger across the window. Narrow, the
 * groups stand in one column and the band scrolls to the bottom of the
 * window. Under reduced motion it arrives at once. Print leaves it out, and
 * is the web's.
 */
export default styles(
  root,
  {
    prefix: 'megamenu',
    hooks: {
      backdrop: 'none',
      backgroundColor: token('color-background'),
      borderColor: token('color-border-floating'),
      borderWidth: token('border-floating'),
      columnSize: '15rem',
      duration: token('duration-normal'),
      edge: token('space-xl'),
      fullSize: '80rem',
      gap: token('space-xl'),
      padding: token('space-md'),
      shadow: token('shadow-floating'),
      size: '52rem',
      triggerColor: token('color-foreground-muted'),
      triggerFontSize: token('text-sm'),
      triggerFontWeight: token('weight-medium'),
      triggerHoverColor: token('color-foreground'),
      triggerOpenBackgroundColor: token('color-hover'),
      triggerOpenColor: token('color-foreground'),
      triggerPaddingInline: token('space-xs'),
      triggerRadius: token('radii-sm'),
    },
    own: { megamenuCaret: null, megamenuDrift: null },
    stylesheet: 'megamenu/root/megamenu-root.generated.css',
  },
  ({ hook, on, own, rule }) => {
    /* **On Dialog's beat**, `normal`, arriving on `decelerate` and leaving on
       `accelerate`: it took `slow` and closed on the arrival curve. */
    const beat = hook.duration
    const opening = list(
      ['clip-path', beat, token('easing-decelerate')],
      ['display', beat, 'allow-discrete'],
      ['overlay', beat, 'allow-discrete'],
    )
    /* Under reduced motion the clip goes and the panel fades over `fade`; it
       appeared in one frame. The discrete pair stay: without them the panel
       sits in the top layer with nothing drawn. */
    const fading = list(
      ['opacity', token('duration-fade'), token('easing-standard')],
      ['display', token('duration-fade'), 'allow-discrete'],
      ['overlay', token('duration-fade'), 'allow-discrete'],
    )
    /* **The App Header's ground, so the panel continues the bar it hangs
       from**: the page's ground under an opaque bar, and glass under a glass
       one, which the bar publishes as `--_app-header-panel-*`. The owner
       decided this on November 12, 2026: a black panel under a glass bar read
       as a hole over the cards beneath it. Outside an App Header it is the
       page's ground, never a raised surface. A phone's bar passes the same
       to what it holds, as the web's inherit. */
    const fill = hook.backgroundColor(
      inherited('_app-header-panel-fill', token('color-background')),
    )
    const filter = hook.backdrop(inherited('_app-header-panel-backdrop', 'none'))
    const columns = fn('minmax', hook.columnSize, '1fr')
    const origin = measured('megamenu-origin', '0px')
    /* The band, from edge to edge under the bar: the header's ground, no
       edge, a shadow below only, the groups in tracks that line up row on
       row, and the page's measure held with padding. The web places it,
       fixed under the bar, and a phone's layer stands it under the trigger
       across the window. */
    const band = {
      backdropFilter: filter,
      backgroundColor: fill,
      border: 'none',
      borderRadius: token('radii-none'),
      boxShadow: token('shadow-md'),
      clipPath: fn('inset', [0, 0, '100%', 0]),
      display: 'grid',
      gridAutoFlow: 'row',
      gridTemplateColumns: fn('repeat', 'auto-fit', columns),
      inlineSize: 'auto',
      insetBlockStart: web(measured('megamenu-top', '100%')),
      insetInline: web(0),
      maxInlineSize: 'none',
      paddingBlock: [token('space-md'), token('space-xl')],
    }
    return [
      /* A box, unlike `Menu`: `Navigation` measures its marker against every
         destination, and positioned, so the indicator hangs off it. */
      on('host', [
        rule({ display: 'inline-flex', position: 'relative' }),
        rule({ print: true }, { display: 'none' }),
      ]),
      /* The mark of an open trigger: out of the row, centered on the trigger
         and resting on its bottom edge. */
      on('indicator', [
        rule({
          alignItems: 'flex-end',
          display: 'flex',
          insetBlock: 0,
          insetInline: 0,
          justifyContent: 'center',
          pointerEvents: 'none',
          position: 'absolute',
        }),
      ]),
      /* The base layer's link shape by hand. */
      on('trigger', [
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          boxSizing: 'border-box',
          alignItems: 'center',
          borderRadius: hook.triggerRadius,
          color: hook.triggerColor,
          display: 'inline-flex',
          fontFamily: token('font-sans'),
          fontSize: hook.triggerFontSize,
          fontWeight: hook.triggerFontWeight,
          gap: token('space-2xs'),
          minBlockSize: token('size-control-sm'),
          paddingInline: hook.triggerPaddingInline,
          position: 'relative',
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['color', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        rule({ hover: true }, { color: hook.triggerHoverColor }),
        /* Before the open rule, which holds over a press. */
        rule({ active: true }, { backgroundColor: token('color-press') }),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            /* Inside the trigger, so a ring in a tight bar is not cut by its neighbors. */
            outlineOffset: product(token('size-focus-offset'), '-1'),
          },
        ),
        /* Open reads like the current destination. */
        rule(
          { open: true },
          {
            backgroundColor: hook.triggerOpenBackgroundColor,
            color: hook.triggerOpenColor,
          },
        ),
        rule({ reducedMotion: true }, { transition: 'none' }),
      ]),
      /* The caret on the default trigger, flipped while the panel is open. */
      /* The caret says the word opens something, as a Select's does. **Sized
         from the word beside it**, which holds at `text-sm` whatever the
         density, so the caret holds too: the tight icon step grew it from 12
         to 20 across the three densities beside the same 13 pixel word. **1em
         rounded to an even size** on the web, 14 beside the 13 pixel word and
         centered on a whole pixel: at 1.2em, 16, the owner found it large
         beside the word, November 2026. A phone has no `round()`, and takes
         the word's em. */
      on('trigger-indicator', [
        web([rule({ own: { megamenuCaret: fn('round', '1em', '2px') } })]),
        native([rule({ own: { megamenuCaret: '1em' } })]),
        rule({
          blockSize: own.megamenuCaret,
          flex: '0 0 auto',
          inlineSize: own.megamenuCaret,
          transition: ['scale', token('duration-normal'), token('easing-emphasized')],
        }),
        /* **Flipped open, as Accordion's chevron is**, over the same beat: a
           half turn swung the caret through a sideways point on its way, which
           a flip crosses fast along `emphasized`. A phone flips from a written
           start. */
        native([rule({ scale: '1 1' })]),
        rule({ open: true }, { scale: '1 -1' }),
        rule({ reducedMotion: true }, { transition: 'none' }),
      ]),
      /* The press reaches `--helix-size-target`, in a transparent box, so nothing
         drawn moves. */
      on({ after: 'trigger' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      on('surface', [
        rule({
          backdropFilter: filter,
          backgroundColor: fill,
          /* **The floating edge every other panel draws** (the owner, December 17,
             2026: every overlay one surface). It was a hairline in the dark and
             nothing in the light, so a Megamenu and the Menu beside it had two
             edges. */
          border: [hook.borderWidth, 'solid', hook.borderColor],
          borderRadius: token('radii-floating'),
          boxShadow: hook.shadow,
          boxSizing: 'border-box',
          /* Laid out at full size and revealed top to bottom. */
          clipPath: fn('inset', [0, out, '100%', out]),
          display: 'grid',
          gap: hook.gap,
          gridAutoColumns: columns,
          gridAutoFlow: 'column',
          inlineSize: web('max-content'),
          margin: token('space-none'),
          maxInlineSize: web(fn('min', hook.size, difference('100%', product(hook.edge, 2)))),
          padding: hook.padding,
          transition: list(
            ['clip-path', beat, token('easing-accelerate')],
            ['display', beat, 'allow-discrete'],
            ['overlay', beat, 'allow-discrete'],
          ),
        }),
        rule({ open: true }, { clipPath: fn('inset', [0, out, out, out]), transition: opening }),
        rule({ startingStyle: true, open: true }, { clipPath: fn('inset', [0, out, '100%', out]) }),
        /* **A card grows out of its trigger**: both side insets start at the
           point where the trigger's middle falls across the card,
           `--megamenu-origin`, which the headless tier writes as it places the
           card, and open outwards and down from there. A card centered on the
           page has its trigger anywhere along its top, and growing from its own
           corner opened it from empty space. Without the property the point is
           the card's left edge. A band sweeps down across its whole width. */
        web([
          rule(
            { layout: { not: 'band' } },
            {
              clipPath: fn('inset', [0, difference('100%', origin), '100%', origin]),
            },
          ),
          rule(
            { open: true, layout: { not: 'band' } },
            { clipPath: fn('inset', [0, out, out, out]), transition: opening },
          ),
          rule(
            { startingStyle: true, open: true, layout: { not: 'band' } },
            { clipPath: fn('inset', [0, difference('100%', origin), '100%', origin]) },
          ),
        ]),
        /* A band from edge to edge, under `layout="band"` and in a narrow
           page. */
        rule([{ layout: 'band' }, { narrow: true }], {
          ...band,
          web: {
            paddingInline: fn(
              'max',
              token('space-xl'),
              quotient(difference('100%', hook.fullSize), 2),
            ),
            position: 'fixed',
          },
        }),
        rule(
          [
            { open: true, layout: 'band' },
            { narrow: true, open: true },
          ],
          {
            clipPath: fn('inset', [0, 0, out, 0]),
          },
        ),
        rule(
          [
            { startingStyle: true, open: true, layout: 'band' },
            { startingStyle: true, narrow: true, open: true },
          ],
          { clipPath: fn('inset', [0, 0, '100%', 0]) },
        ),
        /* A phone draws the band whatever the layout, which its layer
           stands under the trigger across the window. */
        native([
          rule({ ...band, paddingInline: token('space-xl') }),
          rule({ open: true }, { clipPath: fn('inset', [0, 0, out, 0]) }),
          rule({ startingStyle: true, open: true }, { clipPath: fn('inset', [0, 0, '100%', 0]) }),
        ]),
        /* A column does not shrink past `--megamenu-column-size`, so in a
           narrow page the groups stand in one column, to the bottom of the
           window less where the band starts and a margin. */
        rule(
          { narrow: true },
          {
            gridAutoFlow: 'row',
            gridTemplateColumns: '1fr',
            overflowY: 'auto',
            web: { overscrollBehavior: 'contain' },
            paddingInline: token('space-md'),
          },
        ),
        web([
          rule(
            { narrow: true },
            {
              maxBlockSize: difference(
                difference('100dvh', measured('megamenu-top', '0px')),
                token('space-xl'),
              ),
            },
          ),
        ]),
        native([
          rule(
            { narrow: true },
            {
              maxBlockSize: difference(
                measured('floating-available-block-size', '100dvh'),
                token('space-xl'),
              ),
            },
          ),
        ]),
        rule({ reducedMotion: true }, { clipPath: 'none', transition: fading }),
        rule({ open: false, reducedMotion: true }, { opacity: 0 }),
        rule({ open: true, reducedMotion: true }, { transition: fading }),
        rule({ open: true, reducedMotion: true, startingStyle: true }, { opacity: 0 }),
        /* **At the weight of the corner rules too**, which outranked the rules
           above, so a card still opened on its clip under reduced motion. */
        web([
          rule(
            [
              { layout: { not: 'band' }, reducedMotion: true },
              { layout: { not: 'band' }, open: true, reducedMotion: true },
            ],
            {
              clipPath: fn('inset', [0, out, out, out]),
            },
          ),
          rule(
            { layout: { not: 'band' }, open: true, reducedMotion: true },
            { transition: fading },
          ),
        ]),
        web([rule({ supports: 'not (overlay: auto)' }, { transitionBehavior: 'normal' })]),
      ]),
      /* **One panel handing over to the next, as the reader moves along the
         bar.** Opened on its own, a panel draws down as a curtain; handed
         over, a second curtain closing as the next one opens read as the bar
         flickering. So a panel that takes over skips the curtain, already its
         full size, and settles in from the side the reader moved from as the
         one it replaces fades out toward the side they moved to, by the
         states the headless tier publishes. On `transform`, because the card
         is placed through `translate`. A band spans the page, so it
         crossfades where it stands. Only where the reader has not asked for
         less movement: the panel simply changes there, as an opened one does.
         Written out: the vocabulary names no `:popover-open`. A phone opens
         each panel as it opens one on its own. */
      on('host', [
        web([
          rule({ own: { megamenuDrift: token('space-xl') } }),
          rule({ dir: 'rtl' }, { own: { megamenuDrift: product(token('space-xl'), '-1') } }),
        ]),
      ]),
      on(
        {
          part: 'surface',
          selector:
            ':host([layout="band"]:is(:state(from-end), :state(from-start), :state(to-end), :state(to-start))) [part="surface"], :host(:is(:state(from-end), :state(from-start), :state(to-end), :state(to-start))) [part="surface"]:not(:popover-open)',
        },
        [
          web([
            rule(
              { reducedMotion: false },
              {
                transition: list(
                  ['opacity', beat, token('easing-standard')],
                  ['transform', beat, token('easing-decelerate')],
                  ['display', beat, 'allow-discrete'],
                  ['overlay', beat, 'allow-discrete'],
                ),
              },
            ),
          ]),
        ],
      ),
      on(
        {
          part: 'surface',
          selector:
            ':host(:is(:state(to-end), :state(to-start))) [part="surface"]:not(:popover-open)',
        },
        [
          web([
            rule(
              { reducedMotion: false },
              { clipPath: fn('inset', [0, out, out, out]), opacity: 0 },
            ),
          ]),
        ],
      ),
      on(
        {
          part: 'surface',
          selector: ':host(:state(to-start)) [part="surface"]:not(:popover-open)',
        },
        [
          web([
            rule(
              { reducedMotion: false },
              { transform: fn('translateX', product(own.megamenuDrift, '-1')) },
            ),
          ]),
        ],
      ),
      on(
        { part: 'surface', selector: ':host(:state(to-end)) [part="surface"]:not(:popover-open)' },
        [web([rule({ reducedMotion: false }, { transform: fn('translateX', own.megamenuDrift) })])],
      ),
      on({ part: 'surface', selector: ':host(:state(from-end)) [part="surface"]:popover-open' }, [
        web([
          rule(
            { reducedMotion: false, startingStyle: true },
            { opacity: 0, transform: fn('translateX', own.megamenuDrift) },
          ),
        ]),
      ]),
      on({ part: 'surface', selector: ':host(:state(from-start)) [part="surface"]:popover-open' }, [
        web([
          rule(
            { reducedMotion: false, startingStyle: true },
            { opacity: 0, transform: fn('translateX', product(own.megamenuDrift, '-1')) },
          ),
        ]),
      ]),
      on(
        {
          part: 'surface',
          selector:
            ':host([layout="band"]:is(:state(to-end), :state(to-start))) [part="surface"]:not(:popover-open), :host(:state(narrow):is(:state(to-end), :state(to-start))) [part="surface"]:not(:popover-open)',
        },
        [
          web([
            rule(
              { reducedMotion: false },
              { clipPath: fn('inset', [0, 0, out, 0]), transform: 'none' },
            ),
          ]),
        ],
      ),
      on(
        {
          part: 'surface',
          selector:
            ':host([layout="band"]:is(:state(from-end), :state(from-start))) [part="surface"]:popover-open, :host(:state(narrow):is(:state(from-end), :state(from-start))) [part="surface"]:popover-open',
        },
        [web([rule({ reducedMotion: false, startingStyle: true }, { transform: 'none' })])],
      ),
      /* Every rule giving the panel a display overrules the UA's own hide. */
      on('surface', [web([rule({ part: { hidden: true } }, { display: 'none' })])]),
    ]
  },
)
