import { difference, fn, inherit, product, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * The panel "+N more" opens, which `Legend` under `overflow="more"` and
 * `Graph` under `legend-overflow="more"` draw as the same panel: a heading
 * with a count, a field that narrows the entries, the entries with their
 * boxes, and a footer that shows or hides them all.
 *
 * **The panel is the surface a menu opens on**: opaque, raised, in the top
 * layer. As wide as a menu, and no taller than the window leaves, with the
 * entries scrolling between the field and the footer.
 *
 * **The hooks are private, and each family points them at its own**:
 * `legend-panel-fill`, `legend-panel-size`, and `legend-find-fill`. The
 * family draws the button that opens the panel and the swatch in it, since a
 * chart's swatch is a square and a graph's is a dot.
 *
 * **Web only**, all of it: a phone's legend wraps and shows every entry.
 */
export default fragment(
  'legend-more',
  {
    parts: [
      'more-checkbox',
      'more-count',
      'more-entries',
      'more-entry',
      'more-entry-count',
      'more-find',
      'more-footer',
      'more-header',
      'more-name',
      'more-none',
      'more-panel',
      'more-swatch',
      'more-title',
    ],
    own: { legendFindFill: null, legendPanelFill: null, legendPanelSize: null },
  },
  ({ on, own, rule }) => [
    on('more-panel', [
      web([
        rule({
          backgroundColor: own.legendPanelFill(token('color-surface-overlay')),
          border: [token('border-floating'), 'solid', token('color-border')],
          borderRadius: token('radii-floating'),
          boxShadow: token('shadow-floating'),
          boxSizing: 'border-box',
          color: token('color-foreground'),
          /* A column, the entries taking what the heading, the field and the
             footer leave: a grid of four rows put the field in the scrolling row
             once a sheet drew its grip first. */
          display: 'flex',
          flexDirection: 'column',
          fontFamily: token('font-sans'),
          inlineSize: fn(
            'min',
            own.legendPanelSize('18rem'),
            difference('100vw', product(token('space-md'), 2)),
          ),
          inset: 'auto',
          margin: 0,
          maxBlockSize: fn('min', '26rem', difference('100dvh', product(token('space-md'), 2))),
          overflow: 'hidden',
          padding: 0,
        }),
        rule({ part: { hidden: true } }, { display: 'none' }),
      ]),
    ]),
    on('more-header', [
      web([
        rule({
          alignItems: 'baseline',
          display: 'flex',
          flex: 'none',
          gap: token('space-sm'),
          justifyContent: 'space-between',
          padding: [token('space-sm'), token('space-sm'), token('space-xs')],
        }),
      ]),
    ]),
    on('more-title', [
      web([rule({ fontSize: token('text-sm'), fontWeight: token('weight-semibold') })]),
    ]),
    on('more-count', [
      web([
        rule({
          color: token('color-foreground-muted'),
          fontSize: token('text-xs'),
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        }),
      ]),
    ]),
    on('more-find', [
      web([
        rule({
          appearance: 'none',
          backgroundColor: own.legendFindFill(token('color-background')),
          blockSize: token('size-control'),
          border: [token('border-thin'), 'solid', token('color-border')],
          borderRadius: token('radii-sm'),
          boxSizing: 'border-box',
          color: token('color-foreground'),
          flex: 'none',
          fontFamily: inherit(),
          fontSize: fn('max', token('text-field-min'), token('text-sm')),
          margin: [0, token('space-sm'), token('space-xs')],
          minInlineSize: 0,
          paddingInline: token('space-xs'),
        }),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: product(token('size-focus-offset'), '-1'),
          },
        ),
      ]),
    ]),
    on({ placeholder: 'more-find' }, [web([rule({ color: token('color-foreground-muted') })])]),
    on('more-entries', [
      web([
        rule({
          flex: '1 1 auto',
          listStyle: 'none',
          margin: 0,
          minBlockSize: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          padding: [0, token('space-2xs'), token('space-2xs')],
        }),
      ]),
    ]),
    on('more-entry', [
      web([
        rule({
          alignItems: 'center',
          borderRadius: token('radii-sm'),
          display: 'flex',
          fontSize: token('text-sm'),
          minBlockSize: token('size-control'),
          paddingInline: token('space-xs'),
        }),
        rule({ canHover: true, hover: true }, { backgroundColor: token('color-hover') }),
      ]),
    ]),
    /* The box's label runs the row's width, so the count sits at its end. */
    on('more-checkbox', [web([rule({ flex: '1 1 auto', minInlineSize: 0 })])]),
    /* Written out: the label inside the box is the checkbox's own, so it is
       reached as its part: the swatch, the name and the count in one row, the
       count at its end. */
    on({ part: 'more-checkbox', selector: '[part="more-checkbox"]::part(label)' }, [
      web([
        rule({
          alignItems: 'center',
          display: 'flex',
          flex: '1 1 auto',
          gap: token('space-xs'),
          minInlineSize: 0,
        }),
      ]),
    ]),
    on({ part: 'more-checkbox', selector: '[part="more-checkbox"]::part(field)' }, [
      web([rule({ inlineSize: '100%' })]),
    ]),
    on({ part: 'more-name', selector: '[part~="more-entry-hidden"] [part="more-name"]' }, [
      web([rule({ color: token('color-foreground-muted') })]),
    ]),
    on('more-name', [
      web([
        rule({
          flex: '1 1 auto',
          minInlineSize: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }),
      ]),
    ]),
    on('more-entry-count', [
      web([
        rule({
          color: token('color-foreground-muted'),
          fontSize: token('text-xs'),
          fontVariantNumeric: 'tabular-nums',
          marginInlineStart: 'auto',
        }),
      ]),
    ]),
    on('more-none', [
      web([
        rule({
          color: token('color-foreground-muted'),
          fontSize: token('text-sm'),
          margin: 0,
          padding: token('space-sm'),
        }),
      ]),
    ]),
    on('more-footer', [
      web([
        rule({
          borderBlockStart: [token('border-thin'), 'solid', token('color-border')],
          display: 'grid',
          flex: 'none',
          gap: token('space-xs'),
          gridTemplateColumns: '1fr 1fr',
          padding: [token('space-xs'), token('space-sm')],
        }),
      ]),
    ]),
    on('more-swatch', [web([rule({ display: 'inline-block', flex: '0 0 auto' })])]),
  ],
)
