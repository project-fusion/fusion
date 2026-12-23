import printEconomy from '../../../fragments/print-economy.js'
import { oneOf } from '../../../render.js'
import { first, fn, inherit, native, quotient, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Divider's styled tier.
 *
 * **A line, whatever is set into it, and a line**, in a flex line with no
 * gap, so the two halves take what the content leaves and a divider with
 * nothing in it is one continuous line. The space belongs to the content,
 * which takes it away with it when there is none.
 *
 * **The inset is space taken off both ends of the line**, so a divider
 * between list rows can start where the text starts.
 *
 * **Content toward one end** keeps a short length of line before it under
 * `content-placement="start"` and after it under `end`. The web gives the
 * length only where content is set in. A phone gives it to the first or the
 * last line whether or not there is content, which draws the same line,
 * since the two halves meet with no gap.
 */
export default styles(
  root,
  {
    prefix: 'divider',
    hooks: {
      color: token('color-border'),
      contentColor: token('color-foreground-muted'),
      contentFontFamily: token('font-sans'),
      contentFontSize: token('text-xs'),
      contentFontWeight: inherit(),
      contentGap: token('space-sm'),
      contentOffset: token('space-lg'),
      length: null,
      padding: token('space-none'),
      paddingEnd: null,
      paddingStart: null,
      thickness: token('border-separator'),
    },
    own: { dividerThickness: null },
    props: { contentPlacement: oneOf(['end', 'start']) },
    stylesheet: 'divider/root/divider-root.generated.css',
  },
  ({ hook, include, on, own, rule }) => [
    on('host', [
      rule({
        alignItems: 'center',
        display: 'flex',
        own: { dividerThickness: hook.thickness },
      }),
      rule({
        paddingInlineEnd: first(hook.paddingEnd, hook.padding),
        paddingInlineStart: first(hook.paddingStart, hook.padding),
      }),
      /* Stretched to the flex or grid parent, so a divider between toolbar
         items matches them without being told how tall they are, unless
         `--divider-length` says how long it is. */
      rule(
        { vertical: true },
        {
          paddingBlockEnd: first(hook.paddingEnd, hook.padding),
          paddingBlockStart: first(hook.paddingStart, hook.padding),
          paddingInline: token('space-none'),
          alignSelf: 'stretch',
          display: 'inline-flex',
          flexDirection: 'column',
          justifyContent: 'center',
          /* One line of text is the least the divider is, where its parent
             resolves to no height, **on the host and not on each half**: each half
             of an empty divider held its own 1em, so the pair ran 2em long whatever
             length was asked, 26 pixels from the top of a 16 pixel box (measured in
             the app's pane toggles, December 14, 2026). A shorter length lowers the
             floor with it. */
          minBlockSize: fn('min', '1em', hook.length('1em')),
        },
      ),
    ]),
    /* What is set into the line, and the space either side of it. */
    on('content', [
      rule({
        color: hook.contentColor,
        marginInline: hook.contentGap,
        display: 'inline-flex',
        flex: '0 0 auto',
        fontFamily: hook.contentFontFamily,
        fontSize: hook.contentFontSize,
        fontWeight: hook.contentFontWeight,
        lineHeight: token('leading-tight'),
        whiteSpace: 'nowrap',
      }),
      /* Nothing set in: no region, and no gap either side of it. */
      rule({ part: { 'data-empty': true } }, { display: 'none' }),
      native([rule({ hidden: true }, { display: 'none' })]),
      rule({ vertical: true }, { marginBlock: hook.contentGap, marginInline: token('space-none') }),
    ]),
    /* An element set in keeps to one line too, over a white-space of its
       own. The words a phone sets in take the content's one line. */
    on({ part: 'content', inner: 'slot::slotted(*)' }, [web([rule({ whiteSpace: 'nowrap' })])]),
    on('line', [
      rule({ backgroundColor: hook.color }),
      /* `flex: 1` and no full width, so the two halves share what the content
         leaves. */
      rule({ vertical: false }, { blockSize: own.dividerThickness, flex: '1 1 0' }),
      /* **The length caps the rule, and the host still stretches to its row**,
         so a short rule sits centered on the row's middle rather than at its
         top. A length set on the host itself made it a fixed box, which a flex row
         placed at its start. Each half takes at most half the length, and with no
         length set the cap is invalid and so none, and the halves share the row. */
      rule(
        { vertical: true },
        {
          flex: '1 1 0',
          inlineSize: own.dividerThickness,
          maxBlockSize: quotient(hook.length, 2),
          minBlockSize: 0,
        },
      ),
      native([
        rule(
          [
            { child: 'first', contentPlacement: 'start' },
            { child: 'last', contentPlacement: 'end' },
          ],
          { flex: ['0', '0', hook.contentOffset] },
        ),
      ]),
      /* Forced colors paint every background the page's Canvas color, so the
         line keeps the text color, as an `<hr>` does there. */
      rule(
        { forcedColors: true },
        { web: { backgroundColor: 'CanvasText', forcedColorAdjust: 'none' } },
      ),
    ]),
    /* Written out: the vocabulary names no part beside another, and no slot in a state. */
    on(
      {
        part: 'line',
        selector:
          ':host([content-placement="start"]) [part="line"]:has(+ [part="content"]:not([data-empty])),\n:host([content-placement="end"]) [part="content"]:not([data-empty]) + [part="line"]',
      },
      [web([rule({ flex: ['0', '0', hook.contentOffset] })])],
    ),
    /* A rule, which prints. */
    include(printEconomy),
  ],
)
