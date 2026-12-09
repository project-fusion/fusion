import { oneOf } from '../../../render.js'
import { difference, hookOf, list, native, product, quotient, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Speed Dial's styled tier.
 *
 * **The drawn trigger is a round button in the primary surface**, raised,
 * lifted further under the pointer and set down as it is pressed, with a
 * plus at the icon size. **The actions are a column with no surface of
 * their own**, lined up on the end of the trigger they open from, and the
 * dial hands each action which way its name and its mark run.
 *
 * **They arrive from the button**, each a little smaller and a step toward
 * it, once the column is placed, one after another, nearest the button
 * first, and are simply there under reduced motion. Under `labels="hover"`
 * each name shows only while its action is under the pointer or has focus,
 * and takes no press. Print leaves the dial out, and is the web's.
 */
export default styles(
  root,
  {
    prefix: 'speed-dial',
    hooks: {
      backgroundColor: token('color-primary-surface'),
      color: token('color-foreground-on-primary'),
      gap: token('space-sm'),
      shadow: token('shadow-raised'),
      size: token('size-control'),
      stagger: null,
      travel: token('space-md'),
    },
    own: {
      dialFrom: null,
      speedDialAlign: null,
      speedDialLabelOpacity: null,
      speedDialRow: null,
      speedDialStagger: null,
    },
    props: { labels: oneOf(['hover']) },
    stylesheet: 'speed-dial/root/speed-dial-root.generated.css',
  },
  ({ hook, on, own, rule }) => {
    const ring = [token('size-focus-ring'), 'solid', token('color-focus-ring')] as const
    const travel = hook.travel
    const fast = token('duration-fast')
    const arrived = { opacity: 1, scale: 1, translate: [0, 0] } as const
    return [
      /* The trigger's own box, which docks as anything else does. */
      on('host', [rule({ display: 'inline-flex' })]),
      on('actions', [
        rule({
          backgroundColor: 'transparent',
          border: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: hook.gap,
          margin: token('space-none'),
          overflow: 'visible',
          padding: token('space-none'),
        }),
        /* Lined up on the end the trigger is on, the row order handed down. */
        rule({ own: { speedDialRow: 'row-reverse' }, alignItems: 'flex-end' }),
        rule(
          { alignedStart: true },
          { own: { speedDialAlign: 'flex-start', speedDialRow: 'row' }, alignItems: 'flex-start' },
        ),
      ]),
      on('actions', [web([rule({ part: { hidden: true } }, { display: 'none' })])]),
      /* They arrive from the button, once the column is placed. */
      on('actions', [
        rule({ own: { dialFrom: travel } }),
        rule({ placedBottom: true }, { own: { dialFrom: product(travel, '-1') } }),
      ]),
      on({ region: 'default', slotted: '*' }, [
        rule({
          opacity: 0,
          scale: 0.8,
          transition: list(
            ['opacity', fast, token('easing-standard')],
            ['scale', fast, token('easing-emphasized')],
            ['translate', fast, token('easing-emphasized')],
          ),
          translate: [0, own.dialFrom],
        }),
        /* A phone reads the side the column landed on, which it is given
           once it is placed. */
        native([
          rule(
            [
              { placedBottom: true },
              { placedLeft: true },
              { placedRight: true },
              { placedTop: true },
            ],
            arrived,
          ),
        ]),
      ]),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on({ part: 'actions', selector: '[part="actions"][data-placed] ::slotted(*)' }, [
        web([rule(arrived)]),
      ]),
      /* Nearest the button first, counting from the end where the column
         runs upward and from the start where it runs down. */
      on('host', [rule({ own: { speedDialStagger: hook.stagger(quotient(fast, 3)) } })]),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'actions',
          selector: '[part="actions"][data-placed] ::slotted(:nth-last-child(2))',
        },
        [web([rule({ transitionDelay: own.speedDialStagger })])],
      ),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'actions',
          selector: '[part="actions"][data-placed] ::slotted(:nth-last-child(3))',
        },
        [web([rule({ transitionDelay: product(own.speedDialStagger, 2) })])],
      ),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'actions',
          selector: '[part="actions"][data-placed] ::slotted(:nth-last-child(4))',
        },
        [web([rule({ transitionDelay: product(own.speedDialStagger, 3) })])],
      ),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'actions',
          selector: '[part="actions"][data-placed] ::slotted(:nth-last-child(n + 5))',
        },
        [web([rule({ transitionDelay: product(own.speedDialStagger, 4) })])],
      ),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'actions',
          selector:
            ':host(:state(placed-bottom)) [part="actions"][data-placed] ::slotted(:nth-child(2))',
        },
        [web([rule({ transitionDelay: own.speedDialStagger })])],
      ),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'actions',
          selector:
            ':host(:state(placed-bottom)) [part="actions"][data-placed] ::slotted(:nth-child(3))',
        },
        [web([rule({ transitionDelay: product(own.speedDialStagger, 2) })])],
      ),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'actions',
          selector:
            ':host(:state(placed-bottom)) [part="actions"][data-placed] ::slotted(:nth-child(4))',
        },
        [web([rule({ transitionDelay: product(own.speedDialStagger, 3) })])],
      ),
      /* Written out: a rule on what a region holds reads no state of the part around it. */
      on(
        {
          part: 'actions',
          selector:
            ':host(:state(placed-bottom)) [part="actions"][data-placed] ::slotted(:nth-child(n + 5))',
        },
        [web([rule({ transitionDelay: product(own.speedDialStagger, 4) })])],
      ),
      /* A phone times them by the same places, once the column is placed:
         from the end where it runs upward or beside the button, and from the
         start where it runs down. */
      on({ region: 'default', slotted: '*' }, [
        native([
          rule(
            [
              { nthLast: 2, placedTop: true },
              { nthLast: 2, placedLeft: true },
              { nthLast: 2, placedRight: true },
              { nth: 2, placedBottom: true },
            ],
            { transitionDelay: own.speedDialStagger },
          ),
          rule(
            [
              { nthLast: 3, placedTop: true },
              { nthLast: 3, placedLeft: true },
              { nthLast: 3, placedRight: true },
              { nth: 3, placedBottom: true },
            ],
            { transitionDelay: product(own.speedDialStagger, 2) },
          ),
          rule(
            [
              { nthLast: 4, placedTop: true },
              { nthLast: 4, placedLeft: true },
              { nthLast: 4, placedRight: true },
              { nth: 4, placedBottom: true },
            ],
            { transitionDelay: product(own.speedDialStagger, 3) },
          ),
          rule(
            [
              { nthLast: { from: 5 }, placedTop: true },
              { nthLast: { from: 5 }, placedLeft: true },
              { nthLast: { from: 5 }, placedRight: true },
              { nth: { from: 5 }, placedBottom: true },
            ],
            { transitionDelay: product(own.speedDialStagger, 4) },
          ),
        ]),
        /* Put down where they belong. */
        rule(
          { reducedMotion: true },
          { opacity: 1, scale: 1, transition: 'none', transitionDelay: '0s', translate: [0, 0] },
        ),
      ]),
      /* The trigger the dial draws where none is passed in. */
      on('trigger', [
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          '--icon-size': token('size-icon'),
          alignItems: 'center',
          backgroundColor: hook.backgroundColor,
          blockSize: hook.size,
          borderRadius: token('radii-full'),
          boxShadow: hook.shadow,
          boxSizing: 'border-box',
          color: hook.color,
          display: 'inline-flex',
          inlineSize: hook.size,
          justifyContent: 'center',
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['box-shadow', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        /* Lifted under the pointer and set down on the press, **and the fill steps, as a
           solid Button's does**: a shadow alone is nothing on a dark page. A fill a page
           sets is kept. */
        rule(
          { hover: true },
          {
            backgroundColor: hook.backgroundColor(token('color-primary-surface-hover')),
            boxShadow: token('shadow-lg'),
          },
        ),
        rule(
          { active: true },
          {
            backgroundColor: hook.backgroundColor(token('color-primary-surface-active')),
            boxShadow: token('shadow-sm'),
          },
        ),
        rule({ focusVisible: true }, { outline: ring, outlineOffset: token('size-focus-offset') }),
        /* The lift arrives at once under reduced motion. */
        rule({ reducedMotion: true }, { transition: 'none' }),
        web([rule({ position: 'relative' })]),
      ]),
      /* The press reaches the target, in a transparent box, so nothing drawn
         moves, as Icon Button's does. */
      on({ after: 'trigger' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      /* A glyph of your own takes the plus's size, and so does the plus. */
      on({ region: 'icon', slotted: '*' }, [
        rule({ blockSize: hookOf('icon', 'size'), inlineSize: hookOf('icon', 'size') }),
      ]),
      on('icon-mark', [
        native([
          rule({ blockSize: token('size-icon'), flex: '0 0 auto', inlineSize: token('size-icon') }),
        ]),
      ]),
      /* **The drawn plus turns an eighth into a cross while the actions are
         out**, so the button that opened them reads as the one that puts them
         away. A glyph of your own holds still: a pencil turned an eighth is a
         pencil at an angle. The web draws the plus as a glyph with no part of
         its own; a phone turns its mark from a written start. */
      on({ part: 'trigger', selector: '[part="trigger"] [data-glyph]' }, [
        web([
          rule({ transition: ['rotate', token('duration-normal'), token('easing-emphasized')] }),
        ]),
      ]),
      on({ part: 'trigger', selector: ':host(:state(open)) [part="trigger"] [data-glyph]' }, [
        web([rule({ rotate: '45deg' })]),
      ]),
      on('icon-mark', [
        native([
          rule({
            rotate: '0deg',
            transition: ['rotate', token('duration-normal'), token('easing-emphasized')],
          }),
          rule({ open: true }, { rotate: '45deg' }),
        ]),
      ]),
      on('host', [rule({ print: true }, { display: 'none' })]),
      /* Names on demand: each shows while its action is under the pointer
         or has focus, and only the marks take a press. */
      on('host', [rule({ labels: 'hover' }, { own: { speedDialLabelOpacity: 0 } })]),
      on('actions', [rule({ labels: 'hover' }, { pointerEvents: 'none' })]),
      on({ region: 'default', slotted: '*' }, [
        rule({ labels: 'hover' }, { pointerEvents: 'none' }),
      ]),
    ]
  },
)
