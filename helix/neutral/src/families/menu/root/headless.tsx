import {
  Announce,
  bare,
  boolean,
  cancelable,
  headless,
  Layer,
  oneOf,
  Pressable,
  Slot,
  Text,
  View,
  Wrap,
  web,
} from '../../../render.js'
import { bind, derive } from '../../../tree.js'

/**
 * Menu's headless tier: a panel of rows that opens from its trigger, opened
 * on `open`, one page of rows showing at a time.
 *
 * **A press on the trigger opens the menu, and closes it while it is
 * open.** The trigger is passed into `trigger`, and the panel is placed
 * against it on the side `placement` names, `offset` from it, turned to the
 * other side where that one has no room. **Under `presentation="sheet"` it
 * is a sheet** along the window's bottom edge, and under `auto` where the
 * window is narrower than 640 pixels and the pointer is coarse, as a phone's
 * is; the web needs the `sheet` entry for either. Down and Up on the trigger open it
 * with focus on the first row or the last. Under `open-on="long-press"` a
 * press is the trigger's own, and a press held for half a second, or Alt
 * with Down or Up, opens it, the trigger described by `long-press-label`.
 *
 * **Choosing a row sends its `before-select`**, which reaches the menu's
 * handler and which a handler may refuse, then its `select`, and closes the menu once it stands, with
 * focus back on the trigger, unless `close-on-select` is false or the row's
 * own says otherwise. A choice row turns first, after its `before-check`,
 * and the menu sends `change` as the rows checked change. A close request
 * and a press outside close it too. Every way it opens and closes asks
 * `before-open` or `before-close` first, which a handler may refuse, and
 * `toggle` is sent once it stands the other way.
 *
 * **A row whose `submenu` holds rows opens that page** in place of the one
 * showing, on a press or the arrow along the line, with focus on its first
 * row. The header over the page holds the way back, named by `back-label`,
 * and the page's name, which names the panel. The way back, the arrow back,
 * and Escape go up one level, and Escape on the top page closes the menu.
 *
 * **The keys move among the rows of the page**, coming round at the ends,
 * Home and End go to the first and the last, and a typed letter moves to
 * the next row whose name starts with it. While `loading` holds, the panel
 * says `loading-text`, and with no rows `empty-text`, each told to a screen
 * reader too.
 *
 * **Under `context` the trigger is an area**, and the menu its context
 * menu: on a phone a long press on it opens the menu against it, and a
 * press is the area's own.
 *
 * **The web's**: `submenus="flyout"`, a panel beside its row, which a phone
 * drills into in place; the filter, `for`, and `targets`; a context menu
 * placed at the pointer; the rows a mouse resting on them focuses; and the
 * highlight that glides from row to row as focus moves, `gliding` while it
 * is on one. A phone has one panel at a time, no pointer to rest, and no
 * document to find an element in by its id, and lights the row it presses.
 *
 * **Held to `helix-menu`.** `helix system check` compares the props, the
 * events, the states, the regions, and the parts with what the manifest
 * says the element has.
 */
export default headless('menu', {
  props: {
    backLabel: 'Back',
    closeOnSelect: true,
    context: false,
    defaultOpen: false,
    emptyText: 'Nothing to show',
    /* `filter`, `filterLabel`, `filterable`, `for`, `noResultsText`,
       `resultsLabel`, and `targets` are the web's: the filter, an area by its
       id, and the things in it a context menu is about. */
    filter: web(''),
    filterable: web(false),
    filterLabel: web('Filter'),
    for: web(''),
    label: '',
    loading: false,
    loadingText: 'Loading',
    longPressLabel: 'Long press or press Alt+Down to show the menu',
    noResultsText: web('No matches'),
    offset: 4,
    open: boolean(),
    openOn: oneOf(['click', 'long-press'], 'click'),
    placement: oneOf(
      [
        'bottom',
        'bottom-end',
        'bottom-start',
        'left',
        'left-end',
        'left-start',
        'right',
        'right-end',
        'right-start',
        'top',
        'top-end',
        'top-start',
      ],
      'bottom-start',
    ),
    presentation: oneOf(['auto', 'popover', 'sheet'], 'popover'),
    resultsLabel: web('{count, plural, one {# result} other {# results}}'),
    submenus: oneOf(['drill', 'flyout'], 'drill'),
    targets: web(''),
  },
  events: {
    beforeClose: cancelable(['open']),
    beforeFilter: web(cancelable(['value'])),
    beforeOpen: cancelable(['open']),
    beforeSelect: cancelable(['value']),
    change: bare(),
    filter: web(['value']),
    select: ['value'],
    toggle: bare(['newState', 'oldState']),
  },
  states: [
    'alignedEnd',
    'alignedStart',
    'dragging',
    'drilled',
    'entering',
    'exiting',
    'gliding',
    'mark',
    'open',
    'placedBottom',
    'placedLeft',
    'placedRight',
    'placedTop',
    'settled',
    'sheet',
    'start',
  ],
  derived: {
    arrows: derive('menu-arrows'),
    backName: derive('menu-back-name'),
    emptyWords: derive('menu-empty'),
    holdHint: derive('menu-hold-hint'),
    holds: derive('menu-holds'),
    loadingWords: derive('menu-loading'),
    marked: derive('menu-mark'),
    name: derive('menu-name'),
    rows: bind('default'),
    started: derive('menu-start'),
    status: derive('menu-status'),
  },
  collection: {
    closeOn: 'beforeSelect',
    closeWhen: 'closeOnSelect',
    keys: { itemKeys: ['ArrowLeft', 'ArrowRight'], loop: true, selectionFollowsFocus: false },
    mixes: true,
    onChange: 'change',
  },
  stack: { back: 'back', drilled: 'drilled', title: 'pageLabel', topTitle: 'name' },
  toggle: {
    defaultProp: 'defaultOpen',
    onBeforeClose: 'beforeClose',
    onBeforeOpen: 'beforeOpen',
    onToggle: 'toggle',
    prop: 'open',
  },
  render: ({ derived, props, stack, state }) => (
    <>
      {/* The trigger's own box on a phone, which the panel is placed against.
          The web places it against the trigger passed in. */}
      <Wrap
        part="trigger"
        platform="native"
      >
        <Slot name="trigger" />
      </Wrap>
      {/* The web sheet's backdrop and grip, which the `sheet` entry draws. A
          phone's sheet is the layer's. */}
      <View
        part="backdrop"
        platform="web"
      />
      <View
        part="grip"
        platform="web"
      />
      <Layer
        anchor="trigger"
        anchorPress={derived.holds ? 'none' : 'toggle'}
        arrows={derived.arrows}
        closedby="any"
        hint={derived.holdHint}
        initialFocus="press"
        label={stack.title}
        longPress={derived.holds}
        offset={props.offset}
        open={props.open}
        part="surface"
        placement={props.placement}
        presentation={props.presentation}
        restoreFocus="held"
        role="menu"
      >
        {/* The web's wash on the row with focus, which glides from row to row.
            Hidden until a stylesheet shows it. */}
        <View
          ariaHidden
          hidden
          part="highlight"
          platform="web"
        />
        {state.drilled && (
          <View part="header">
            <Pressable
              label={derived.backName}
              part="back"
              role="menuitem"
            >
              <View
                ariaHidden
                icon="caret-left"
                part="back-mark"
              />
            </Pressable>
            <View part="title">
              <Text part="title-words">{stack.title}</Text>
            </View>
          </View>
        )}
        <View
          part="search-field"
          platform="web"
        />
        <Slot />
        {/* What the filter says where it keeps no rows. */}
        <Slot
          name="no-results"
          platform="web"
        />
        {props.loading && (
          <View part="loading">
            <Slot name="loading">
              <Text part="loading-words">{derived.loadingWords}</Text>
            </Slot>
          </View>
        )}
        {!props.loading && !derived.rows && (
          <View part="empty">
            <Slot name="empty">
              <Text part="empty-words">{derived.emptyWords}</Text>
            </Slot>
          </View>
        )}
      </Layer>
      <Announce
        follows="status"
        part="live"
      >
        {derived.status}
      </Announce>
    </>
  ),
})
