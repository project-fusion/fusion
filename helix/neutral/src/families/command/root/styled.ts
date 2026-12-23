import visuallyHidden from '../../../fragments/visually-hidden.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  fn,
  hookOf,
  measured,
  mix,
  native,
  product,
  quotient,
  safeArea,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Command's styled tier.
 *
 * **The palette is the dialog's own box**, a fifth of the window down, as wide as
 * `size` and never wider than the window less a margin, with no padding: the list
 * fills it. **The filter field is the top of the panel**, edge to edge, with one
 * rule under it, and **the list has no fill or edge of its own**. Rows get more room
 * than a listbox gives them, the field step the density sets. **`inline` draws the
 * palette as its own surface** in the page, with no shadow. Print leaves it out.
 */
export default styles(
  root,
  {
    prefix: 'command',
    hooks: {
      listSize: '22rem',
      radius: token('radii-md'),
      /* The dialog's overlay in dark, three fifths of it in light. */
      scrim: scheme(mix(token('color-overlay'), 60, 'transparent'), token('color-overlay')),
      size: '40rem',
    },
    props: { material: oneOf(['frosted', 'glass']) },
    own: { commandListCap: null, commandRow: null },
    stylesheet: 'command/root/command-root.generated.css',
  },
  ({ hook, keyframes, on, own, rule }) => {
    const padding = hookOf('option', 'padding')
    const edge = [token('border-thin'), 'solid', token('color-border')] as const
    const separator = [token('border-separator'), 'solid', token('color-border')] as const
    return [
      on('live', [
        rule([visuallyHidden]),
        web([rule({ insetBlockStart: 0, insetInlineStart: 0 })]),
      ]),
      /* A fifth of the window down, and not less: at 12vh the panel hung off the
         browser's chrome on a laptop. */
      on('dialog-surface', [
        rule({
          alignSelf: 'start',
          inlineSize: fn('min', hook.size, difference('100vw', product(token('space-xl'), 2))),
          marginBlockStart: '20vh',
          padding: token('space-none'),
        }),
        /* The web's `align-self` on a box in the top layer moves it down the window,
           where a phone's moves it across, so a phone places it from the top itself
           and keeps it in the middle across. */
        native([
          rule({
            alignSelf: 'center',
            insetBlockStart: '20vh',
            marginBlockStart: token('space-none'),
            position: 'absolute',
          }),
        ]),
        /* At the top on a phone, where the on-screen keyboard rises with the
           field: the palette keeps its card and takes back what Dialog's
           sheet changed, its four corners and the rise from below. */
        web([
          rule(
            { window: { below: '30rem' } },
            {
              /* And a list short enough to end above the keyboard. */
              own: { commandListCap: '40svh' },
              borderRadius: hook.radius,
              marginBlockStart: sum(token('space-sm'), safeArea('top')),
              translate: 'none',
            },
          ),
        ]),
      ]),
      /* One text column down the whole panel. **A card's corner**, `radii-md`,
         unless a page sets the palette's. At the dialog's `radii-sm` a panel this
         wide read as square beside the cards on the page under it (December 11,
         2026).

         **And a lighter scrim in light.** The dialog's is 40% of the darkest
         gray, for a dialog that asks a question the page waits on; a palette is
         a quick search over the page, and at 40% it read as heavy. Light takes
         three fifths of it, 24%. Dark keeps the dialog's, where the panel's edge
         is what sets it apart. A page's `--dialog-scrim` still wins.

         Rows take the field step, which every density sets, 8, 12
         and 16: rules that read the nearest `data-density` through
         `:host(:where([data-density] *))` were dropped by Chromium, and a token the
         density sets reaches the root in every engine (round 25). */
      on('host', [
        rule({
          '--option-padding': token('space-sm'),
          '--dialog-radius': hook.radius,
          '--dialog-scrim': hook.scrim,
          own: { commandRow: token('space-field') },
          '--option-block-padding': own.commandRow,
        }),
      ]),
      /* The list fills the panel, which is already the surface. */
      on('listbox', [
        rule({
          '--listbox-background-color': 'transparent',
          border: web('none'),
          display: web('block'),
        }),
      ]),
      /* Tall enough to be worth scanning and short enough to stay a panel, with more
         air at its ends than a listbox gives itself. */
      on('listbox-items', [
        rule({
          backgroundColor: 'transparent',
          border: 'none',
          /* No taller than the panel allows, which a phone's keyboard shortens. */
          maxBlockSize: fn('min', hook.listSize, own.commandListCap(hook.listSize)),
          /* Above the rows only: under them the footer brings its own inset
             and rule. */
          paddingBlock: [token('space-xs'), token('space-2xs')],
        }),
        /* **The end with more past it fades**, as Time Picker's list and
           Navigation fade theirs. At 390 the palette is a card at the top of the
           window, and its list stopped flat under a whole row with nothing to say
           more were below: blind scorers read it as the end of the results
           (December 11, 2026). A timeline over a list with nothing to scroll is
           inactive, so a list that fits is never masked. */
        web([
          rule({
            maskImage: fn(
              'linear-gradient',
              'to bottom',
              'transparent',
              ['#000', measured('_command-fade-start', '0rem')],
              ['#000', difference('100%', measured('_command-fade-end', '0rem'))],
              'transparent',
            ),
          }),
          /* Only where scroll timelines exist. Elsewhere the animation runs on
             time and holds its last keyframe, which would mask the first rows of
             a list with nothing to scroll; without it the mask is opaque. */
          rule(
            { supports: '(animation-timeline: scroll())' },
            {
              animation: ['command-edges', 'linear', 'both'],
              animationTimeline: fn('scroll', 'self block'),
            },
          ),
          /* **Kept under reduced motion**, because nothing moves on its own: the
             fade follows the reader's own scroll, and its duration is the
             scroll's, which `auto` says. */
          rule({ reducedMotion: true }, { animationDuration: 'auto' }),
        ]),
      ]),
      keyframes('command-edges', {
        '0%': { '--_command-fade-end': token('space-xl'), '--_command-fade-start': '0rem' },
        '5%, 95%': {
          '--_command-fade-end': token('space-xl'),
          '--_command-fade-start': token('space-xl'),
        },
        '100%': { '--_command-fade-end': '0rem', '--_command-fade-start': token('space-xl') },
      }),
      /* **With no footer, the same air under the rows as over them.** The `2xs`
         above leans on the footer's own inset; without one the last row stood
         four pixels off the panel's edge and eight under the field (December 11,
         2026). */
      on(
        {
          part: 'listbox-items',
          selector: '[part="listbox"]:has(~ [part="footer"][hidden])::part(items)',
        },
        [web([rule({ paddingBlockEnd: token('space-xs') })])],
      ),
      /* What the `error` region holds, such as a button that tries again,
         sits a step after the list's error words, as it does in Table. */
      on({ region: 'error', slotted: '*' }, [
        web([rule({ marginInlineStart: token('space-sm') })]),
      ]),
      /* The search is the first thing in the panel, edge to edge. */
      on('listbox-search', [rule({ borderBlockEnd: separator, padding })]),
      on('listbox-search-field', [
        rule({ fontSize: fn('max', token('text-field-min'), token('text-md')) }),
      ]),
      /* **A row with a second line is as tall as a row without one.** Each row
         took the same padding, so a described row stood a caption's line taller
         than its neighbors and the list moved unevenly under the keys (December
         11, 2026). It gives up half a caption's line above and below, never past
         `2xs`. The caption's line is `text-xs` at `leading-tight`, as Option
         sets it. */
      on({ slotted: ':state(has-description)' }, [
        web([
          rule({
            '--option-block-padding': fn(
              'max',
              token('space-2xs'),
              difference(
                own.commandRow,
                quotient(product(token('text-xs'), token('leading-tight')), 2),
              ),
            ),
          }),
        ]),
      ]),
      /* The keys a reader can press, under the list, in the same column. */
      on('footer', [
        rule({
          alignItems: 'center',
          borderBlockStart: separator,
          color: token('color-foreground-muted'),
          display: 'flex',
          fontSize: token('text-xs'),
          gap: token('space-sm'),
          paddingBlock: token('space-xs'),
          paddingInline: padding,
        }),
        /* In the dialog it is the dialog's footer, whose slot sets its content at the
           end on the web: a phone draws no slot, so the row says it itself. */
        native([
          rule({ justifyContent: 'flex-end' }),
          rule({ has: 'inline' }, { justifyContent: 'flex-start' }),
        ]),
      ]),
      on({ part: 'footer', selector: '[part="footer"][hidden]' }, [
        web([rule({ display: 'none' })]),
      ]),
      /* In the page, the palette is its own surface, and not floating. */
      on('host', [
        rule(
          { has: 'inline' },
          {
            backgroundColor: token('color-surface'),
            border: edge,
            borderRadius: token('radii-sm'),
            display: web('block'),
            inlineSize: fn('min', hook.size, '100%'),
            overflow: 'hidden',
          },
        ),
        rule({ print: true }, { display: 'none' }),
      ]),
    ]
  },
)
