import tabsEdges from '../../../fragments/tabs-edges.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  fn,
  hookOf,
  list,
  measured,
  product,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import tabs from './headless.js'

/**
 * A tab set's styled tier.
 *
 * **The set styles its tabs through private values**, `tab-height`,
 * `tab-radius` and the rest, which reach each slotted tab through the flat tree.
 * The tab's own table reads them, and its fallbacks are what a tab with no set
 * around it would draw.
 *
 * **The indicator is placed by measurement.** The root measures the selected
 * tab and sets `--indicator-x`, `--indicator-y` and its size, and the rules
 * below add the offset each marker wants.
 */
export default styles(
  tabs,
  {
    prefix: 'tabs',
    hooks: ({ own }) => ({
      gap: token('space-2xs'),
      indicatorColor: null,
      indicatorRadius: own.indicatorRadius(token('radii-none')),
      indicatorShadow: own.indicatorShadow('none'),
      indicatorThickness: token('border-thick'),
      ruleColor: token('color-border'),
      scrollBackgroundColor: token('color-surface'),
    }),
    own: {
      indicatorBlock: null,
      indicatorColor: null,
      indicatorOffset: null,
      indicatorOffsetX: null,
      indicatorRadius: null,
      indicatorShadow: null,
      tabHeight: null,
      tabHoverSurface: null,
      tabInlineSize: null,
      tabJustify: null,
      tabRadius: null,
      tabSelectedShadow: null,
      tabSelectedSurface: null,
      tabsDismissRest: null,
      tabsInlineSign: null,
      tabsInset: null,
      tabsPanelPaddingBlockStart: null,
      tabsPanelPaddingInlineStart: null,
      tabsRule: null,
    },
    props: {
      bleed: false,
      dismissMarks: oneOf(['always', 'hover']),
      emphasis: oneOf(['subtle']),
      width: oneOf(['auto', 'full']),
    },
  },
  ({ hook, include, on, own, rule }) => [
    on('host', [
      rule({
        display: 'grid',
        /* The tab strip takes what it needs, the panels take the rest. `minmax(0,
           1fr)`, because a `1fr` track keeps an automatic minimum and refuses to
           shrink under its content, which is the whole question here. A tab set
           given 12rem is 12rem, and with no height set the row still sizes to
           content. */
        gridTemplateRows: 'auto minmax(0, 1fr)',
        minBlockSize: 0,
        /* The default look, and where every marker starts from: a raised pill on
           the selected tab and nothing at all behind the row. */
        own: {
          tabsRule: 'none',
          tabHoverSurface: token('color-hover'),
          tabRadius: token('radii-sm'),
          tabSelectedShadow: token('shadow-sm'),
          tabSelectedSurface: token('color-surface-raised'),
        },
      }),
      /* Underlined. */
      rule(
        { marker: 'underlined' },
        {
          own: {
            tabsRule: fn('linear-gradient', hook.ruleColor, hook.ruleColor),
            tabRadius: token('radii-none'),
            tabSelectedShadow: 'none',
            tabSelectedSurface: 'transparent',
          },
        },
      ),
      rule({ marker: 'segmented' }, { own: { tabSelectedSurface: 'transparent' } }),
      /* **Hanging on the keyline**, under `bleed`, Toggle Group's rule. The thumb is
         the state fill, so the thumb starts the fill outdent before the strip's
         edge and each tab's inset is the outdent, which puts the first label on
         the edge. */
      rule(
        { bleed: true, marker: 'segmented' },
        { '--tabs-tab-padding-inline': token('space-fill-outdent') },
      ),
      /* The default pill is the selected wash, so a hovered tab takes a quieter one. */
      rule(
        { marker: false },
        {
          own: {
            tabHoverSurface: token('color-hover-subtle'),
            tabSelectedSurface: 'transparent',
            tabSelectedShadow: 'none',
          },
        },
      ),
      /* Vertical: the tabs in a column at the inline start, the panels beside them. */
      rule(
        { orientation: 'vertical' },
        {
          gridTemplateColumns: 'auto minmax(0, 1fr)',
          gridTemplateRows: 'minmax(0, 1fr)',
          own: {
            /* Which way the inline axis runs, for the bar at the column's inline end. */
            tabsInlineSign: 1,
            tabsPanelPaddingBlockStart: token('space-none'),
            tabsPanelPaddingInlineStart: token('space-md'),
          },
        },
      ),
      rule({ dir: 'rtl', orientation: 'vertical' }, { own: { tabsInlineSign: '-1' } }),
      /* Print: the panel that is open, without the strip that would open another. */
      rule({ print: true }, { boxShadow: 'none', overflow: 'visible' }),
      /* `dismiss-marks="hover"`: each tab reads this and shows its mark only while it
         is current, hovered, or holds focus. A private value, inherited by the
         tabs, because the set decides and each tab draws. */
      rule({ dismissMarks: 'hover' }, { own: { tabsDismissRest: 0 } }),
    ]),
    /* The tabs stack above the mark. */
    on({ slotted: 'helix-tab' }, [
      rule({ position: 'relative', zIndex: token('layer-raised') }),
      /* A tab fills the column and its words start at its inline start. */
      rule(
        { orientation: 'vertical' },
        { own: { tabInlineSize: '100%', tabJustify: 'flex-start' } },
      ),
      /* **`width="full"`: the strip fills its row, and the tabs share it
         evenly**, as a segmented control does across a phone. After the
         markers, which keep the strip as wide as its tabs. */
      rule({ width: 'full' }, { flex: 1, own: { tabInlineSize: '100%' } }),
      /* Each tab's own wash goes while the shape draws it. Set on the tabs, so
         the shape, which reads the strip's value, keeps it. */
      web([
        rule(
          { gliding: true },
          {
            '--tabs-tab-hover-background-color': 'transparent',
            own: { tabHoverSurface: 'transparent' },
          },
        ),
      ]),
    ]),
    /* **The hover wash, as one shape that glides** from tab to tab while a
       mouse or pen moves along the strip, in place of each tab's own, which
       goes while the set is gliding. Placed where the pointer arrives and
       faded in; it slides only once `data-gliding` says it has arrived, so it
       never slides in from where it was last. Before the tabs, so it draws
       behind them. A phone has no pointer to follow. */
    on('highlight', [
      web([
        rule({
          backgroundColor: hookOf(
            'tabs-tab',
            'hover-background-color',
            own.tabHoverSurface(token('color-hover')),
          ),
          blockSize: measured('indicator-block-size', 0),
          borderRadius: hookOf('tabs-tab', 'radius', own.tabRadius(token('radii-none'))),
          /* Shown here: the headless tier keeps it hidden, out of the strip's layout. */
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
    on('tabs', [
      /* The rule is a background, which is what lets a tab sit on it. */
      rule({
        backgroundImage: own.tabsRule('none'),
        backgroundPosition: 'bottom',
        backgroundRepeat: 'repeat-x',
        backgroundSize: ['100%', token('border-separator')],
        display: 'flex',
        gap: hook.gap,
        overflowX: 'auto',
      }),
      /* Segmented. */
      rule(
        { marker: 'segmented' },
        {
          backgroundColor: token('color-surface-sunken'),
          blockSize: token('size-control'),
          border: [token('border-thin'), 'solid', token('color-border')],
          borderRadius: token('radii-sm'),
          justifySelf: 'start',
          padding: token('space-2xs'),
          inlineSize: 'fit-content',
          own: {
            /* The selected tab paints nothing of its own: the pill behind it is the mark,
               and a fill here covered the pill and stopped its slide. */
            tabSelectedSurface: 'transparent',
            /* The control is the height of a control, and the tabs are what is left
               inside it. The same fix Toggle Group carries, and the same reason for
               `100%` over arithmetic: it resolves against the track's content box, so
               the padding and the border are subtracted by the box model, with no
               number here to keep in step with them. */
            tabHeight: '100%',
          },
        },
      ),
      /* The strip is the containing block, so the mark is positioned against the
         row of tabs, inside the component. */
      rule({ position: 'relative' }),
      rule(
        { orientation: 'vertical' },
        {
          alignContent: 'start',
          backgroundPosition: 'right',
          backgroundRepeat: 'repeat-y',
          backgroundSize: [token('border-separator'), '100%'],
          flexDirection: 'column',
          overflowX: 'visible',
          overflowY: 'auto',
        },
      ),
      rule({ dir: 'rtl', orientation: 'vertical' }, { backgroundPosition: 'left' }),
      rule({ width: 'full' }, { inlineSize: 'auto', justifySelf: 'stretch' }),
      /* The segmented groove grows down with its tabs, and keeps its own width
         when the tabs fill the row. */
      rule(
        { orientation: 'vertical', marker: 'segmented' },
        { blockSize: 'auto', justifySelf: 'start', own: { tabHeight: 'initial' } },
      ),
    ]),
    include(tabsEdges),
    /* The track under `bleed` keeps its edge, drawn clear, and its padding, so the
       thumb sits the same inset in on every side, and the track starts the outdent
       and that inset before the edge. The thumb takes a row fill's corner and the
       track that corner plus the inset, so the two nest at every density. The cap
       counts the hang, as Toggle Group's does. */
    on('tabs', [
      rule(
        { bleed: true, marker: 'segmented' },
        {
          own: { tabsInset: sum(token('border-thin'), token('space-2xs')) },
          borderColor: 'transparent',
          borderRadius: sum(hookOf('tabs', 'indicator-radius', token('radii-sm')), own.tabsInset),
          marginInlineStart: product(sum(token('space-fill-outdent'), own.tabsInset), '-1'),
          maxInlineSize: sum('100%', token('space-fill-outdent'), own.tabsInset),
        },
      ),
    ]),
    /* The scroll buttons under `scroll-controls` hold to the ends of the strip as
       it scrolls, over the tabs that pass under them. Hidden, they draw no box. */
    on(
      ['scroll-start', 'scroll-end'],
      [
        rule({
          alignItems: 'center',
          backgroundColor: hook.scrollBackgroundColor,
          border: 'none',
          color: token('color-foreground-muted'),
          web: { cursor: 'pointer' },
          display: 'inline-flex',
          flex: 'none',
          justifyContent: 'center',
          paddingInline: token('space-2xs'),
          position: 'sticky',
          zIndex: token('layer-sticky'),
        }),
        rule({ part: { hidden: true } }, { display: 'none' }),
        rule({ hover: true }, { color: token('color-foreground') }),
      ],
    ),
    on('scroll-start', [
      rule({ insetInlineStart: 0 }),
      rule(
        { orientation: 'vertical' },
        { insetBlockStart: 0, insetInlineStart: 'auto', paddingBlock: token('space-2xs') },
      ),
    ]),
    on('scroll-end', [
      rule({ insetInlineEnd: 0 }),
      rule(
        { orientation: 'vertical' },
        { insetBlockEnd: 0, insetInlineEnd: 'auto', paddingBlock: token('space-2xs') },
      ),
    ]),
    /* The glyph each scroll button draws where none is slotted. */
    on(
      ['scroll-start-mark', 'scroll-end-mark'],
      [rule({ blockSize: token('size-icon'), inlineSize: token('size-icon') })],
    ),
    /* A slotted replacement is sized like the default, so swapping it does not
       move the strip. */
    on({ region: ['scroll-start-icon', 'scroll-end-icon'], slotted: '*' }, [
      rule({
        '--icon-size': token('size-icon'),
        blockSize: token('size-icon'),
        inlineSize: token('size-icon'),
      }),
    ]),
    /* Panels share one cell, one over another. */
    on('panels', [
      rule({
        display: 'grid',
        gridTemplateRows: 'minmax(0, 1fr)',
        minBlockSize: 0,
        minInlineSize: 0,
      }),
    ]),
    /* One mark, traveling. */
    on('indicator', [
      rule({
        backgroundColor: own.indicatorColor('transparent'),
        blockSize: own.indicatorBlock(token('border-thick')),
        borderRadius: hook.indicatorRadius,
        boxShadow: hook.indicatorShadow,
        inlineSize: measured('indicator-inline-size', 0),
        insetBlockStart: 0,
        insetInlineStart: 0,
        opacity: 0,
        position: 'absolute',
        /* Where the tab is, plus where in the tab this mark goes. Dropping the
           measured `y` is invisible wherever the tabs fill their strip, which is
           every appearance's own layout and every example, and wrong the moment
           anything gives the strip height of its own: the sandbox's panel puts
           32px tabs in a 48px row, and the pill then draws seven and a half pixels
           above the label it is marking. */
        translate: [
          sum(measured('indicator-x', '0px'), own.indicatorOffsetX('0px')),
          sum(measured('indicator-y', '0px'), own.indicatorOffset('0px')),
        ],
        /* It slides and then settles: `emphasized` overshoots slightly and comes
           back, which is the breath. */
        transition: list(
          ['translate', token('duration-normal'), token('easing-emphasized')],
          ['inline-size', token('duration-normal'), token('easing-emphasized')],
          ['opacity', token('duration-fast'), token('easing-standard')],
        ),
        zIndex: token('layer-base'),
      }),
      rule({ part: { 'data-placed': true } }, { opacity: 1 }),
      /* Underline: a bar along the bottom of the strip, on the rule it replaces. */
      rule(
        { marker: 'underlined' },
        {
          own: {
            indicatorBlock: hook.indicatorThickness,
            indicatorColor: hook.indicatorColor(token('color-primary')),
            indicatorOffset: difference(
              measured('indicator-block-size', '0px'),
              hook.indicatorThickness,
            ),
          },
        },
      ),
      /* Segmented: the same mark, grown to the tab's own box. */
      rule(
        { marker: 'segmented' },
        {
          own: {
            indicatorBlock: measured('indicator-block-size', 0),
            /* The press wash in dark, as Toggle Group's indicator: `overlay` on the groove
               measured 1.06:1, and the wash is 1.84:1, a step past the hover wash at 1.38:1. */
            indicatorColor: hook.indicatorColor(
              scheme(token('color-surface-overlay'), token('color-press')),
            ),
            indicatorRadius: token('radii-inset'),
            indicatorShadow: token('shadow-sm'),
            indicatorOffset: '0px',
          },
        },
      ),
      /* The thumb under `bleed` takes a row fill's corner, which the track's
         corner is derived from above. */
      rule({ bleed: true, marker: 'segmented' }, { own: { indicatorRadius: token('radii-sm') } }),
      /* The default is a pill too, so it travels for the same reason. */
      rule(
        { marker: false },
        {
          own: {
            indicatorBlock: measured('indicator-block-size', 0),
            /* **Navigation's pill**, `surface-sunken`, with no edge and no
               shadow, as App Header's current item is. The selected wash was
               tried here after a white raised pill, and the owner chose the
               pill from before the rounds in Navigation's color, November 10,
               2026: over white the hover is #f2f2f2 and the selection
               #eaeaea. */
            indicatorColor: hook.indicatorColor(token('color-surface-sunken')),
            indicatorRadius: token('radii-sm'),
            indicatorOffset: '0px',
          },
        },
      ),
      /* The bar stands along the column's inline end, on the rule it replaces. */
      rule(
        { orientation: 'vertical', marker: 'underlined' },
        {
          inlineSize: hook.indicatorThickness,
          own: {
            indicatorBlock: measured('indicator-block-size', 0),
            indicatorOffset: '0px',
            indicatorOffsetX: product(
              difference(measured('indicator-inline-size', '0px'), hook.indicatorThickness),
              own.tabsInlineSign(1),
            ),
          },
        },
      ),
      /* `subtle`: the mark as a tint, with no edge and no shadow. The same wash the
         tab under the pointer takes, a step stronger, so the current tab still reads
         as current beside one being hovered. */
      rule(
        [
          { emphasis: 'subtle', marker: false },
          { emphasis: 'subtle', marker: 'segmented' },
        ],
        {
          own: {
            indicatorColor: hook.indicatorColor(token('color-selected')),
            indicatorShadow: 'none',
          },
        },
      ),
      rule(
        { emphasis: 'subtle', marker: 'underlined' },
        { own: { indicatorColor: hook.indicatorColor(token('color-foreground')) } },
      ),
    ]),
  ],
)
