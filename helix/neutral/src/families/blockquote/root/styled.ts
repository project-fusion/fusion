import printEconomy from '../../../fragments/print-economy.js'
import { oneOf } from '../../../render.js'
import { inherit, native, quote, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Blockquote's styled tier.
 *
 * **Set in the display face, larger than body text**, to mark a change of
 * voice, with the attribution smaller and quieter under it.
 *
 * **`marks` draws one large opening mark**, in the element's language. On the
 * web it stands in a column of its own at the start, and every line of the
 * passage and the attribution hangs from it. A phone has no grid, so the mark
 * stands over the passage on a line of its own, as it does on the web under
 * `text-align` `center` or `end`.
 *
 * **`text-wrap` breaks the lines on a phone too**: `balance` and `pretty`
 * choose Android's balanced and high-quality line breaking, and iOS's
 * standard, which has no balance of its own.
 */
export default styles(
  root,
  {
    prefix: 'blockquote',
    hooks: {
      attributionColor: token('color-foreground-muted'),
      attributionFontFamily: inherit(),
      attributionFontWeight: inherit(),
      attributionSize: token('text-sm'),
      color: token('color-foreground-muted'),
      fontFamily: token('font-display'),
      fontWeight: token('weight-medium'),
      gap: token('space-sm'),
      letterSpacing: token('tracking-tight'),
      lineHeight: token('leading-tight'),
      markColor: token('color-foreground-subtle'),
      markSize: token('text-3xl'),
      size: token('text-xl'),
    },
    props: { textAlign: oneOf(['start', 'center', 'end']), textWrap: oneOf(['balance', 'pretty']) },
    stylesheet: 'blockquote/root/blockquote-root.generated.css',
  },
  ({ hook, include, on, rule, variants }) => {
    /* Marks drawn at the start, where the passage hangs from the mark. */
    const hanging = { marks: true, textAlign: { not: ['center', 'end'] } } as const
    return [
      on('host', [
        rule({ display: 'block' }),
        /* Logical values, so `end` is the far edge in a right-to-left column too. */
        variants('textAlign', {
          start: { textAlign: 'start' },
          center: { textAlign: 'center' },
          end: { textAlign: 'end' },
        }),
        /* Inherited by the passage and the attribution alike. */
        variants('textWrap', {
          balance: { textWrap: 'balance' },
          pretty: { textWrap: 'pretty' },
        }),
      ]),
      /* The figure is a frame for the passage and its caption, with no space
       of its own. */
      on('figure', [rule({ margin: token('space-none') })]),
      /* Block, not flex. */
      /* Its own formatting context, so a quotation's last paragraph keeps its margin inside. */
      on('blockquote', [
        rule({ margin: token('space-none') }),
        native([rule({ display: 'block' })]),
        web([rule({ display: 'flow-root' })]),
      ]),
      /* **Under `marks`, one large opening mark beside the passage's first
       lines**, floated, so the passage wraps beside it whether it is text or
       paragraphs. Drawn and not read, and closed at the end without a mark,
       so a `Quote` after the passage takes the outer marks again. */
      on({ before: 'blockquote' }, [
        rule(
          { marks: true },
          {
            color: hook.markColor,
            content: quote('open', '""'),
            web: { float: 'inline-start' },
            fontFamily: hook.fontFamily,
            fontSize: hook.markSize,
            lineHeight: 1,
            marginInlineEnd: token('space-xs'),
          },
        ),
        /* Centered or at the end, a mark floated to the start would stand apart
         from the first line or pull it off the middle, so it stands over the
         passage on a line of its own, and its line is shortened so the passage
         stays close under it. */
        rule(
          [
            { marks: true, textAlign: 'center' },
            { marks: true, textAlign: 'end' },
          ],
          {
            display: 'block',
            web: { float: 'none' },
            lineHeight: 0.75,
            marginInlineEnd: token('space-none'),
          },
        ),
      ]),
      on({ after: 'blockquote' }, [rule({ marks: true }, { content: quote('no-close') })]),
      /* **Every line hangs from the mark, not only the lines beside it.**
       Floated, the mark indented as many lines as it was tall, and a quote of
       three lines returned to the edge on its third. At the start the passage
       is a column of its own beside the mark's, so each line starts at one
       indent, and the mark's column spans every row the passage takes. The
       attribution hangs from the mark too: the figure holds the two columns
       and the quotation takes them as a subgrid, so the attribution stands in
       the passage's column whatever width the mark is in its language. */
      on('figure', [
        web([
          rule(hanging, {
            columnGap: token('space-xs'),
            display: 'grid',
            gridTemplateColumns: 'auto minmax(0, 1fr)',
          }),
        ]),
      ]),
      on('blockquote', [
        web([
          rule(hanging, { display: 'grid', gridColumn: '1 / -1', gridTemplateColumns: 'subgrid' }),
        ]),
      ]),
      on({ before: 'blockquote' }, [
        web([
          rule(hanging, {
            float: 'none',
            gridColumn: 1,
            gridRow: '1 / span 64',
            marginInlineEnd: token('space-none'),
          }),
        ]),
      ]),
      on({ after: 'blockquote' }, [web([rule(hanging, { gridColumn: 2 })])]),
      /* On the region, not on what was passed into it: a step back from full
       strength, in the display face. */
      on({ region: 'default' }, [
        rule({
          color: hook.color,
          fontFamily: hook.fontFamily,
          fontSize: hook.size,
          fontWeight: hook.fontWeight,
          letterSpacing: hook.letterSpacing,
          lineHeight: hook.lineHeight,
        }),
      ]),
      on({ region: 'default', slotted: '*' }, [
        rule({ margin: token('space-none') }),
        web([rule(hanging, { gridColumn: 2 })]),
      ]),
      on('attribution', [
        rule({
          color: hook.attributionColor,
          fontFamily: hook.attributionFontFamily,
          fontSize: hook.attributionSize,
          fontWeight: hook.attributionFontWeight,
          /* Room to be a separate thing. */
          marginBlockStart: hook.gap,
        }),
        /* Nothing said it, so no caption and no gap under the passage. The web
         element marks the caption empty once it sees it is; a phone reads the
         same from the attribution it is given. */
        rule({ part: { 'data-empty': true } }, { display: 'none' }),
        native([rule({ hidden: true }, { display: 'none' })]),
        /* Under marks at the start, in the passage's column of the figure's grid. */
        web([rule(hanging, { gridColumn: 2 })]),
      ]),
      include(printEconomy),
    ]
  },
)
