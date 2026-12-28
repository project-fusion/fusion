/**
 * Where the library says, as it runs, that it was used wrong or could not do
 * what it was asked: one channel for every such warning, in every package.
 *
 * **Each warning is an event with a kind**, stable across versions, so
 * `@fusion.dev/helix-diagnostics` counts it by kind and tag, lists it beside
 * the findings, and sends it where a project's settings say. The sentence
 * prints in the console as it always did, unless the listener prints it in its
 * own place, which a project asks for with `core.warnings: false`.
 *
 * **The same kind of slot on `globalThis` as usage**, under a registered
 * symbol, so every copy of Helix on a page reports to one listener, and
 * diagnostics needs nothing imported from here.
 *
 * **Kept from the start of the page, a few hundred at most**, since the first
 * events happen as the modules load: a tag registered twice is reported before
 * any diagnostics can have started.
 */

import { callListener } from '../call-listener/call-listener.js'

/** What went wrong, stable across versions, so it can be counted. */
export type RuntimeKind =
  /** The page's body does not follow its color mode, so text on it cannot be read. Development builds only. */
  | 'body-color-mode'
  /** A Blockquote's `cite` holds words, where it takes the source's URL. */
  | 'cite-not-url'
  /** A surface that holds text was given `material="clear"`, which is for controls, and draws glass. Development builds only. */
  | 'clear-on-text'
  /** A deprecated property, attribute or slot was used; the message names what replaces it. */
  | 'deprecated'
  /** Two landmarks of one kind share a name, so a screen reader lists them alike. */
  | 'duplicate-name'
  /** Another class asked for a tag that is already registered: two copies of Helix. */
  | 'duplicate-registration'
  /** The browser refused fullscreen, usually for a frame without the permission. */
  | 'fullscreen-refused'
  /** A rating's `min` is no score between 0 and its `max`. */
  | 'min-out-of-range'
  /** Primary text under 4.5:1 or a filled control under 3:1 against the page, in light or dark. Development builds only. */
  | 'primary-contrast'
  /** The primary color sits so close to a status color that the two read as one, in light or dark. Development builds only. */
  | 'primary-status'
  /** A chart's `data` is not `{ columns, rows }`, so it draws its empty state. Development builds only. */
  | 'malformed-data'
  /** A Stat was given one of Trend's directions, `up`, `down` or `neutral`, which lay nothing out. */
  | 'misread-direction'
  /** A React handler prop names an event the element never dispatches itself. Development builds only. */
  | 'misplaced-handler'
  /** A Chat was given turns both as children and as `turns`, which it draws as two runs. */
  | 'mixed-turns'
  /** An Image has no `alt`, so a screen reader announces its file name. */
  | 'missing-alt'
  /** A Data Table holds no columns, so it draws nothing. Development builds only. */
  | 'missing-columns'
  /** The three.js driver could not load its layout, so the notes stay where they started. */
  | 'missing-layout'
  /**
   * A control has no accessible name, so a screen reader announces it by its role alone.
   * Reported in development builds only (the `development` export condition).
   */
  | 'missing-name'
  /** A selectable Data Table has no `row-key`, so it knows each row by its place. */
  | 'missing-row-key'
  /** A stencil names parts the shape does not have. */
  | 'missing-stencil-parts'
  /** A chart, a legend or a sparkline names no table with `for`. Development builds only. */
  | 'missing-table'
  /** A Skip Link's `href` names no element in its tree, so a press moves focus nowhere. */
  | 'missing-target'
  /** A tooltip's `for` names no element in its own tree. */
  | 'missing-trigger'
  /** An area chart was handed a negative number, which it draws as none. */
  | 'negative-value'
  /** A Graph connector was handed an element that is no Graph frame. */
  | 'not-a-graph'
  /**
   * A numeric attribute holds something that is not a number, such as `1O`, or an attribute in
   * milliseconds something that is not a time, such as `soon`, so the property keeps its
   * default. Development builds only.
   */
  | 'not-a-number'
  /** A plot connector was handed an element that is not the spatial chart it connects. */
  | 'not-a-plot'
  /**
   * A page set a map's camera padding itself, so the map connector stopped padding it by its
   * stage's safe area.
   */
  | 'padding-taken'
  /** The browser refused picture in picture. */
  | 'picture-in-picture-refused'
  /**
   * React has a root on the page and no element found the props it holds, so React's handlers
   * and object properties never arrive. Development builds only.
   */
  | 'react-props-missing'
  /** A Grid's `min` is no length it can write, so the grid lays out by its column count. */
  | 'refused-length'
  /** A React handler prop is a removed callback, which never ran from JSX. Development builds only. */
  | 'removed-callback'
  /**
   * A chart read two series whose names match in a list of series, such as two headings that
   * differ only in case, so `lines` or `hidden-series` sets both.
   */
  | 'same-series-name'
  /**
   * A Data Table's first drawn page differs from the rows the page served, so the rows change
   * once it draws. Development builds only.
   */
  | 'served-rows-differ'
  /**
   * A React handler prop uses Solid's `on:`, which React reads as another event's name.
   * Development builds only.
   */
  | 'solid-handler-syntax'
  /** A page's copy of the sandbox's compiler worker file is from another release. */
  | 'stale-worker'
  /** A stencil's regions went unused: no named parts, or parts too small. */
  | 'stencil-regions-unused'
  /** A stencil has no inside to place the notes in. */
  | 'stencil-without-inside'
  /** A Data Table is drawing more rows at once than it stays responsive to. */
  | 'too-many-rows'
  /** A Rotating Text holds more than six words, and only the first six turn. */
  | 'too-many-words'
  /** A chart was asked to space its readings by time, and one has no time or is out of order. Development builds only. */
  | 'unplaced-times'
  /** A chart's `reference-lines` has an entry that does not start with a number. Development builds only. */
  | 'unread-reference-line'
  /** A filter field marks more than one operator as its default. */
  | 'two-default-operators'
  /** A Quote's text starts or ends with a quotation mark, so the browser's marks double it. */
  | 'typed-marks'
  /** A React handler prop names an event nothing dispatches. Development builds only. */
  | 'unknown-event'
  /** An Icon's `name` is in no icon set it can read, so it draws nothing. */
  | 'unknown-icon'
  /** A sandbox editor's `language` is no language it reads, so its source is drawn plain. */
  | 'unknown-language'
  /** A tooltip's trigger does not name it in `aria-describedby`, so it is not read out. */
  | 'unlinked-trigger'
  /** A Text is rendered as a label, a deprecated value whose shadow root reaches no control. */
  | 'unreachable-label'
  /**
   * A chart read a cell of words in a column of numbers, such as `1,240` or `$1.2k` with no
   * `data-value`, and drew nothing there.
   */
  | 'unread-number'
  /** A part with an entry of its own is in the page and its entry was never imported, so it does nothing. */
  | 'unregistered-part'
  /** A QR code holds a logo at a correction level below `H`, so it may not scan. */
  | 'unscannable-logo'
  /** A virtualized list's box has no height of its own, so its window never settles. */
  | 'unsettled-window'
  /**
   * An item is nested in another of its tag without the slot that nests it, so it is read as
   * the label. Development builds only.
   */
  | 'unslotted-item'
  /** A native button in a Button Group with `selection-mode`, which cannot be told it is pressed. */
  | 'untold-toggle'
  /** A slotted trigger is a plain element, which cannot be told it opens something. */
  | 'untold-trigger'
  /**
   * A row sits inside an element between it and the container that reads it, such as a menu
   * item in a `<div>`, so the keys skip it and its submenu opens empty. Development builds only.
   */
  | 'wrapped-row'
  /** A tooltip wraps a trigger that does not name it, and opened before a reader reached the trigger. */
  | 'wrapped-trigger'

/** One event: what went wrong, where, and the sentence that says what to do. */
export interface RuntimeEvent {
  /** What went wrong. */
  readonly kind: RuntimeKind
  /** Printed with `console.error` where `error`, and with `console.warn` otherwise. */
  readonly level?: 'error' | 'warn'
  /** The sentence the console prints, which says what to do. */
  readonly message: string
  /** The tag of the element it happened on, where there is one. */
  readonly tag?: string | undefined
  /** What else the console line carries, such as the error a platform call threw. */
  readonly detail?: unknown
}

/**
 * The key the listener is kept under. `@fusion.dev/helix-diagnostics` names
 * the same string.
 *
 * The listener returns `true` when it prints the event in its own place, and
 * then the console line here is not printed.
 */
export const RUNTIME_SLOT = Symbol.for('fusion.dev/helix/runtime')

/** The key the events reported so far are kept under, for a listener that starts late. */
export const RUNTIME_LOG = Symbol.for('fusion.dev/helix/runtime-log')

/** How many events the log keeps: the first ones, which happened before anyone listened. */
const KEPT = 200

/**
 * Reports one event: to the log, to the listener where there is one, and to
 * the console unless the listener prints it itself.
 *
 * **A listener that throws never stops the report.** The error is printed
 * once, and the event is printed as if nothing listened.
 */
export const reportRuntime = (event: RuntimeEvent): void => {
  const store = globalThis as Record<symbol, unknown>
  const log = Array.isArray(store[RUNTIME_LOG]) ? (store[RUNTIME_LOG] as RuntimeEvent[]) : []
  if (log.length < KEPT) {
    log.push(event)
  }
  store[RUNTIME_LOG] = log
  const quiet = callListener(RUNTIME_SLOT, 'runtime', 'the warning is printed here', event) === true
  if (quiet) {
    return
  }
  const print = event.level === 'error' ? console.error : console.warn
  if (event.detail === undefined) {
    print(event.message)
  } else {
    print(event.message, event.detail)
  }
}
