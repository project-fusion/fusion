import floatingEntrance from '../../../fragments/floating-entrance.js'
import floatingPanel from '../../../fragments/floating-panel.js'
import rowFragment from '../../../fragments/row.js'
import {
  difference,
  first,
  fn,
  hookOf,
  measured,
  mix,
  native,
  product,
  scheme,
  sum,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import row from './headless.js'

/**
 * A menu row's styled tier. Its panel hooks are
 * the menu's, `--menu-*`.
 *
 * **A row is four columns**: what stands before the label, the label, the
 * words after it with any shortcut, and the check or the caret, the first
 * and the last as wide as the menu says the page keeps them. **A described
 * row is two lines**, the label over its description. It lights under the
 * pointer, rings inside its edge for the keyboard, and fades while
 * disabled. A checked row's check is in the full ink, and a caret in the
 * quiet one.
 *
 * **A flyout is the menu's own surface beside the row**, its material
 * included, which the menu hands down, and it grows out of the side it
 * opened on. It is the web's.
 *
 * **Selectors stay written out** for what the web marks on its slots and
 * its press: a description or trailing words that hold nothing, and a row
 * whose description holds something.
 */
export default styles(
  row,
  {
    prefix: 'menu',
    hooks: ({ own }) => ({
      itemDescriptionColor: token('color-foreground-muted'),
      itemDetailColor: token('color-foreground-muted'),
      itemEnd: '0px',
      itemHoverBackgroundColor: first(own.menuItemWash, token('color-hover')),
      itemStart: '0px',
    }),
    own: {
      floatingBorderColor: null,
      floatingBorderWidth: null,
      floatingBackgroundColor: null,
      floatingShadow: null,
      menuBleed: null,
      menuItemGlide: null,
      menuItemGlidePress: null,
      menuItemGlidePressDanger: null,
      menuItemInk: null,
      menuItemPress: null,
      menuItemRadius: null,
      menuItemWash: null,
      menuMaterialBackdrop: null,
      menuMaterialFill: null,
    },
    stylesheet: 'menu/item/menu-item.generated.css',
  },
  ({ hook, include, on, own, rule }) => {
    const ring = [token('size-focus-ring'), 'solid', token('color-focus-ring')] as const
    const column = sum(token('size-icon'), token('space-xs'))
    /* **The menu's highlight draws the wash while it glides**, and says so
       through `--_menu-item-glide`, which takes each row's own away. */
    const lit = own.menuItemGlide(hook.itemHoverBackgroundColor)
    const mark = {
      blockSize: token('size-icon'),
      gridColumn: 4,
      gridRow: 1,
      inlineSize: token('size-icon'),
      justifySelf: 'end',
    } as const
    return [
      on('host', [
        rule({ display: 'block' }),
        /* **`danger`, kept quiet.** The words and the leading mark take the danger
         ink, the highlight a wash of it at the hover wash's own strengths, so the
         row is as loud as its neighbors and only its hue says what it does. A
         disabled danger row is a disabled row. */
        rule(
          { tone: 'danger' },
          {
            own: {
              /* Mixed toward the ink in dark, where the danger ink alone read faint. */
              menuItemInk: scheme(
                token('color-danger'),
                mix(token('color-danger'), 75, token('color-foreground')),
              ),
              menuItemPress: scheme(
                mix(token('color-danger'), 16, 'transparent'),
                mix(token('color-danger'), 20, 'transparent'),
              ),
              /* The hover wash's own strengths, 8 and 12 percent. */
              menuItemWash: scheme(
                mix(token('color-danger'), 8, 'transparent'),
                mix(token('color-danger'), 12, 'transparent'),
              ),
            },
          },
        ),
        rule(
          { has: 'disabled', tone: 'danger' },
          { own: { menuItemInk: 'initial', menuItemPress: 'initial', menuItemWash: 'initial' } },
        ),
      ]),
      include(rowFragment),
      on('item', [
        rule({
          alignItems: 'center',
          textDecoration: 'none',
          borderRadius: own.menuItemRadius(token('radii-none')),
          color: own.menuItemInk(token('color-foreground')),
          display: 'grid',
          gridTemplateColumns: [hook.itemStart, fn('minmax', 0, '1fr'), 'auto', hook.itemEnd],
          /* The inset is padding on the row and nothing else. Under the menu's
             `bleed` it is the bleed, and the margin takes up the rest of the
             step, so the words stay on the headings' column whichever it is. */
          marginInline: difference(token('space-field'), own.menuBleed(token('space-field'))),
          paddingInline: own.menuBleed(token('space-field')),
          web: { cursor: 'pointer' },
          transition: ['background-color', token('duration-feedback'), token('easing-feedback')],
        }),
        native([rule({ hover: true }, { backgroundColor: lit })]),
        rule({ highlighted: true }, { backgroundColor: lit }),
        rule(
          { focusVisible: true },
          {
            borderRadius: token('radii-sm'),
            outline: ring,
            outlineOffset: product(token('size-focus-offset'), '-1'),
          },
        ),
        web([rule({ focusVisible: true }, { backgroundColor: lit })]),
        /* Dimmed by the row's own `disabled`, which holds in a filtered
           menu too, where the web marks the host disabled for the filter. */
        rule(
          { has: 'disabled' },
          { web: { cursor: 'not-allowed' }, opacity: token('opacity-disabled') },
        ),
        /* Over the menu's highlight, only the rest of the press: see the menu's table. */
        rule(
          { active: true },
          {
            backgroundColor: first(own.menuItemGlidePress, own.menuItemPress, token('color-press')),
          },
        ),
        /* **And a destructive row's press a step past its hover, 16 and 20%**, the
           rest of it over the menu's highlight, as a normal row's is. */
        rule(
          { active: true, lacks: 'disabled', tone: 'danger' },
          { backgroundColor: first(own.menuItemGlidePressDanger, own.menuItemPress) },
        ),
        /* Forced colors: a disabled row is GrayText, whole. */
        web([rule({ forcedColors: true, has: 'disabled' }, { color: 'GrayText', opacity: 1 })]),
      ]),
      /* Written out: under a pointer, the row that holds focus, since a pointer moves focus
         to the row it is over and a row it left keeps no wash. */
      on({ part: 'item', selector: '[part="item"]:hover:focus' }, [
        web([rule({ backgroundColor: lit })]),
      ]),
      /* **A destructive row under the pointer or the keys takes 12% in both
         schemes**: at the resting wash's 8% in light the row read as unlit. */
      on(
        {
          part: 'item',
          selector:
            ':host([tone="danger"]:not([disabled]):state(highlighted)) [part~="item"], :host([tone="danger"]:not([disabled])) [part~="item"]:hover:focus, :host([tone="danger"]:not([disabled])) [part~="item"]:focus-visible',
        },
        [
          web([
            rule({
              backgroundColor: own.menuItemGlide(
                hook.itemHoverBackgroundColor(mix(token('color-danger'), 12, 'transparent')),
              ),
            }),
          ]),
        ],
      ),
      on(
        {
          part: 'item',
          selector:
            ':host([tone="danger"]:not([disabled])) [part~="item"]:not([aria-disabled="true"]):active',
        },
        [web([rule({ backgroundColor: first(own.menuItemGlidePressDanger, own.menuItemPress) })])],
      ),
      on('start', [
        rule({
          '--icon-size': token('size-icon'),
          alignItems: 'center',
          boxSizing: 'border-box',
          /* `foreground-muted`, a step under the label: at `foreground-subtle` an
           outline icon of one and a half pixels read as faint beside its words
           (December 11, 2026). */
          color: own.menuItemInk(token('color-foreground-muted')),
          display: 'flex',
          justifyContent: 'center',
          paddingInlineEnd: token('space-xs'),
          minBlockSize: token('size-icon'),
        }),
        rule({ gridColumn: 1 }),
        /* A phone keeps the column the page keeps, empty or not. */
        native([
          rule({ inlineSize: hook.itemStart, paddingInlineEnd: token('space-none') }),
          rule({ started: true }, { paddingInlineEnd: token('space-xs') }),
        ]),
      ]),
      /* A phone's label takes what the row leaves, over its description. */
      on('label', [
        native([
          rule({ display: 'flex', flex: '1 1 0', flexDirection: 'column', minInlineSize: 0 }),
        ]),
      ]),
      on('tail', [
        native([
          rule({
            alignItems: 'center',
            display: 'flex',
            inlineSize: hook.itemEnd,
            justifyContent: 'flex-end',
          }),
        ]),
      ]),
      on({ region: 'default' }, [
        rule({
          display: 'block',
          gridColumn: 2,
          minInlineSize: 0,
          web: { overflowWrap: 'anywhere' },
        }),
      ]),
      on({ region: 'description' }, [
        rule({
          color: hook.itemDescriptionColor,
          display: 'block',
          fontWeight: token('weight-regular'),
          gridColumn: 2,
          gridRow: 2,
          minInlineSize: 0,
        }),
      ]),
      /* Written out: a condition reads no attribute of a slot. */
      on({ part: 'item', selector: 'slot[name="description"][data-empty]' }, [
        web([rule({ display: 'none' })]),
      ]),
      /* Two lines outgrow the row's least height, so they take an inset. */
      /* Written out: the vocabulary names no part beside another, and no slot in a state. */
      on(
        {
          part: 'item',
          selector: '[part="item"]:has(> slot[name="description"]:not([data-empty]))',
        },
        [web([rule({ paddingBlock: token('space-xs') })])],
      ),
      on('item', [native([rule({ described: true }, { paddingBlock: token('space-xs') })])]),
      on('end', [
        rule({
          alignItems: 'center',
          color: hook.itemDetailColor,
          display: 'flex',
          gap: token('space-2xs'),
          gridColumn: 3,
          paddingInlineStart: token('space-sm'),
        }),
        rule({ part: { 'data-empty': true } }, { display: 'none' }),
        native([rule({ hidden: true }, { display: 'none' })]),
      ]),
      /* **An icon after the label ends where a caret ends.** On a row that can be
         neither ticked nor opened, what is in `end` reaches through the mark's column
         to the row's edge, so an external link's arrow and a submenu's caret share
         one trailing edge: in the column before the mark it stood 24 pixels in from
         the caret above it (December 11, 2026). A shortcut stays in its own column,
         where the shortcuts of the rows that can be ticked line up with it. */
      /* Written out: the vocabulary names no slot that is drawn, and no part
         directly inside another. */
      on(
        {
          part: 'end',
          selector:
            ':host(:not([checkable])) [part="item"]:not(:has(> slot[name="chevron"])) > [part="end"]:not(:has(> [part="shortcut"]))',
        },
        [web([rule({ gridColumn: '3 / -1', justifyContent: 'end' })])],
      ),
      /* A row with nothing before its label draws no box there, and the
         column the menu keeps still lines its label up with its neighbors'. */
      on('start', [web([rule({ part: { 'data-empty': true } }, { display: 'none' })])]),
      on('mark', [rule(mark)]),
      on({ region: 'check', slotted: '*' }, [rule(mark)]),
      on({ region: 'chevron', slotted: '*' }, [rule(mark)]),
      on('mark', [
        rule({ color: token('color-foreground-subtle') }),
        rule({ checked: true }, { color: token('color-foreground') }),
        /* The caret points into the page, so it turns in a right-to-left
           page, as the web's mirror rule turns it. */
        native([rule({ dir: 'rtl', hasSubmenu: true }, { scale: '-1 1' })]),
      ]),
      on({ region: 'chevron', slotted: '*' }, [rule({ color: token('color-foreground-subtle') })]),
      on({ region: 'check', slotted: '*' }, [rule({ color: token('color-foreground') })]),
      /* **Phosphor's regular check, as Option draws it**, decided by the owner
         on November 11, 2026: a checked row is marked by a light tick, and a
         box, as Checkbox draws one, by a heavy one. The glyph the row writes
         is the bold check, so its path is hidden and the regular check is
         painted through a stencil in its place, in the same ink. Forced
         colors paint every background the canvas, which would take the
         stencil's fill with it; the ink it reads is already the forced one. */
      on({ part: 'mark', selector: 'slot[name="check"] > svg[part="mark"]' }, [
        web([
          rule({
            backgroundColor: 'currentColor',
            maskImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Cpath d='M104 192a8 8 0 0 1-5.7-2.3l-56-56a8 8 0 0 1 11.4-11.4L104 172.7 210.3 66.3a8 8 0 0 1 11.4 11.4l-112 112A8 8 0 0 1 104 192Z'/%3E%3C/svg%3E\")",
            maskPosition: 'center',
            maskRepeat: 'no-repeat',
            maskSize: 'contain',
          }),
          rule({ forcedColors: true }, { forcedColorAdjust: 'none' }),
        ]),
      ]),
      on({ part: 'mark', selector: 'slot[name="check"] > svg[part="mark"] > *' }, [
        web([rule({ display: 'none' })]),
      ]),
      /* A row's page draws where the row stood. */
      on({ region: 'submenu' }, [web([rule({ display: 'contents' })])]),
      on({ region: 'submenu', slotted: 'helix-divider' }, [
        rule({ marginBlock: token('space-2xs') }),
      ]),
      /* **A row's page keeps its own columns**, as a flyout's panel does on
         the web: a phone draws the page's rows inside the row. */
      on({ region: 'submenu', slotted: '*' }, [
        native([
          rule({ '--menu-item-start': '0px', '--menu-item-end': '0px' }),
          rule({ submenuStarted: true }, { '--menu-item-start': column }),
          rule({ submenuMarked: true }, { '--menu-item-end': column }),
        ]),
      ]),
      /* **A flyout's rows light themselves.** They inherit the menu's word
         that its highlight draws the wash, and the highlight is on the
         panel, which they are not on. */
      on({ part: 'surface', selector: '[part="surface"] ::slotted(*)' }, [
        web([
          rule({
            own: {
              menuItemGlide: 'initial',
              menuItemGlidePress: 'initial',
              menuItemGlidePressDanger: 'initial',
            },
          }),
        ]),
      ]),
      /* The flyout, the menu's own floating panel and entrance beside the row,
         handed the menu's hooks. */
      include(floatingPanel),
      include(floatingEntrance),
      on('surface', [
        rule({
          own: {
            floatingBorderColor: hookOf('menu', 'border-color', token('color-border-floating')),
            floatingBorderWidth: hookOf('menu', 'border-width', token('border-floating')),
            floatingBackgroundColor: first(
              hookOf('menu', 'background-color'),
              own.menuMaterialFill,
              token('color-surface-overlay'),
            ),
            floatingShadow: hookOf('menu', 'shadow', token('shadow-floating')),
          },
          '--menu-item-start': '0px',
          '--menu-item-end': '0px',
          backdropFilter: own.menuMaterialBackdrop('none'),
          maxBlockSize: hookOf(
            'menu',
            'max-block-size',
            measured('floating-available-block-size', 'none'),
          ),
          minInlineSize: hookOf('menu', 'min-inline-size', '12rem'),
          overflowY: 'auto',
          paddingBlock: token('space-xs'),
          paddingInline: token('space-none'),
        }),
        rule({ submenuStart: true }, { '--menu-item-start': column }),
        rule({ submenuMark: true }, { '--menu-item-end': column }),
        rule({ placedLeft: true }, { transformOrigin: ['100%', 0] }),
        rule({ placedRight: true }, { transformOrigin: [0, 0] }),
      ]),
    ]
  },
)
