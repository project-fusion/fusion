import { token, web } from '../style.js'
import { fragment } from '../table.js'

/** The `danger` tone's own mark, `x-circle-fill`, as Callout and Toast draw it. */
const mark =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Cpath d='M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24m37.66 130.34a8 8 0 0 1-11.32 11.32L128 139.31l-26.34 26.35a8 8 0 0 1-11.32-11.32L116.69 128l-26.35-26.34a8 8 0 0 1 11.32-11.32L128 116.69l26.34-26.35a8 8 0 0 1 11.32 11.32L139.31 128Z'/%3E%3C/svg%3E\")"

/**
 * What a collection says when its rows did not load: the same line as
 * `collection-state`, except that each family writes its own color hook in the
 * danger ink, since it is news you act on, and its own inset.
 */
export default fragment(
  'collection-error',
  {
    parts: ['error'],
    own: { collectionInsetBlock: null, collectionInsetInline: null },
  },
  ({ on, own, rule }) => [
    on('error', [
      rule({
        fontFamily: token('font-sans'),
        fontSize: token('text-sm'),
        margin: token('space-none'),
        paddingBlock: own.collectionInsetBlock(token('space-md')),
        paddingInline: own.collectionInsetInline(token('space-sm')),
        textAlign: 'center',
      }),
    ]),
    /* **The danger mark before the line**, in its ink and at the size of the
       text, so a list that did not load reads apart from one that is empty by
       more than its color. A pseudo-element, so a screen reader hears no word
       for it. Forced colors paint every background the canvas, which took the
       mark, a fill under a mask, with it. */
    on({ before: 'error' }, [
      web([
        rule({
          backgroundColor: 'currentColor',
          blockSize: '1.125em',
          content: '""',
          display: 'inline-block',
          inlineSize: '1.125em',
          marginInlineEnd: token('space-xs'),
          maskImage: mark,
          maskRepeat: 'no-repeat',
          maskSize: ['100%', '100%'],
          verticalAlign: '-0.1875em',
        }),
        rule({ forcedColors: true }, { backgroundColor: 'CanvasText', forcedColorAdjust: 'none' }),
      ]),
    ]),
  ],
)
