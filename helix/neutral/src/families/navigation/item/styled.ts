import { difference, list, product, quotient, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import item from './headless.js'

/**
 * A navigation item's styled tier.
 *
 * **It draws what the `data-navigation-item` recipe gives a link of your
 * own**, hook for hook, so an item and a page's own link stand alike in one
 * bar. The host is the destination's box, which the navigation's mark
 * measures, and the link fills it.
 *
 * **What the navigation around it says comes in private values**: the
 * display and the start-aligned words of a column, and the floor a
 * segmented track takes away. The fallbacks are a destination in a bar.
 */
export default styles(
  item,
  {
    prefix: 'navigation-item',
    hooks: {
      color: token('color-foreground-muted'),
      currentColor: token('color-foreground'),
      currentFontWeight: token('weight-semibold'),
      fontSize: token('text-sm'),
      fontWeight: token('weight-medium'),
      gap: token('space-xs'),
      hoverBackgroundColor: token('color-hover-subtle'),
      hoverColor: token('color-foreground'),
      paddingInline: token('space-sm'),
      radius: token('radii-sm'),
    },
    own: {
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
    },
  },
  ({ hook, on, own, rule }) => [
    /* The destination's box: the bar's height, with a floor as well, since
       the share resolves only for a destination that is the bar's child. It
       stands above the mark, which sits behind every destination. */
    on('host', [
      rule({
        blockSize: own.navigationItemBlockSize('100%'),
        display: own.navigationItemDisplay('inline-flex'),
        inlineSize: own.navigationItemTile('auto'),
        minBlockSize: own.navigationItemFloor(token('size-control-sm')),
        position: 'relative',
        zIndex: token('layer-raised'),
      }),
    ]),
    /* Written out: the web's own attribute on the host. */
    on({ part: 'host', selector: ':host([hidden])' }, [web([rule({ display: 'none' })])]),
    on('link', [
      rule({
        alignItems: 'center',
        backgroundColor: 'transparent',
        borderRadius: hook.radius,
        color: hook.color,
        web: { cursor: 'pointer' },
        display: 'flex',
        flexGrow: 1,
        fontFamily: token('font-sans'),
        fontSize: hook.fontSize,
        fontWeight: hook.fontWeight,
        /* Between the icon, the name and what follows it. An empty region draws
           no box, so a name alone has no gap beside it. */
        gap: hook.gap,
        justifyContent: own.navigationItemJustify('center'),
        minInlineSize: 0,
        paddingInline: own.navigationItemPaddingInline(hook.paddingInline),
        textDecoration: 'none',
        transition: list(
          ['background-color', token('duration-feedback'), token('easing-feedback')],
          ['color', token('duration-feedback'), token('easing-feedback')],
        ),
        whiteSpace: 'nowrap',
      }),
      rule(
        { hover: true },
        {
          /* While the navigation's highlight glides under the pointer, it draws
             the wash, and the private value takes this one away. */
          backgroundColor: own.navigationItemHoverSurface(hook.hoverBackgroundColor),
          color: hook.hoverColor,
        },
      ),
      rule({ active: true }, { backgroundColor: token('color-press') }),
      /* No surface of its own: the mark is the navigation's. */
      rule(
        { current: 'page' },
        {
          color: hook.currentColor,
          fontWeight: hook.currentFontWeight,
        },
      ),
      /* A section above the page showing takes the mark too, and its words
         are at full strength under it. */
      rule({ current: 'true' }, { color: hook.currentColor }),
      /* The ring turns inward, because the bar has no room to draw it outside. */
      rule(
        { focusVisible: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
          outlineOffset: product(token('size-focus-offset'), '-1'),
        },
      ),
    ]),
    /* A row of destinations reaches the target in a transparent box, above and
       below only, since the destinations sit side by side. A column turns it off,
       since rows touch and a box past one would take the press from its neighbor. */
    on({ after: 'link' }, [
      rule({
        content: '""',
        display: own.navigationItemTarget('block'),
        insetBlock: quotient(difference(token('size-target'), '100%'), '-2'),
        insetInline: 0,
        position: 'absolute',
      }),
    ]),
    /* **The name gives way to the end content**, and ends in an ellipsis, as a
       row's does elsewhere. Collapsed, the navigation takes it out of sight in
       private values and leaves it the link's name.

       **Down a column the name takes the free space**, so what follows it sits
       together at the row's end. */
    on('label', [
      rule({
        marginInlineEnd: own.navigationItemLabelPush(0),
        minInlineSize: 0,
        web: { overflow: 'hidden', textOverflow: 'ellipsis' },
      }),
      web([
        rule({
          clipPath: own.navigationItemLabelClip('none'),
          maxInlineSize: own.navigationItemLabelMax('none'),
          position: own.navigationItemLabelPosition('static'),
        }),
      ]),
    ]),
    on({ region: 'start', slotted: '*' }, [rule({ flex: 'none' })]),
    /* **Collapsed, everything at the end leaves the flow.** A count sits over the
       tile's corner, as a Badge does over an Icon Button, and anything else at the
       end, such as a key, is hidden. */
    on({ region: 'end', slotted: '*' }, [
      rule({ flex: 'none' }),
      web([rule({ position: own.navigationItemEndPosition('static') })]),
    ]),
    on({ region: 'end', slotted: 'helix-badge' }, [
      web([
        rule({
          insetBlockStart: own.navigationItemCorner('auto'),
          insetInlineEnd: own.navigationItemCorner('auto'),
        }),
      ]),
    ]),
    on({ region: 'end', slotted: ':not(helix-badge)' }, [
      web([rule({ visibility: own.navigationItemAside('inherit') })]),
    ]),
  ],
)
