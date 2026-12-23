import densitySm from '../../../fragments/density-sm.js'
import {
  difference,
  fn,
  list,
  measured,
  mix,
  native,
  product,
  quotient,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import item from './headless.js'

/**
 * Toast Item's styled tier.
 *
 * **A floating surface with a shadow and a hairline edge**, at the dense
 * control step, so an action beside the dismiss button is the same height.
 * The tone is the mark and the bar that counts down a timed message, never a
 * fill behind the words, so the words keep their contrast. `info` is drawn in
 * the primary color.
 *
 * **Everything in the first line is centered on it**: the mark, and the
 * dismiss button, which stands out of the flow in the corner, with room kept
 * for it. The actions go on a row of their own under the words.
 *
 * **It arrives from the edge the stack stands along**, and leaves toward it,
 * fading as it moves and taking its place in the stack with it. The bar
 * keeps draining under reduced motion, since it tells how long is left, and
 * stops while the clock is held. **A width of 22rem**, and the whole width of
 * the stack where the stack is narrow, as the stack says.
 *
 * A phone draws nothing of a message once it has faded out, and leaves its
 * place in the stack at once.
 */
export default styles(
  item,
  {
    prefix: 'toast',
    hooks: ({ own }) => ({
      /* The inverse ground Tooltip draws, and no edge: the stack takes the
         opposite scheme, so raised in light and sunken in dark read in its
         own scheme are the two rungs `surface-inverse` is made of. */
      backgroundColor: scheme(token('color-surface-raised'), token('color-surface-sunken')),
      borderColor: 'transparent',
      borderWidth: 0,
      color: token('color-foreground'),
      descriptionColor: token('color-foreground-muted'),
      dismissColor: token('color-foreground-muted'),
      fontSize: token('text-sm'),
      headingWeight: token('weight-semibold'),
      inlineSize: own.toastWidth('22rem'),
      itemPadding: token('space-sm'),
      radius: token('radii-floating'),
      shadow: token('shadow-floating'),
      timerSize: token('space-2xs'),
      toneColor: own.toastSeverity(token('color-foreground-muted')),
    }),
    own: {
      toastEnter: null,
      toastGap: null,
      toastLine: null,
      toastSeverity: null,
      toastWidth: null,
    },
    stylesheet: 'toast/item/toast-item.generated.css',
  },
  ({ hook, include, keyframes, on, own, rule, variants }) => {
    const normal = token('duration-normal')
    const decelerate = token('easing-decelerate')
    const accelerate = token('easing-accelerate')
    const standard = token('easing-standard')
    const fast = token('duration-fast')
    const fade = token('duration-fade')
    const padding = hook.itemPadding
    const tone = hook.toneColor
    const enter = own.toastEnter(token('space-lg'))
    const drain = ['helix-toast-drain', measured('toast-duration', '0ms'), 'linear', 'forwards']
    /* How far the mark and the close sit down the first line, to center on it.
       **Rounded to the pixel** on the web, so both glyphs land on the same
       whole pixel: half of 21 less 16 put the mark 2.5 down. A phone has no
       `round()`. */
    const markDrop = quotient(difference(own.toastLine, token('size-icon')), 2)
    const closeDrop = quotient(difference(own.toastLine, token('size-control')), 2)
    /* Gone, or gone behind the messages `max-visible` shows. */
    const gone = [{ closed: true }, { waiting: true }]
    const goneStill = [
      { closed: true, reducedMotion: true },
      { reducedMotion: true, waiting: true },
    ]
    return [
      include(densitySm),
      on('host', [
        rule({
          own: { toastLine: product(hook.fontSize, token('leading-normal')) },
          display: 'grid',
          web: { gridTemplateRows: 'minmax(0, 1fr)' },
          marginBlockStart: own.toastGap(token('space-xs')),
          transition: list(
            ['grid-template-rows', normal, decelerate],
            ['margin-block-start', normal, decelerate],
            ['opacity', normal, decelerate],
            ['translate', normal, decelerate],
          ),
          inlineSize: hook.inlineSize,
          /* The region's width, which already keeps the inset off both edges. */
          maxInlineSize: '100%',
        }),
        /* **A released message goes back on the spring**, over at most the
           slow step, and leaves at the speed it was let go. The message reads
           these from its script, and a page setting either wins over this. */
        web([
          rule({
            '--toast-release-duration': token('duration-slow'),
            '--toast-release-easing': token('easing-spring'),
          }),
        ]),
        /* It makes room as it arrives, by an animation: no first-frame transition. */
        web([
          rule(
            { reducedMotion: false },
            { animation: ['helix-toast-room', normal, decelerate, 'backwards'] },
          ),
        ]),
        /* Color on the mark and the bar, never a fill behind the words. */
        variants('tone', {
          danger: { own: { toastSeverity: token('color-danger') } },
          info: { own: { toastSeverity: token('color-primary') } },
          success: { own: { toastSeverity: token('color-success') } },
          warning: { own: { toastSeverity: token('color-warning-mark') } },
        }),
        /* Held back by the stack's `max-visible`, until there is room, and its
           entrance plays when it shows. It goes behind as a message leaves, by
           the rule under this one, and takes no box once it has. */
        rule({ waiting: true }, { display: 'none' }),
        /* Gone, and its place in the stack with it. */
        rule(gone, {
          web: { gridTemplateRows: 'minmax(0, 0fr)' },
          marginBlockStart: 0,
          opacity: 0,
          translate: [0, enter],
          visibility: 'hidden',
          /* It leaves first, then the gap closes: fade and slide, then the row.
               `display` turns at the end of it all, for a message going behind.
               Where the browser cannot wait on it, that message goes at once. */
          transition: list(
            ['display', sum(fast, normal), 'allow-discrete'],
            ['opacity', fast, accelerate],
            ['translate', fast, accelerate],
            ['grid-template-rows', normal, standard, fast],
            ['margin-block-start', normal, standard, fast],
            ['visibility', sum(fast, normal), 'step-end'],
          ),
        }),
        /* A phone fades the message out toward the edge, then draws nothing of it. */
        native([
          rule(
            { exiting: true },
            {
              opacity: 0,
              translate: [0, enter],
              transition: list(['opacity', normal, accelerate], ['translate', normal, accelerate]),
            },
          ),
          rule(
            { entering: true },
            {
              transition: list(['opacity', normal, decelerate], ['translate', normal, decelerate]),
            },
          ),
          rule({ startingStyle: true, entering: true }, { opacity: 0 }),
          rule({ closed: true }, { display: 'none' }),
        ]),
        rule({ reducedMotion: true }, { transition: 'none' }),
        /* Under reduced motion, leaving, it fades and then gives up its room
           at once, so nothing slides. */
        web([
          rule(goneStill, {
            transition: list(
              ['display', fade, 'allow-discrete'],
              ['opacity', '0s', fade],
              ['grid-template-rows', '0s', fade],
              ['margin-block-start', '0s', fade],
              ['visibility', '0s', fade],
            ),
            translate: 'none',
          }),
          /* Swiped away, it leaves along the swipe alone, so it does not also
             drop toward its edge as it fades. */
          rule({ closed: true, dragging: true }, { translate: 'none' }),
        ]),
      ]),
      /* Hidden and still laid out while it leaves. A waiting message takes no box. */
      /* Written out: the vocabulary names no value an attribute does not hold beside a state. */
      on(
        {
          part: 'host',
          selector: ':host([hidden]:not([hidden="until-found"], :state(waiting)))',
        },
        [web([rule({ display: 'grid' })])],
      ),
      on('item', [
        rule({
          alignItems: 'start',
          display: 'grid',
          gridTemplateColumns: ['auto', '1fr'],
          backgroundColor: hook.backgroundColor,
          borderRadius: hook.radius,
          border: [hook.borderWidth, 'solid', hook.borderColor],
          boxShadow: hook.shadow,
          boxSizing: 'border-box',
          color: hook.color,
          fontFamily: token('font-sans'),
          fontSize: hook.fontSize,
          lineHeight: token('leading-normal'),
          padding,
          paddingInlineEnd: sum(token('space-sm'), token('size-control'), token('space-2xs')),
          minBlockSize: 0,
          position: 'relative',
          overflow: 'hidden',
        }),
        /* A phone lays the mark and the words in a line, and the actions on
           a line of their own under the words, as the web's two columns do. */
        native([rule({ flexWrap: 'wrap' })]),
        /* **Under the finger from the first move until the release lands**,
           with no transition on the item: the script moves it with
           `translate` and glides it on its release. A phone moves it itself. */
        web([rule({ dragging: true }, { transition: 'none', userSelect: 'none' })]),
        /* It arrives from the edge the stack stands along. */
        rule(
          { reducedMotion: false },
          { animation: ['helix-toast-in', normal, decelerate, 'backwards'] },
        ),
        /* The way back for a message opened again. */
        web([
          rule(
            { closed: false, reducedMotion: false },
            {
              transition: list(
                ['padding-block-start', normal, decelerate],
                ['padding-block-end', normal, decelerate],
              ),
            },
          ),
        ]),
        /* **Both sides named**, here and wherever this table moves the padding:
           WebKit does not transition `padding-block`, the shorthand, so in
           Safari the box dropped its 24 pixels at once and the messages beside
           it jumped. */
        rule(gone, {
          paddingBlock: 0,
          transition: list(
            ['padding-block-start', normal, standard, fast],
            ['padding-block-end', normal, standard, fast],
          ),
        }),
        /* Under reduced motion it fades in, and fades out inside the host. */
        web([
          rule(
            { reducedMotion: true },
            { animation: ['helix-toast-fade', fade, standard, 'backwards'] },
          ),
          rule(goneStill, {
            opacity: 0,
            transition: list(
              ['opacity', fade, accelerate],
              ['padding-block-start', '0s', fade],
              ['padding-block-end', '0s', fade],
            ),
          }),
          /* Forced colors draw the edge the inverse ground stood for. */
          rule({ forcedColors: true }, { border: [token('border-thin'), 'solid', 'CanvasText'] }),
        ]),
        native([
          rule({ reducedMotion: true }, { animation: 'none' }),
          rule({ reducedMotion: true, closed: true }, { transition: 'none' }),
        ]),
      ]),
      /* The mark, centered on the first line, with its own gap after it. */
      on('icon', [
        rule({
          color: tone,
          display: 'inline-flex',
          gridArea: '1 / 1',
          marginInlineEnd: token('space-sm'),
        }),
        web([rule({ marginBlockStart: fn('round', markDrop, '1px') })]),
        native([rule({ marginBlockStart: markDrop })]),
      ]),
      on('icon-mark', [rule({ blockSize: token('size-icon'), inlineSize: token('size-icon') })]),
      /* A mark passed in is sized like the tone's. */
      on({ region: 'icon', slotted: '*' }, [
        rule({
          '--icon-size': token('size-icon'),
          blockSize: token('size-icon'),
          inlineSize: token('size-icon'),
        }),
      ]),
      on('content', [
        rule({ gridArea: '1 / 2', minInlineSize: 0 }),
        /* Never quite nothing wide, so the actions' whole line never fits
           beside it, and they wrap under it with no mark before it too. */
        native([rule({ flex: '1 1 0', minInlineSize: 1 })]),
      ]),
      /* A block holding the words lays them out as the region does. Words
         slotted bare take their touch behavior from the box they are laid
         out in, and a slot draws none. */
      on({ part: 'content', inner: '> slot' }, [web([rule({ display: 'block' })])]),
      /* **The page keeps the pan across the swipe, on the regions inside as
         well.** `DRAGS_RULE` in core sets it on the item, which is a scroll
         container and stops it reaching through, so each region inside, and
         the words' slot, says it again for the axis the item is marked with. */
      on(
        {
          part: 'item',
          selector:
            ':host [part="item"][data-drags="x"] > *, :host [part="item"][data-drags="x"] [part="content"] > slot',
        },
        [web([rule({ touchAction: 'pan-y' })])],
      ),
      on(
        {
          part: 'item',
          selector:
            ':host [part="item"][data-drags="y"] > *, :host [part="item"][data-drags="y"] [part="content"] > slot',
        },
        [web([rule({ touchAction: 'pan-x' })])],
      ),
      /* A title in a heavier weight, and a line of detail quieter under it. */
      on({ region: 'heading', slotted: '*' }, [
        rule({ display: 'block', fontWeight: hook.headingWeight }),
      ]),
      on({ region: 'description', slotted: '*' }, [
        rule({
          color: hook.descriptionColor,
          display: 'block',
        }),
      ]),
      /* The actions' own row, in the words' column. */
      on('actions', [
        rule({ display: 'flex', gap: token('space-2xs'), gridArea: '2 / 2' }),
        native([
          rule({ flexBasis: '100%' }),
          rule(
            { tone: ['danger', 'info', 'success', 'warning'] },
            { paddingInlineStart: sum(token('size-icon'), token('space-sm')) },
          ),
        ]),
      ]),
      on({ region: 'actions', slotted: '*' }, [rule({ marginBlockStart: token('space-xs') })]),
      /* An outlined button takes an edge that reads on the toast. */
      on({ region: 'actions', slotted: 'helix-button:not([tone])' }, [
        web([
          rule({
            '--button-border-color': scheme(
              token('color-border'),
              mix(token('color-border'), 95, token('color-foreground')),
            ),
          }),
        ]),
      ]),
      /* The close, in the corner and out of the flow, centered on the first
         line, its offset after the web's unset, which would wipe it. */
      on('dismiss', [
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          boxSizing: 'border-box',
          position: 'absolute',
          insetInlineEnd: token('space-sm'),
          blockSize: token('size-control'),
          borderRadius: token('radii-sm'),
          color: hook.dismissColor,
          display: 'inline-flex',
          flex: '0 0 auto',
          inlineSize: token('size-control'),
          placeContent: 'center',
          placeItems: 'center',
          /* The well too, which its hover draws; it snapped (round 17). */
          transition: list(
            ['background-color', token('duration-feedback'), token('easing-feedback')],
            ['color', token('duration-feedback'), token('easing-feedback')],
          ),
        }),
        web([
          rule({
            insetBlockStart: sum(padding, fn('round', closeDrop, '1px')),
          }),
        ]),
        native([rule({ insetBlockStart: sum(padding, closeDrop) })]),
        rule(
          { hover: true },
          { backgroundColor: token('color-hover'), color: token('color-foreground') },
        ),
        /* A press, a step past the hover, so a tap shows on a phone. */
        rule(
          { active: true },
          { backgroundColor: token('color-press'), color: token('color-foreground') },
        ),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: token('size-focus-offset'),
          },
        ),
        rule({ reducedMotion: true }, { transition: 'none' }),
      ]),
      on('dismiss-mark', [rule({ blockSize: token('size-icon'), inlineSize: token('size-icon') })]),
      /* How long is left, along the top edge and edge to edge, clipped to the corners. */
      on('timer', [
        rule({
          animation: drain,
          backgroundColor: tone,
          blockSize: hook.timerSize,
          insetBlockStart: 0,
          insetInline: 0,
          position: 'absolute',
          transformOrigin: '0 50%',
        }),
        rule({ dir: 'rtl' }, { transformOrigin: '100% 50%' }),
        /* Under reduced motion as well: the bar is the one place that says how long is left. */
        rule({ reducedMotion: true }, { animation: drain }),
        rule({ paused: true }, { animationPlayState: 'paused' }),
      ]),
      /* The press reaches `--helix-size-target`, in a transparent box, so nothing drawn
         moves. Where the control is already that size the box sits inside it. */
      on({ after: 'dismiss' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      keyframes('helix-toast-drain', { to: { scale: '0 1' } }),
      keyframes('helix-toast-in', { from: { opacity: 0, paddingBlock: 0, translate: [0, enter] } }),
      keyframes('helix-toast-room', {
        from: { gridTemplateRows: 'minmax(0, 0fr)', marginBlockStart: 0 },
      }),
      keyframes('helix-toast-fade', { from: { opacity: 0 } }),
    ]
  },
)
