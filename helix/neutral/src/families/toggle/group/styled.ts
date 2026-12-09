import field from '../../../fragments/field.js'
import fieldStacked from '../../../fragments/field-stacked.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  first,
  fn,
  hookOf,
  list,
  measured,
  native,
  product,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import group from './headless.js'

/**
 * Toggle Group's styled tier.
 *
 * **The host is the stack**: a label, the row that holds the track, and one
 * line under it. The track gives its toggles the row's height and its corners
 * through private values, `toggle-height` and `toggle-radius`, which each
 * toggle reads.
 *
 * **One indicator travels to the chosen toggle**, measured from its box.
 * Where several can be pressed, it stays hidden and each pressed toggle
 * carries the indicator's fill. On the web that is a `::slotted()` rule on
 * the toggle's state; a phone's toggle reads the fill from private values the
 * track sets, as it reads the hover reset only a group has.
 */
export default styles(
  group,
  {
    prefix: 'toggle-group',
    hooks: ({ own }) => ({
      backgroundColor: token('color-surface-sunken'),
      borderColor: token('color-border'),
      hoverBackgroundColor: token('color-hover-subtle'),
      indicatorColor: own.indicatorSurface,
      indicatorShadow: token('shadow-sm'),
      itemRadius: null,
      radius: token('radii-sm'),
    }),
    own: {
      indicatorEdge: null,
      indicatorSurface: null,
      toggleHeight: null,
      toggleHoverSurface: null,
      togglePressedShadow: null,
      togglePressedSurface: null,
      toggleRadius: null,
      toggleRadiusHooked: null,
    },
    props: { separation: oneOf(['plain']) },
    stylesheet: 'toggle/group/toggle-group.generated.css',
  },
  ({ hook, include, on, own, rule }) => [
    include(field),
    include(fieldStacked),
    on('host', [
      rule({
        display: 'inline-flex',
        flexDirection: 'column',
        gap: token('space-2xs'),
        /* A label longer than its segment cuts inside it, so the group stays in its
           column. */
        maxInlineSize: '100%',
      }),
      rule({ labelPlacement: 'start' }, { alignItems: 'start' }),
    ]),
    /* The label inside the track, with a rule after it. Ahead of the rule,
       which is the track's `::before` on the web, and ahead of the toggles. The
       padding is what held the word up, so it goes, and the word centers on
       the toggles' words. */
    on('label', [
      rule(
        { labelPlacement: 'start' },
        {
          alignSelf: 'center',
          marginBlock: 0,
          order: '-2',
          paddingBlock: 0,
          paddingInlineStart: token('space-xs'),
          whiteSpace: 'nowrap',
        },
      ),
    ]),
    /* The rule, on the track: sixty percent of the row the toggles fill,
       which is a length where the track's own height is not. */
    on({ before: 'track' }, [
      web([
        rule(
          { labelPlacement: 'start' },
          {
            alignSelf: 'center',
            backgroundColor: token('color-border'),
            blockSize: product(own.toggleHeight, 0.6),
            content: '""',
            flex: 'none',
            inlineSize: token('border-thin'),
            marginInline: token('space-xs'),
            order: '-1',
          },
        ),
      ]),
    ]),
    on('track', [
      rule({
        display: 'inline-flex',
        /* It grows inside the row, which is always what holds it. */
        flex: '1 1 auto',
        maxInlineSize: '100%',
        minInlineSize: 0,
        position: 'relative',
        /* It wraps, so a group with more labels than room keeps every toggle
           in reach. */
        alignContent: 'flex-start',
        flexWrap: 'wrap',
        /* The height of a control, as a floor: a wrapped track is two rows. */
        minBlockSize: token('size-control'),
        padding: token('space-2xs'),
        own: {
          toggleHeight: difference(token('size-control'), product(token('space-2xs'), 2)),
          /* No track, so nothing to be concentric with. */
          toggleRadius: hook.itemRadius(token('radii-sm')),
          /* And no groove either, which decides the indicator's color. In dark every surface
             above the page is the same 0.21, so a fill would vanish on a card or in a
             dialog. A wash holds a step from any ground. **In light it is the
             selected wash**, a lone Toggle's: the raised surface stood 1.09:1 on a
             white page, and the chosen segment was told by its shadow alone (round 18). */
          indicatorSurface: scheme(token('color-selected'), token('color-press')),
          /* **And an edge at 3:1, because a fill cannot reach it.** With no track
             the fill alone says which segment is chosen, and WCAG 1.4.11 asks 3:1
             of that; a fill that dark would leave its words short of 4.5. The
             subtle ink an unchecked Checkbox takes, inside the marker so nothing
             moves. A framed group, whose groove sets the marker apart, draws none. */
          indicatorEdge: ['inset', 0, 0, 0, token('border-thin'), token('color-foreground-subtle')],
        },
      }),
      /* A framed track, concentric: the outer radius less the border. */
      rule(
        { separation: false },
        {
          backgroundColor: hook.backgroundColor,
          border: [token('border-surface'), 'solid', hook.borderColor],
          boxShadow: token('shadow-surface'),
          borderRadius: hook.radius,
          own: {
            /* Concentric, the inset corner Tabs and Navigation take, never
               squarer than 2 pixels or half the track's corner where a page
               rounds the track through `--toggle-group-radius`. */
            toggleRadiusHooked: fn(
              'max',
              fn('min', product(hookOf('toggle-group', 'radius'), 0.5), '2px'),
              difference(
                difference(hookOf('toggle-group', 'radius'), token('border-thin')),
                token('space-2xs'),
              ),
            ),
            toggleRadius: hook.itemRadius(first(own.toggleRadiusHooked, token('radii-inset'))),
            /* The border joins the padding in what the row gives back. */
            toggleHeight: difference(
              token('size-control'),
              product(sum(token('space-2xs'), token('border-thin')), 2),
            ),
            /* A groove, so the indicator is over it. In dark the shadow that lifts the
               indicator in light does not show, and `overlay` on `sunken` measured 1.06:1,
               fainter than the 1.38:1 of the hover wash on an unselected segment. The press
               wash is 1.84:1, a step past hover, on any track color. */
            indicatorSurface: scheme(token('color-surface-overlay'), token('color-press')),
            indicatorEdge: [0, 0, '#0000'],
          },
        },
      ),
      /* Wrong, and the strip says so. */
      rule(
        { invalid: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-danger')],
          outlineOffset: product(token('size-focus-offset'), '-1'),
        },
      ),
      /* A column: the toggles stack at their own height and the track does not wrap. */
      rule(
        { orientation: 'vertical' },
        { alignItems: 'stretch', flexDirection: 'column', flexWrap: 'nowrap' },
      ),
      /* What a phone's toggle reads of the group: no wash under a finger, since
         the indicator is the one surface, and, where several can be pressed,
         the indicator's fill on each pressed toggle. */
      native([
        rule({ own: { toggleHoverSurface: 'transparent' } }),
        rule(
          { selectionMode: 'multiple' },
          {
            own: {
              togglePressedSurface: hook.indicatorColor,
              togglePressedShadow: list(own.indicatorEdge([0, 0, '#0000']), hook.indicatorShadow),
            },
          },
        ),
      ]),
    ]),
    /* The toggles share the row, each at its own width and the row's height. */
    on({ slotted: 'helix-toggle' }, [
      rule({ blockSize: own.toggleHeight, flex: '1 1 auto', minInlineSize: 0 }),
      rule({ orientation: 'vertical' }, { flex: '0 0 auto' }),
      /* **Pressed and released in a beat**, where several can be pressed and
         no marker travels to say it: the item's fill and lift come and go
         over `fast` instead of in one frame. */
      web([
        rule(
          { selectionMode: 'multiple' },
          {
            transition: list(
              ['background-color', token('duration-feedback'), token('easing-feedback')],
              ['box-shadow', token('duration-feedback'), token('easing-feedback')],
            ),
          },
        ),
      ]),
    ]),
    /* The marker's look, which a pressed toggle shares where several can be
       pressed, since one marker cannot travel to two places. */
    on('indicator', [
      /* The track always sets the radius, and the marker and the items
         inherit it there. The shadow is the travelling marker's below, and
         the web's fill is the lens below it: a phone draws this one. */
      rule({ borderRadius: own.toggleRadius }),
      native([rule({ backgroundColor: hook.indicatorColor })]),
      /* **One marker that travels**, and on a glass or clear surface a lens:
         it lets `material-thumb-through` of the track through, filtered by
         `material-thumb-backdrop`, and while it moves, from `data-moving`
         until it arrives, it swells by `material-thumb-scale` and brightens
         as a pressed glass control does. The group has no material of its
         own: the surface it sits on turns these on. **Placed where it is,
         and carried only to a new item**: a marker that moved on every
         placement swept from 144.6 to 46.1 pixels wide on load (round 19). */
      rule({
        blockSize: measured('indicator-block-size', 0),
        boxShadow: list(
          own.indicatorEdge([0, 0, '#0000']),
          token('material-thumb-highlight'),
          hook.indicatorShadow,
        ),
        inlineSize: measured('indicator-inline-size', 0),
        insetBlockStart: 0,
        insetInlineStart: 0,
        position: 'absolute',
        translate: [measured('indicator-x', 0), measured('indicator-y', 0)],
        transition: list(
          ['opacity', token('duration-fast'), token('easing-standard')],
          ['scale', token('duration-slow'), token('easing-spring')],
          ['box-shadow', token('duration-feedback'), token('easing-feedback')],
        ),
        zIndex: token('layer-base'),
      }),
      web([
        rule({
          backdropFilter: token('material-thumb-backdrop'),
          backgroundColor: hook.indicatorColor(
            fn(
              'color-mix',
              ['in', 'oklab'],
              [own.indicatorSurface, difference('100%', token('material-thumb-through'))],
              'transparent',
            ),
          ),
        }),
      ]),
      rule(
        { part: { 'data-moving': true } },
        {
          boxShadow: list(
            own.indicatorEdge([0, 0, '#0000']),
            token('material-thumb-press-highlight'),
            hook.indicatorShadow,
          ),
          scale: token('material-thumb-scale'),
          transition: list(
            ['translate', token('duration-normal'), token('easing-emphasized')],
            ['inline-size', token('duration-normal'), token('easing-emphasized')],
            ['opacity', token('duration-fast'), token('easing-standard')],
            ['scale', token('duration-slow'), token('easing-spring')],
            ['box-shadow', token('duration-feedback'), token('easing-feedback')],
          ),
        },
      ),
      /* Hidden until it has somewhere to be. */
      rule({ part: { 'data-placed': false } }, { opacity: 0 }),
      /* Forced colors paint every background Canvas, so a mark drawn as one
         disappears and a chosen control looks like the others. Measured in Chromium
         on October 31, 2026. */
      rule({ forcedColors: true }, { backgroundColor: 'Highlight', forcedColorAdjust: 'none' }),
    ]),
    /* **The hover wash, one element that glides from item to item** as
       segmented Tabs and Navigation draw theirs, in place of each item's own,
       which the web's base sheet takes away inside a group. Placed where the
       pointer arrives and faded in; it slides only once `data-gliding` says it
       has arrived, so it never slides in from where it was last. Behind the
       marker, which comes after it. A phone has no pointer to follow. */
    on('highlight', [
      web([
        rule({
          backgroundColor: hook.hoverBackgroundColor,
          blockSize: measured('indicator-block-size', 0),
          borderRadius: own.toggleRadius,
          display: 'block',
          inlineSize: measured('indicator-inline-size', 0),
          insetBlockStart: 0,
          insetInlineStart: 0,
          opacity: 0,
          pointerEvents: 'none',
          position: 'absolute',
          transition: ['opacity', token('duration-feedback'), token('easing-feedback')],
          translate: [measured('indicator-x', '0px'), measured('indicator-y', '0px')],
          zIndex: token('layer-base'),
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
              ['opacity', token('duration-feedback'), token('easing-feedback')],
            ),
          },
        ),
      ]),
    ]),
    /* Written out: a rule on an element passed in reads no state of that element. */
    on(
      {
        part: 'host',
        selector: ':host([selection-mode="multiple"]) ::slotted(helix-toggle:state(pressed))',
      },
      [
        web([
          rule({
            backgroundColor: hook.indicatorColor,
            borderRadius: own.toggleRadius,
            boxShadow: list(own.indicatorEdge([0, 0, '#0000']), hook.indicatorShadow),
          }),
          rule({ forcedColors: true }, { backgroundColor: 'Highlight', forcedColorAdjust: 'none' }),
        ]),
      ],
    ),
    /* The row that holds the track and whatever flanks it. */
    on('row', [rule({ alignItems: 'center', display: 'flex', gap: token('space-sm') })]),
    /* A phone's rule after an inline label, as a box of its own. */
    on('rule', [
      native([
        rule({
          alignSelf: 'center',
          backgroundColor: token('color-border'),
          blockSize: product(own.toggleHeight, 0.6),
          flex: 'none',
          inlineSize: token('border-thin'),
          marginInline: token('space-xs'),
        }),
      ]),
    ]),
  ],
)
