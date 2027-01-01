import {
  auditEntry,
  auditName,
  composing,
  customElement,
  formatWords,
  HelixElement,
  isRtl,
  MixinControllerActive,
  MixinViewport,
  numberConverter,
  PopoverController,
  SCROLLER_RULE,
  type SheetController,
  scrollRoom,
  scrollWithin,
  stopPress,
  ToolbarController,
  Typeahead,
  VIRTUAL_RULE,
  type ViewportPanDetail,
  type ViewportZoomDetail,
  VirtualizeController,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { list } from '@fusion.dev/helix-icons'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { type StaticValue, html as staticHtml } from 'lit/static-html.js'
import {
  type GraphSignalDetail,
  HelixBeforeGraphFilterEvent,
  HelixGraphFilterEvent,
  HelixGraphLayoutEvent,
  HelixGraphPanEvent,
  HelixGraphPartChangeEvent,
  HelixGraphReadyEvent,
  HelixGraphSignalEvent,
  HelixGraphZoomEvent,
} from '../events/index.js'
import '../../button/index.js'
import '../../checkbox/index.js'
import '../../icon-button/index.js'
import '../../tooltip/index.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { drawMoreList, fitEntries } from '../../legend/overflow.js'
import { drawGraphNotes, filterMark, type GraphNotesView } from '../notes/draw-notes.js'
import {
  type Adjacency,
  adjacencyOf,
  cursorAfter,
  type Entry,
  entriesOf,
  type GraphGroupEntry,
  type GraphLink,
  type GraphNode,
  groupsOf,
  nameOf,
  sortedOf,
  within,
  withoutGroups,
} from './graph-model.js'

/** How long a layout runs before the frame offers to stop it, in milliseconds: WCAG 2.2.2's five seconds. */
const LONG_LAYOUT = 5000

/**
 * @internal A place outside the frame that the search and the list are drawn
 * in: `GraphNotes`, which a page puts in a Stage's panel.
 */
export interface GraphNotesPlace extends HTMLElement {
  /** Draws the search and the list now, in the frame's own update. */
  draw(): void
  requestUpdate(): void
  readonly renderRoot: HTMLElement | DocumentFragment
}

/**
 * @summary A frame around a graph of notes drawn by another library, and the list that makes it readable.
 *
 * @description
 * The frame draws no graph itself. A force layout of thousands of notes is
 * physics and WebGL, which a renderer such as Sigma.js does, and an
 * architecture diagram is drawn by `isometricDriver` from
 * `@fusion.dev/helix-graph/isometric`, and a ring of groups by `radialDriver`
 * from `@fusion.dev/helix-graph/radial`. Put the drawing's box in the frame, and
 * `connectGraph` from `@fusion.dev/helix-graph` draws `nodes` and `links` in
 * it and keeps it in step with the frame.
 *
 * What the frame adds is what a drawing of a graph cannot do: a list of every
 * note beside it, which is the graph for a screen reader and a quick way to
 * find a note for anyone. The selected note comes first, then the notes it
 * links to and from, then every other note, and the search field narrows it.
 * Selecting a note in the list or in the drawing is the same selection.
 *
 * Set `depth` to show the local graph: only the notes within that many links
 * of the selected one.
 *
 * The search field is a combobox over the list. Down and Up move through the
 * notes while the focus stays in the field, and Enter selects one.
 *
 * **Walk the links with Alt and the arrow keys**, in the list or in the
 * search field once its keys are on a note. The note the keys are on is
 * marked in the drawing.
 *
 * | Key | What it does |
 * |---|---|
 * | Alt+Right | Follows a link, to the first note the one the keys are on links to or from. |
 * | Alt+Down, Alt+Up | Moves to the next or the previous note linked to the one the step came from, wrapping. |
 * | Alt+Left | Goes back along the links walked. |
 *
 * Right and Left swap on a right-to-left page. Each step says the note, how it
 * stands to the note it came from, and its place among that note's links,
 * such as "Hiring plan. Linked from Roadmap. 2 of 3". Enter selects the note.
 *
 * Set `legend` to name the groups over the drawing, each a button that shows
 * or hides its notes. `hiddenGroups` holds the groups turned off, and the
 * list holds only what the drawing shows. `focusedGroup` names a group a
 * renderer has moved in on, which the legend marks and the list narrows to.
 * With `legend-overflow="more"` the legend keeps to `legend-lines` lines,
 * one by default, and a "+N more" button after the groups that fit opens
 * every group in a panel: a field that finds a group by name, a checkbox and
 * a count of notes for each, and Show All and Hide All. With
 * `@fusion.dev/helix/graph/legend-sheet` imported, `legend-presentation`
 * opens that panel as a sheet from the bottom of the window on a phone, as
 * Menu's sheet does. The legend is a toolbar and one tab
 * stop: the arrow keys, Home, End and a group's first letters move between
 * its buttons, and Space or Enter presses one. The pan and zoom buttons are
 * a toolbar and one tab stop too, the arrow keys moving between them by where
 * they sit on screen.
 *
 * The list draws only the rows in view.
 *
 * The list scrolls on this tier. It carries `data-scroller`, and `core` ships
 * `[data-scroller] { overflow: auto }` into every shadow root.
 *
 * @since 0.116.0
 * @status stable
 * @category media
 * @aliases Knowledge graph, Network, Note graph, Second brain
 * @use Notes and the links between them, such as a knowledge base, with a list of every note.
 * @instead canvas - Cards and arrows that you place by hand.
 * @instead tree - Items in a hierarchy, each inside one parent.
 * @anatomy viewport
 * @anatomy controls
 * @anatomy search
 * @anatomy list
 * @practice Set `nodes` and `links` as properties, from a script. - A graph of ten thousand notes as ten thousand elements would cost what the renderer exists to save.
 * @practice On the headless tier, give the `list` part a block size. - Without one, the list grows to hold every row.
 * @documentation https://fusion.dev/design/components/graph
 *
 * @slot - The renderer's box, which the drawing is made in.
 * @slot empty - What the panel shows when the list holds no notes. Defaults to `empty-text`.
 * @slot filter-icon - The icon in the search field. Defaults to a magnifying glass.
 * @slot footer - Content below the graph.
 * @slot fullscreen-icon - Replaces the glyph inside the fullscreen button.
 * @slot header - Content above the graph.
 * @slot loading - What the panel shows while `loading` is set and the list holds no notes. Defaults to `loading-text`.
 * @slot pan-down-icon - Replaces the glyph inside the pan down button.
 * @slot pan-end-icon - Replaces the glyph inside the button that pans toward the end of a line of text.
 * @slot pan-start-icon - Replaces the glyph inside the button that pans toward the start of a line of text.
 * @slot pan-up-icon - Replaces the glyph inside the pan up button.
 * @slot zoom-in-icon - Replaces the glyph inside the zoom-in button.
 * @slot zoom-out-icon - Replaces the glyph inside the zoom-out button.
 *
 * @event {HelixActivateEvent} helix-activate - A note was selected, in the list or in the drawing. The detail's `value` is its `id`.
 * @event {HelixBeforeActivateEvent} helix-before-activate - A note is about to be selected. Cancelable: cancel it to keep the selection in your own state.
 * @event {HelixBeforeGraphFilterEvent} helix-before-graph-filter - A group in the legend was pressed, to show or hide its notes. The detail's `hidden` is every group that would be hidden. Cancelable: cancel it to keep the groups as they were, or to set `hiddenGroups` yourself.
 * @event {HelixGraphFilterEvent} helix-graph-filter - A legend press showed or hid a group's notes. The detail's `hidden` is every group now hidden, which `hiddenGroups` also holds.
 * @event {HelixGraphLayoutEvent} helix-graph-layout - A layout settled, with where it put each note, sent by `laidOut()`. Keep the positions and pass them back as each note's `x` and `y`, and `z` where a renderer draws in three dimensions.
 * @event {HelixGraphPanEvent} helix-graph-pan - A pan button or arrow key was pressed. `connectGraph` moves the drawing, then calls `moved()`.
 * @event {HelixGraphPartChangeEvent} helix-graph-part-change - The notes, the links, the selection, the depth, the note the keys are on, or the gestures changed. Used by `connectGraph`; pages do not need to listen for it.
 * @event {HelixGraphReadyEvent} helix-graph-ready - The graph has been drawn whole, laid out and settled. Sent each time `drawn()` says it is drawn after it was not.
 * @event {HelixGraphSignalEvent} helix-graph-signal - Something passed between two notes, sent by `signal()`. Used by `connectGraph`; pages do not need to listen for it.
 * @event {HelixGraphZoomEvent} helix-graph-zoom - A zoom button or key was pressed. `connectGraph` zooms the drawing, then calls `moved()`.
 *
 * @csspart after - The room the notes after those drawn would take, so the list scrolls its whole length.
 * @csspart backdrop - With the legend's sheet imported and `legend-presentation` set to `sheet` or `auto`, the box that covers the page behind the legend's open sheet. A press on it closes the panel.
 * @csspart before - The room the notes before those drawn would take.
 * @csspart body - The drawing beside the list, or above it where the frame is narrow.
 * @csspart controls - The toolbar the pan and zoom buttons sit in, one tab stop.
 * @csspart count - How many notes the list holds, which a search narrows, at the end of the search bar.
 * @csspart empty - The box in place of the list when it holds no notes, holding the `empty` slot.
 * @csspart filter-icon - The icon beside the search field.
 * @csspart filter-mark - The default icon beside the search field, shown when none is slotted.
 * @csspart footer - The strip below the graph.
 * @csspart fullscreen - The button that makes the graph fill the screen.
 * @csspart fullscreen-button - `fullscreen`'s inner button.
 * @csspart fullscreen-live - `fullscreen`'s live region, which speaks while it is pending.
 * @csspart fullscreen-spinner - The ring `fullscreen` turns while it is pending.
 * @csspart fullscreen-text - The box `fullscreen`'s glyph sits in.
 * @csspart gesture-hint - Words over the graph for a moment when it lets a gesture pass to the page, such as how to zoom it.
 * @csspart gesture-status - The line shown while a graph with `gestures="activate"` has the gestures.
 * @csspart grip - With the legend's sheet imported, the bar at the top of its open sheet that a finger drags down. Hidden from screen readers, and hidden while the panel opens as a popover.
 * @csspart header - The strip above the graph.
 * @csspart legend - The groups over the drawing, with `legend`: a toolbar of buttons, each showing or hiding its notes, which is one tab stop.
 * @csspart legend-item - One group in the legend, pressed while its notes are shown. Carries `data-series`, its palette slot, and `data-tone` where every note in the group has the same tone, which colors the notes over the group's own color.
 * @csspart legend-item-focused - The group in the legend that `focusedGroup` names, the one a renderer has moved in on.
 * @csspart legend-item-hidden - A group in the legend whose notes are hidden.
 * @csspart legend-more - With `legend-overflow="more"`, the "+N more" button after the groups that fit, last in `legend`, which opens `more-panel`. Hidden while every group fits.
 * @csspart legend-swatch - The mark in a group's color, before its name.
 * @csspart list - The list of notes, which draws only the rows in view.
 * @csspart live - What screen readers hear: how many notes there are when a search or the legend changes it, and which way the drawing went after a key or a control moved it. Visually hidden in the styled tier.
 * @csspart loading - The box in place of the list while `loading` is set and it holds no notes, holding the `loading` slot.
 * @csspart more-checkbox - The `Checkbox` that shows or hides a group's notes. Its box, control, field, label, mark and mark-checked parts are forwarded with the same prefix.
 * @csspart more-checkbox-box - The box drawn for a group's checkbox.
 * @csspart more-checkbox-control - The native input inside a group's checkbox.
 * @csspart more-checkbox-field - The row inside a group's checkbox.
 * @csspart more-checkbox-label - The label beside a group's box.
 * @csspart more-checkbox-mark - The check mark on a group's box.
 * @csspart more-checkbox-mark-checked - Added to `more-checkbox-mark` while the group's notes show.
 * @csspart more-count - How many groups are shown of how many there are.
 * @csspart more-entries - The list of groups in the panel.
 * @csspart more-entry - One group in the panel. Carries `data-series`, its palette slot, and `data-tone` as `legend-item` does.
 * @csspart more-entry-count - How many notes a group holds.
 * @csspart more-entry-hidden - Added to `more-entry` while its group's notes are hidden.
 * @csspart more-find - The field that narrows the panel's groups by name.
 * @csspart more-footer - The row holding Show All and Hide All.
 * @csspart more-header - The panel's top line, holding `more-title` and `more-count`.
 * @csspart more-hide-all - The `Button` that hides every group.
 * @csspart more-hide-all-button - The native button inside `more-hide-all`.
 * @csspart more-name - A group's name in the panel.
 * @csspart more-none - What the panel says where no group matches the field.
 * @csspart more-panel - The panel `legend-more` opens, a dialog in the top layer holding every group.
 * @csspart more-show-all - The `Button` that shows every group.
 * @csspart more-show-all-button - The native button inside `more-show-all`.
 * @csspart more-swatch - The mark in a group's color, before its name in the panel.
 * @csspart more-title - The panel's heading, `legend-label`.
 * @csspart note - One note in the list.
 * @csspart note-cursor - The note the keyboard is on in the list.
 * @csspart note-linked - A note linked to or from the selected one.
 * @csspart note-name - A note's name in the list.
 * @csspart note-relation - How a note stands to the selected one, such as "Linked from Alpha".
 * @csspart note-selected - The selected note, first in the list.
 * @csspart notes-toggle - The button among the controls that opens the search and the list over the drawing, with `no-panel`.
 * @csspart notes-toggle-button - `notes-toggle`'s inner button.
 * @csspart notes-toggle-live - `notes-toggle`'s live region, which speaks while it is pending.
 * @csspart notes-toggle-spinner - The ring `notes-toggle` turns while it is pending.
 * @csspart notes-toggle-text - The box `notes-toggle`'s glyph sits in.
 * @csspart pan-down - The button that moves the graph down.
 * @csspart pan-down-button - `pan-down`'s inner button.
 * @csspart pan-down-live - `pan-down`'s live region, which speaks while it is pending.
 * @csspart pan-down-spinner - The ring `pan-down` turns while it is pending.
 * @csspart pan-down-text - The box `pan-down`'s glyph sits in.
 * @csspart pan-end - The button that moves the graph toward the end of a line of text: right in English.
 * @csspart pan-end-button - `pan-end`'s inner button.
 * @csspart pan-end-live - `pan-end`'s live region, which speaks while it is pending.
 * @csspart pan-end-spinner - The ring `pan-end` turns while it is pending.
 * @csspart pan-end-text - The box `pan-end`'s glyph sits in.
 * @csspart pan-start - The button that moves the graph toward the start of a line of text: left in English.
 * @csspart pan-start-button - `pan-start`'s inner button.
 * @csspart pan-start-live - `pan-start`'s live region, which speaks while it is pending.
 * @csspart pan-start-spinner - The ring `pan-start` turns while it is pending.
 * @csspart pan-start-text - The box `pan-start`'s glyph sits in.
 * @csspart pan-up - The button that moves the graph up.
 * @csspart pan-up-button - `pan-up`'s inner button.
 * @csspart pan-up-live - `pan-up`'s live region, which speaks while it is pending.
 * @csspart pan-up-spinner - The ring `pan-up` turns while it is pending.
 * @csspart pan-up-text - The box `pan-up`'s glyph sits in.
 * @csspart panel - The search field and the list, beside the drawing or below it, or over the drawing when opened with `no-panel`.
 * @csspart region - The frame: the drawing, its controls and the list.
 * @csspart search - The bar holding the icon, the search field and the count.
 * @csspart search-field - The field that finds a note by its name.
 * @csspart settling - What is said while a layout runs unseen, where the reader asked for less motion or the page paused its motion, over the hidden drawing.
 * @csspart stage - The drawing and its controls.
 * @csspart stop-layout - The button that stops a layout that has run past five seconds, where the notes stand.
 * @csspart tooltip-arrow - The arrow of the tooltip that names each button, forwarded from `Tooltip`.
 * @csspart tooltip-arrow-bottom - The arrow while the bubble is below its button, on the bubble's top edge. Set together with `tooltip-arrow`.
 * @csspart tooltip-arrow-left - The arrow while the bubble is left of its button, on the bubble's right edge. Set together with `tooltip-arrow`.
 * @csspart tooltip-arrow-right - The arrow while the bubble is right of its button, on the bubble's left edge. Set together with `tooltip-arrow`.
 * @csspart tooltip-arrow-top - The arrow while the bubble is above its button, on the bubble's bottom edge. Set together with `tooltip-arrow`.
 * @csspart tooltip-surface - The bubble of the tooltip that names each button, forwarded from `Tooltip`.
 * @csspart tooltip-surface-bottom - The bubble while it is below its button. Set together with `tooltip-surface`.
 * @csspart tooltip-surface-left - The bubble while it is left of its button. Set together with `tooltip-surface`.
 * @csspart tooltip-surface-right - The bubble while it is right of its button. Set together with `tooltip-surface`.
 * @csspart tooltip-surface-top - The bubble while it is above its button. Set together with `tooltip-surface`.
 * @csspart viewport - The box the renderer draws in.
 * @csspart zoom-in - The zoom in button.
 * @csspart zoom-in-button - `zoom-in`'s inner button.
 * @csspart zoom-in-live - `zoom-in`'s live region, which speaks while it is pending.
 * @csspart zoom-in-spinner - The ring `zoom-in` turns while it is pending.
 * @csspart zoom-in-text - The box `zoom-in`'s glyph sits in.
 * @csspart zoom-out - The zoom out button.
 * @csspart zoom-out-button - `zoom-out`'s inner button.
 * @csspart zoom-out-live - `zoom-out`'s live region, which speaks while it is pending.
 * @csspart zoom-out-spinner - The ring `zoom-out` turns while it is pending.
 * @csspart zoom-out-text - The box `zoom-out`'s glyph sits in.
 *
 * @cssproperty --graph-legend-drag-progress - How far a drag, and the glide after it, has taken the legend's sheet toward the bottom edge, from `0` to `1` at its own height. Written on the backdrop only while the host has `:state(dragging)`.
 * @cssproperty --graph-legend-release-duration - The longest the legend's released sheet takes to go, or to go back to rest. Unset, it lands at once.
 * @cssproperty --graph-legend-release-easing - The curve the legend's released sheet goes back to rest along, with the speed it was let go carried in.
 *
 * @cssstate dragging - From the moment a finger starts dragging the legend's sheet until its release has come to rest.
 * @cssstate empty - The list holds no notes: the graph has none, or a search or the groups hid them all.
 * @cssstate fullscreen - The graph fills the screen.
 * @cssstate idle - The user has been still long enough for the header and footer to fade.
 * @cssstate loading - While `loading` is set.
 * @cssstate local - The drawing shows the selected note's local graph, with `depth`.
 * @cssstate notes-placed - A `GraphNotes` elsewhere on the page holds the search and the list, and the drawing takes the whole frame.
 * @cssstate panel-open - A graph with `no-panel` has the search and the list open over the drawing.
 * @cssstate ready - The graph has been drawn whole, after `helix-graph-ready`.
 * @cssstate searching - The search field holds words, and the list holds only the notes they find.
 * @cssstate selected - A note is selected, in the list or in the drawing.
 * @cssstate settling - A layout is running.
 * @cssstate settling-unseen - A layout is running with the drawing hidden, where the reader asked for less motion or the page paused its motion.
 * @cssstate sharing - The page keeps the plain wheel and one finger, with `gestures="cooperative"` or while a graph with `gestures="activate"` waits to be pressed.
 * @cssstate sheet - The legend's panel opened as a sheet, from the moment it opens until it next opens, so a closing sheet leaves as one.
 * @cssstate using - A graph with `gestures="activate"` has been pressed and has the gestures.
 */
@customElement('helix-headless-graph')
export class HelixHeadlessGraph extends MixinViewport(MixinControllerActive(HelixElement)) {
  protected static override markRules = [SCROLLER_RULE, VIRTUAL_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-graph': { searchLabel: 'Notiz suchen' } })`.
   */
  static words = 'helix-graph'

  /**
   * The hint shown when the graph, waiting to be pressed with
   * `gestures="activate"`, is scrolled or swiped over.
   */
  @words
  @property({ attribute: 'activate-hint-label' })
  override activateHintLabel = 'Press the graph to use it'

  /**
   * The name of the group of controls, read by screen readers, which names
   * what the controls drive rather than the mechanism.
   */
  @words
  @property({ attribute: 'controls-label' })
  override controlsLabel = 'Graph controls'

  /**
   * What the list says of how many notes it holds. `{count}` is the count,
   * written in the locale, and each language writes the forms it has.
   */
  @words
  @property({ attribute: 'count-label' })
  countLabel = '{count, plural, one {# note} other {# notes}}'

  /**
   * How many links from the selected note to show, for its local graph. Unset
   * shows every note. The list holds what the drawing shows.
   */
  @property({ converter: numberConverter('depth', undefined) })
  depth?: number

  /**
   * The old name of `empty-text`, read only where a page sets it.
   *
   * @deprecated Use `empty-text`. Removed in the next release.
   */
  @property({ attribute: 'empty-label' })
  emptyLabel?: string

  /**
   * What the panel shows when the list holds no notes: the graph has none, or
   * a search or the legend hid them all. A slotted `empty` replaces it.
   */
  @words
  @property({ attribute: 'empty-text' })
  emptyText = 'No notes'

  /**
   * The graph's name where `label` is empty and the host has no
   * `aria-label`.
   */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Graph'

  /** The group a renderer has moved in on, by name, which the legend marks as current and the list narrows to. A renderer that focuses one group, as the radial driver does, sets it; unset, no group is marked. */
  @property({ attribute: 'focused-group' })
  focusedGroup?: string | undefined

  /**
   * The groups the legend lists first, by name, in this order, such as the
   * group a radial drawing puts in the middle; the rest follow in the order
   * of their names. Colors are not moved: each group keeps the color its
   * name gives it. A property, never an attribute.
   */
  @property({ attribute: false })
  groupOrder: readonly string[] = []

  /** The groups turned off in the legend, by name, whose notes neither the drawing nor the list shows. A property, never an attribute. */
  @property({ attribute: false })
  hiddenGroups: readonly string[] = []

  /**
   * The graph's name, read by screen readers, such as "Research notes".
   * Required.
   */
  @property()
  label = ''

  /**
   * Names the groups over the drawing, each a button in its color that shows
   * or hides its notes. Drawn where the notes have two groups or more.
   */
  @property({ type: Boolean })
  legend = false

  /** The field that finds a group in the panel "+N more" opens, and its placeholder. */
  @words
  @property({ attribute: 'legend-find-label' })
  legendFindLabel = 'Find a group'

  /** The Hide All button's words in the legend's panel. */
  @words
  @property({ attribute: 'legend-hide-all-label' })
  legendHideAllLabel = 'Hide All'

  /** The legend's name, read by screen readers. */
  @words
  @property({ attribute: 'legend-label' })
  legendLabel = 'Groups'

  /** How many lines a legend with `legend-overflow="more"` keeps to. */
  @property({ attribute: 'legend-lines', type: Number })
  legendLines = 1

  /** The "+N more" button's words, where `{count}` is how many groups it holds. */
  @words
  @property({ attribute: 'more-label' })
  legendMoreLabel = '+{count} more'

  /** What the legend's panel says where no group matches its field. */
  @words
  @property({ attribute: 'legend-none-label' })
  legendNoneLabel = 'No group matches'

  /**
   * What the legend does with more groups than fit: `wrap` them, upward on a
   * wide frame and in one scrolling row on a narrow one, or keep to
   * `legend-lines` lines with the rest behind "+N more" with `more`. Absent
   * is `wrap`.
   */
  @property({ attribute: 'legend-overflow', reflect: true })
  legendOverflow?: 'more' | 'wrap'

  /**
   * How the legend's panel opens: `popover`, against "+N more", or `sheet`,
   * from the bottom of the window over a scrim. `auto` opens a sheet where
   * the window is narrower than 640 pixels with a coarse pointer.
   *
   * `sheet` and `auto` need `@fusion.dev/helix/graph/legend-sheet` (or
   * `@fusion.dev/helix-headless/graph/legend-sheet`) imported. Without that
   * import the panel opens as a popover, and a development build says so once.
   */
  @property({ attribute: 'legend-presentation' })
  legendPresentation: 'auto' | 'popover' | 'sheet' = 'popover'

  /** The Show All button's words in the legend's panel. */
  @words
  @property({ attribute: 'legend-show-all-label' })
  legendShowAllLabel = 'Show All'

  /** How many groups are shown, in the legend's panel: `{shown}` of `{total}`. */
  @words
  @property({ attribute: 'legend-shown-label' })
  legendShownLabel = '{shown} of {total} shown'

  /**
   * What screen readers hear when a walk along the links reaches a note that
   * has no link to follow, or goes back to a note: `{note}` for its name and
   * `{count}` for how many notes the list holds that it links to or from.
   */
  @words
  @property({ attribute: 'link-count-label' })
  linkCountLabel = '{note}. {count, plural, =0 {No links} one {# link} other {# links}}'

  /** How a note linked both to and from the selected one is described, with `{note}`. */
  @words
  @property({ attribute: 'linked-both-label' })
  linkedBothLabel = 'Linked both ways with {note}'

  /** How a note the selected one links to is described, with `{note}`, the selected note's name. */
  @words
  @property({ attribute: 'linked-from-label' })
  linkedFromLabel = 'Linked from {note}'

  /** The links between notes, each from `source` to `target`. A property, never an attribute. */
  @property({ attribute: false })
  links: readonly GraphLink[] = []

  /** How a note that links to the selected one is described, with `{note}`. */
  @words
  @property({ attribute: 'links-to-label' })
  linksToLabel = 'Links to {note}'

  /**
   * Marks the graph as busy while its notes arrive: the list is `aria-busy`,
   * and the panel says so where it holds no notes yet.
   */
  @property({ reflect: true, type: Boolean })
  loading = false

  /**
   * The old name of `loading-text`, read only where a page sets it.
   *
   * @deprecated Use `loading-text`. Removed in the next release.
   */
  @property({ attribute: 'loading-label' })
  loadingLabel?: string

  /** What the panel says while `loading` is set and the list holds no notes. */
  @words
  @property({ attribute: 'loading-text' })
  loadingText = 'Loading notes'

  /** What screen readers hear once the drawing has moved down, after `moved()`. */
  @words
  @property({ attribute: 'moved-down-label' })
  movedDownLabel = 'Moved down'

  /** What screen readers hear once the drawing has moved left, after `moved()`. */
  @words
  @property({ attribute: 'moved-left-label' })
  movedLeftLabel = 'Moved left'

  /** What screen readers hear once the drawing has moved right, after `moved()`. */
  @words
  @property({ attribute: 'moved-right-label' })
  movedRightLabel = 'Moved right'

  /** What screen readers hear once the drawing has moved up, after `moved()`. */
  @words
  @property({ attribute: 'moved-up-label' })
  movedUpLabel = 'Moved up'

  /** The notes. A property, never an attribute. */
  @property({ attribute: false })
  nodes: readonly GraphNode[] = []

  /**
   * Leaves the search and the list out of the frame, behind a button among
   * its controls that opens them over the drawing. For a graph shown large,
   * such as at the top of a page, where the drawing takes the whole frame.
   */
  @property({ attribute: 'no-panel', reflect: true, type: Boolean })
  noPanel = false

  /**
   * What each note's row in the list shows in place of its name: a function
   * given the note that returns text, an element or a Lit template.
   *
   * For an icon by its kind, or a date under its name, as React Aria's
   * `ListBoxItem` takes children. The row is still named by the note's name,
   * which typeahead and the search find it by, and described by how it stands
   * to the selected note. Return the name with your content where it should
   * still show. A property only, there being no way to write a function in
   * markup.
   */
  @property({ attribute: false })
  noteContent?: ((node: GraphNode) => unknown) | undefined

  /** The list's name, read by screen readers, and the name of the button that opens it with `no-panel`. */
  @words
  @property({ attribute: 'notes-label' })
  notesLabel = 'Notes'

  /**
   * What a screen reader calls the graph in place of its role, after its
   * name: "Research notes, graph". Said only where the graph has a name of its
   * own, since the fallback name is the same word. Empty leaves the role.
   */
  @words
  @property({ attribute: 'role-label' })
  roleLabel = 'graph'

  /** The search field's name. */
  @words
  @property({ attribute: 'search-label' })
  searchLabel = 'Find a note'

  /** How the selected note is described in the list. */
  @words
  @property({ attribute: 'selected-label' })
  selectedLabel = 'Selected'

  /**
   * What screen readers hear after a reader selects a note, in the list or in
   * the drawing, with `{note}` for its name and `{count}` for how many notes
   * the list then holds, written with `count-label`.
   */
  @words
  @property({ attribute: 'selection-label' })
  selectionLabel = '{note}, selected. {count}'

  /**
   * What the `settling` part says while a layout runs unseen, where the reader
   * asked for less motion or the page paused its motion.
   */
  @words
  @property({ attribute: 'settling-label' })
  settlingLabel = 'Placing the notes'

  /** What the button that stops a long layout says. */
  @words
  @property({ attribute: 'stop-layout-label' })
  stopLayoutLabel = 'Stop the layout'

  /** The hint shown when one finger swipes over the graph with `gestures="cooperative"`. */
  @words
  @property({ attribute: 'two-finger-hint-label' })
  override twoFingerHintLabel = 'Use two fingers to move the graph'

  /** The line shown while the graph, with `gestures="activate"`, has the gestures. */
  @words
  @property({ attribute: 'using-label' })
  override usingLabel = 'Using the graph. Press Escape to scroll the page again.'

  /**
   * What screen readers hear when a walk along the links moves to a note:
   * `{note}` for its name, `{relation}` for how it stands to the note the
   * step came from, such as "Linked from Roadmap", and `{index}` and `{count}`
   * for its place among that note's links.
   */
  @words
  @property({ attribute: 'walk-label' })
  walkLabel = '{note}. {relation}. {index} of {count}'

  /**
   * The hint shown when the wheel scrolls past the graph with
   * `gestures="cooperative"`. `{key}` is ⌘ on a Mac and Ctrl elsewhere.
   */
  @words
  @property({ attribute: 'wheel-hint-label' })
  override wheelHintLabel = 'Use {key} and scroll to zoom the graph'

  /** What screen readers hear once the drawing has zoomed in, after `moved()`. */
  @words
  @property({ attribute: 'zoomed-in-label' })
  zoomedInLabel = 'Zoomed in'

  /** What screen readers hear once the drawing has zoomed out, after `moved()`. */
  @words
  @property({ attribute: 'zoomed-out-label' })
  zoomedOutLabel = 'Zoomed out'

  /** What the search field holds. */
  @state()
  private query = ''

  /** The row the keyboard is on, as an index into the list. */
  @state()
  private cursor = 0

  /** Whether the search and the list are open over the drawing, with `no-panel`. */
  @state()
  private panelOpen = false

  /** The place outside the frame that holds the search and the list, or `undefined` while the frame does. */
  @state()
  private notesPlace: GraphNotesPlace | undefined

  /** The place that asked for the list before the frame had hydrated, which has it after. */
  private notesAsked: GraphNotesPlace | undefined

  /**
   * Whether the search field's arrow keys have moved onto a note, which the
   * field then names as its `aria-activedescendant` while the focus stays in
   * it. Typing, Left, Right, Escape, and leaving the field let it go.
   */
  @state()
  private fieldKeys = false

  /** Whether the list has the focus, so the drawing marks the note its keys are on. */
  @state()
  private listKeys = false

  /** The layout running, what stops it, and whether it is shown, while one runs. */
  @state()
  private layout: { stop: () => void; unseen: boolean } | undefined

  /** Whether the layout has run long enough to offer the button that stops it. */
  @state()
  private stoppable = false

  /** What offers the stop once the layout has run five seconds. */
  private stopping: ReturnType<typeof setTimeout> | undefined

  /**
   * The notes a walk along the links stepped from, by `id`, the last the one
   * the note the keys are on was reached from. Empty when the keys moved some
   * other way.
   */
  private trail: string[] = []

  /** The note the drawing last heard the keys are on, so it hears each move once. */
  private keyedSent: string | undefined

  /** Which notes link to and from each, read again when `links` changes. */
  private adjacency: Adjacency = new Map()

  /** The notes in the order of their names, read again when `nodes` changes. */
  private sorted: GraphNode[] = []

  /** The list's rows, read again when anything they come from changes. */
  private entries: Entry[] = []

  /** The notes the local graph and the legend keep, or `undefined` where neither leaves any out. */
  private kept: Set<string> | undefined

  /**
   * The groups the notes are in, each with the tone all its notes share
   * where they share one. **In the order of their names**, which is the
   * order `connectGraph` gives them their colors in.
   */
  private groups: GraphGroupEntry[] = []

  /** Whether the graph has been drawn whole, which `drawn()` says. */
  private whole = false

  /** What the live region says now. */
  @state()
  private said = ''

  /**
   * Which way a reader last asked the drawing to go, by a key or a control,
   * until `moved()` says it went: a side, `in` or `out`.
   */
  private asked: string | undefined

  /** How many groups fit in `legendLines` lines, measured, or `undefined` while they wrap. */
  @state()
  private legendFits: number | undefined

  /** Whether the panel "+N more" opens is open. */
  @state()
  private legendOpen = false

  /** What the legend panel's field holds. */
  @state()
  private legendQuery = ''

  /** The width and groups the legend was last fitted at, so its own change of height does not fit it again. */
  private legendFitted = ''

  /**
   * The sheet `graph/legend-sheet` gives this frame's legend, which
   * `legend-presentation` turns on. Declared and never initialized, so an
   * initializer here does not overwrite the one the entry set.
   */
  declare private sheeter: SheetController | undefined

  /** Whether the legend's panel opened as a sheet, which holds until it next opens. */
  private get legendSheeted(): boolean {
    return this.sheeter?.active ?? false
  }

  /** The panel "+N more" opens, in the top layer against the button. */
  protected readonly legendPanel = new PopoverController(this, {
    anchor: () => this.partNamed('legend-more'),
    boundary: () => [this.partNamed('more-panel'), this.partNamed('legend-more')],
    offset: 6,
    onDismiss: () => this.closeLegend(),
    open: () => this.legendOpen,
    padding: 8,
    /* Not against "+N more" while it is a sheet, which its stylesheet pins
       to the bottom edge. */
    place: () => !this.legendSheeted,
    placement: () => 'top-start',
    surface: () => this.partNamed('more-panel'),
  })

  /** Whether the next change of the list's rows is one a reader asked for by the legend, whose count is then said. */
  private countAsked = false

  /**
   * The note a reader last asked to select, in the list or in the drawing,
   * until it is selected: by the frame, or by a page that refused the request
   * and wrote `active` itself.
   */
  private selectionAsked: string | undefined

  /**
   * The legend's buttons as one tab stop: the arrow keys, Home, End and typed
   * letters move among them, so a legend of twelve groups is one tab stop, as
   * the `Legend` family's toolbar is. Only a press that starts on a legend
   * button moves: the frame's own arrows pan the drawing, and the list's walk
   * the notes. Both axes, the buttons wrapping onto more lines.
   */
  protected readonly legendKeys = new ToolbarController(this, {
    arrows: () => 'both',
    /* Only the buttons showing: a group past the line is in the panel. */
    members: () =>
      [...(this.partNamed('legend')?.children ?? [])].filter(
        (child) => !(child as HTMLElement).hidden,
      ),
    own: true,
    watch: () => this.renderRoot,
    words: (button) => button.textContent?.trim() ?? '',
  })

  private readonly virtualize = new VirtualizeController(this, {
    container: () => this.notesPart('list'),
    count: () => this.entries.length,
    estimate: () => 32,
    rows: () =>
      [...(this.notesRoot.querySelectorAll?.('[data-index]') ?? [])].map((element) => ({
        element: element as HTMLElement,
        index: Number((element as HTMLElement).dataset.index),
      })),
  })

  /** The tree the search and the list are drawn in. */
  private get notesRoot(): HTMLElement | DocumentFragment {
    return this.notesPlace?.renderRoot ?? this.renderRoot
  }

  /** A part of the search or the list, wherever they are drawn. */
  private notesPart(name: string): HTMLElement | null {
    return this.notesPlace
      ? (this.notesRoot.querySelector?.<HTMLElement>(`[part="${name}"]`) ?? null)
      : (this.partNamed(name) as HTMLElement | null)
  }

  /**
   * @internal Draws the search and the list in `place` and leaves them out of
   * the frame, or takes them back where `place` held them and `held` is false.
   * The first place to ask has them, and a second draws nothing.
   *
   * **The frame keeps what they are**: the search, the rows, the keys and the
   * words are read here, and the place is where they are drawn. A list with a
   * state of its own would be a second one to keep in step with the drawing.
   *
   * **Not while hydrating.** A server cannot see the place, so its frame holds
   * the list, and the first render has to draw the same. A place that is ready
   * before the frame waits for the render after that one.
   */
  placeNotes(place: GraphNotesPlace, held = true): void {
    if (this.hydrating) {
      if (held) {
        this.notesAsked ??= place
      } else if (this.notesAsked === place) {
        this.notesAsked = undefined
      }
      return
    }
    const next = held ? (this.notesPlace ?? place) : undefined
    if (next === this.notesPlace || (!held && this.notesPlace !== place)) {
      return
    }
    /* The window lets go of the box it was following, and takes the next one
       once it is drawn. */
    this.virtualize.hostDisconnected()
    this.notesPlace = next
    this.panelOpen = false
    this.fieldKeys = false
    this.listKeys = false
    if (this.isConnected) {
      this.virtualize.hostConnected()
    }
  }

  /** @internal What the search and the list show, for the place that holds them, and nothing for another. */
  notesFor(place: GraphNotesPlace): GraphNotesView | undefined {
    return this.notesPlace === place ? this.notesView : undefined
  }

  /**
   * **A place outside the frame is drawn in the frame's own update**, right
   * after the frame, so everything that runs once an update is done, the
   * window that measures the rows first, finds them drawn.
   */
  protected override update(changed: PropertyValues): void {
    super.update(changed)
    this.notesPlace?.draw()
  }

  /**
   * The notes the list holds: those the drawing shows, and of them only the
   * focused group's and the selection's links while a renderer has moved in
   * on one, so the list and the drawing agree (radial review, December 13,
   * 2026).
   */
  private listed(): Set<string> | undefined {
    const group = this.focusedGroup
    if (group === undefined) {
      return this.kept
    }
    /* And the selection's own links, wherever they are, so the list still
       names what the selected note links to and from. */
    const near = this.active === '' ? new Set<string>() : within(this.adjacency, this.active, 1)
    return new Set(
      this.nodes
        .filter(
          (node) =>
            (node.group === group || near.has(node.id)) &&
            (this.kept === undefined || this.kept.has(node.id)),
        )
        .map((node) => node.id),
    )
  }

  /**
   * @internal The notes the drawing shows, which `connectGraph` reads: those
   * within `depth` of the selected note, or `undefined` for every note.
   */
  get shown(): ReadonlySet<string> | undefined {
    return this.kept
  }

  /**
   * @internal The note the keys are on, while the list or the search field
   * has them, which `connectGraph` marks in the drawing as it marks the note
   * under the pointer. `walked` is true where a walk along the links reached
   * it, which brings it into view.
   */
  get keyed(): { id: string; walked: boolean } | undefined {
    const id = this.keyedId()
    return id === undefined ? undefined : { id, walked: this.trail.length > 0 }
  }

  /** The `id` of the note the keys are on, or `undefined` where neither the list nor the field has them. */
  private keyedId(): string | undefined {
    return this.listKeys || this.fieldKeys ? this.entries[this.cursor]?.node.id : undefined
  }

  /** Whether the graph has been drawn whole. For code that runs after `helix-graph-ready`. */
  get ready(): boolean {
    return this.whole
  }

  /**
   * Says the graph has been drawn whole, or with `false`, that it no longer
   * is. Called by `connectGraph` once its layout has settled; a page drawing
   * its own graph calls it when that graph is finished. The first call after
   * the graph was not drawn sends `helix-graph-ready` and turns on
   * `:state(ready)`.
   */
  drawn(whole = true): void {
    if (whole === this.whole) {
      return
    }
    this.whole = whole
    this.toggleState('ready', whole)
    if (whole) {
      this.dispatchEvent(new HelixGraphReadyEvent())
    }
  }

  /**
   * Says where a layout put each note, by its `id`: sends
   * `helix-graph-layout` for the page to keep. Called by `connectGraph` once
   * its layout has settled; a page laying out its own graph calls it the same
   * way.
   */
  laidOut(positions: Record<string, { x: number; y: number; z?: number | undefined }>): void {
    this.dispatchEvent(new HelixGraphLayoutEvent({ positions }))
  }

  /**
   * Says a layout is running, with what ends it where the notes stand, or
   * with nothing, that it has ended. Called by `connectGraph`.
   *
   * **A layout that runs past five seconds offers a button that stops it**,
   * the `stop-layout` part, as WCAG 2.2.2 asks of motion that starts by itself
   * and runs that long. **`unseen` hides the drawing while the notes move**,
   * which the connector asks for where the reader asked for less motion or
   * the page paused its motion: the `settling` part says the notes are being
   * placed, and the drawing shows them where they settle.
   */
  settling(stop?: () => void, unseen = false): void {
    clearTimeout(this.stopping)
    this.stopping = undefined
    this.stoppable = false
    this.layout = stop ? { stop, unseen } : undefined
    this.toggleState('settling', stop !== undefined)
    this.toggleState('settling-unseen', stop !== undefined && unseen)
    if (stop) {
      this.stopping = setTimeout(() => {
        this.stoppable = true
      }, LONG_LAYOUT)
    }
  }

  /** The stop button ends the layout where the notes stand. */
  private readonly handleStopLayout = (): void => {
    const stop = this.layout?.stop
    this.settling()
    stop?.()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    /* Back from a move with a layout still running, the stop is offered on
       the same terms, which the disconnect called off. */
    if (this.layout && !this.stoppable && this.stopping === undefined) {
      this.stopping = setTimeout(() => {
        this.stoppable = true
      }, LONG_LAYOUT)
    }
    /* **The first render runs as the frame connects, and not a microtask
       later.** The renderer's box is a child, and a child has no box until
       the slot it goes in is rendered, so Sigma made in it on the line after
       the import, as the guide writes it, threw "Container has no width". A
       server's markup already holds the slot, and hydrates when Lit
       schedules it. */
    if (!this.hasUpdated && !this.serverRendered) {
      this.performUpdate()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    /* A place that finds the frame gone lets go of its list. */
    this.notesPlace?.requestUpdate()
    clearTimeout(this.stopping)
    this.stopping = undefined
  }

  /**
   * Shows something passing from one note to another, such as a message, a
   * request or a payment, drawn traveling along the drawing and arriving with
   * a pulse. `tone` says what it means and colors it. Call it as often as
   * things happen; each call is one signal.
   *
   * **Drawn, and never said.** A signal is motion in the drawing, which a
   * screen reader does not hear: where what passed matters to a reader, say it
   * in the page's own words as well.
   */
  signal(from: string, to: string, options: { tone?: GraphSignalDetail['tone'] } = {}): void {
    this.dispatchEvent(new HelixGraphSignalEvent({ from, to, tone: options.tone }))
  }

  /**
   * Says the drawing moved the way a reader asked, by a key or a control:
   * the live region says "Moved right" or "Zoomed in" in the frame's words.
   * Called by `connectGraph` once the renderer has moved; a page answering
   * `helix-graph-pan` and `helix-graph-zoom` itself calls it once its view
   * has moved.
   *
   * **Said once the drawing has moved, and only then.** The frame asks and
   * the renderer moves, so a frame with nothing to answer it says nothing: a
   * move said that never happened is worse than silence.
   */
  moved(): void {
    const asked = this.asked
    this.asked = undefined
    const words: Record<string, string> = {
      down: this.movedDownLabel,
      in: this.zoomedInLabel,
      left: this.movedLeftLabel,
      out: this.zoomedOutLabel,
      right: this.movedRightLabel,
      up: this.movedUpLabel,
    }
    if (asked !== undefined) {
      this.say(words[asked] ?? '')
    }
  }

  /**
   * Puts words in the live region. **The same words twice differ by a space
   * no reader hears**, since a region whose text does not change is not read
   * again, and a second "Moved left" is news as much as the first.
   */
  private say(words: string): void {
    this.said = words !== '' && words === this.said ? `${words}\u00a0` : words
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    if (this.notesAsked) {
      this.placeNotes(this.notesAsked)
      this.notesAsked = undefined
    }
    /* A graph with no name is read as "Graph", which says nothing of what it
       holds. Development builds only. */
    auditName(
      this,
      () => null,
      'graph',
      () => this.label !== '',
    )
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('fullscreen', this.filled)
    this.toggleState('idle', this.resting)
    this.toggleState('loading', this.loading)
    this.toggleState('panel-open', this.noPanel && this.panelOpen)
    this.toggleState('notes-placed', this.notesPlace !== undefined)
    this.toggleState('searching', this.query.trim() !== '')
    this.toggleState('selected', this.active !== '')
    if (changed.has('links')) {
      this.adjacency = adjacencyOf(this.links)
    }
    if (changed.has('nodes')) {
      this.sorted = sortedOf(this.nodes, wordsLocale(this))
    }
    if (changed.has('nodes') || changed.has('groupOrder')) {
      this.groups = groupsOf(this.nodes, this.groupOrder)
    }
    /* **An open legend panel that stops being drawn closes**, so a sheet does
       not hold the page still behind nothing: notes of one group, or the
       legend or its overflow turned off, leave no "+N more" to close it from. */
    if (
      this.legendOpen &&
      (!this.legend || this.legendOverflow !== 'more' || this.groups.length < 2)
    ) {
      this.closeLegend()
    }
    if (['nodes', 'links', 'active', 'depth', 'hiddenGroups'].some((name) => changed.has(name))) {
      /* A selection whose note the graph no longer holds keeps nothing out,
         as no selection would: kept to its depth, the list would be empty. */
      const held = this.active !== '' && this.nodes.some((node) => node.id === this.active)
      const local =
        typeof this.depth === 'number' && held
          ? within(this.adjacency, this.active, Math.max(0, this.depth))
          : undefined
      this.kept = withoutGroups(this.nodes, local, this.hiddenGroups)
      this.toggleState('local', local !== undefined)
    }
    if (
      ['nodes', 'links', 'active', 'depth', 'hiddenGroups', 'query', 'focusedGroup'].some((name) =>
        changed.has(name),
      )
    ) {
      const was = this.entries[this.cursor]?.node.id
      this.entries = entriesOf(this.sorted, this.adjacency, this.active, this.query, this.listed())
      this.toggleState('empty', this.entries.length === 0)
      const list = this.notesPart('list')
      if (
        ['active', 'depth', 'hiddenGroups', 'query', 'focusedGroup'].some((name) =>
          changed.has(name),
        ) ||
        !this.hasUpdated
      ) {
        /* A new selection or a narrower list is a list read from its top,
           the selected note first. */
        this.cursor = 0
        this.trail = []
        if (list) {
          list.scrollTop = 0
        }
      } else {
        /* New notes or links keep the reader on the note they were on. */
        this.cursor = cursorAfter(this.entries, was, this.cursor)
        if (list && (list.getRootNode() as ShadowRoot).activeElement === list) {
          void this.updateComplete.then(() => this.revealCursor())
        }
      }
      /* The count said when a search or the legend changes it, which is when
         a reader who cannot see the list needs to know how much it holds. */
      if ((changed.has('query') && changed.get('query') !== undefined) || this.countAsked) {
        this.countAsked = false
        this.say(this.countText())
      }
      /* **A selection a reader made is said**: the note, and how many notes
         the list then holds, since `depth` narrows it to the local graph. A
         reader selecting in the drawing is away from the list, and one
         pressing the first row kept the same row under the keys, so a screen
         reader heard nothing either way. A selection the page writes is the
         page's to say. */
      if (changed.has('active') && this.active !== '' && this.active === this.selectionAsked) {
        this.selectionAsked = undefined
        const chosen = this.nodes.find((node) => node.id === this.active)
        if (chosen) {
          this.say(
            formatWords(this, 'selectionLabel', { count: this.countText(), note: nameOf(chosen) }),
          )
        }
      }
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    /* After every render, because a change of notes or a search changes how
       many rows there are, and the window is the list's to settle. */
    this.virtualize.measure()
    this.fitLegend()
    /* Recorded here, from what `graph/legend-sheet` decided as the panel opened. */
    this.toggleState('sheet', this.legendSheeted)
    this.toggleState('dragging', this.sheeter?.dragging ?? false)
    if (this.legendPresentation !== 'popover' && !this.sheeter) {
      auditEntry(
        this,
        'legend-presentation',
        'graph/legend-sheet',
        'its legend panel opens as a popover',
        () => this.legendPresentation !== 'popover' && !this.sheeter,
      )
    }
    /* **The group a renderer has moved in on scrolls into the legend's view**,
       where the legend is one row that scrolls, so the mark that says what is
       open is never under its fade (radial review, December 13, 2026). */
    if (changed.has('focusedGroup') && this.focusedGroup !== undefined) {
      const legend = this.renderRoot.querySelector<HTMLElement>('[part="legend"]')
      const item = legend?.querySelector<HTMLElement>('[part~="legend-item-focused"]')
      if (legend && item && legend.scrollWidth > legend.clientWidth) {
        const start =
          item.getBoundingClientRect().left -
          legend.getBoundingClientRect().left +
          legend.scrollLeft
        const end = start + item.offsetWidth
        if (start < legend.scrollLeft || end > legend.scrollLeft + legend.clientWidth) {
          legend.scrollLeft = Math.max(0, start - (legend.clientWidth - item.offsetWidth) / 2)
        }
      }
    }
    /* What the renderer has to hear, which `connectGraph` listens for. */
    /* The note the keys are on, which the drawing marks, travels with the
       selection's own news where both changed. */
    const keyed = this.keyedId()
    const rekeyed = keyed !== this.keyedSent
    this.keyedSent = keyed
    if (changed.has('nodes') || changed.has('links')) {
      this.dispatchEvent(new HelixGraphPartChangeEvent({ kind: 'data' }))
    } else if (
      changed.has('active') ||
      changed.has('depth') ||
      changed.has('hiddenGroups') ||
      rekeyed
    ) {
      this.dispatchEvent(new HelixGraphPartChangeEvent({ kind: 'focus' }))
    }
  }

  /**
   * The graph's controls, each an Icon Button: named here, where this family's
   * imports register it, though the surface draws most of them.
   */
  protected override get controlTag(): StaticValue {
    return this.tag('icon-button')
  }

  /** The pan request, and the side it goes to, which `moved()` then says. */
  protected override panEvent(detail: ViewportPanDetail): Event {
    this.asked = this.sideOf(detail.to)
    return new HelixGraphPanEvent(detail)
  }

  /** The zoom request, and which way it goes, which `moved()` then says. */
  protected override zoomEvent(detail: ViewportZoomDetail): Event {
    this.asked = detail.by > 0 ? 'in' : detail.by < 0 ? 'out' : undefined
    return new HelixGraphZoomEvent(detail)
  }

  protected override get restingControls(): string {
    return 'zoom fullscreen'
  }

  /** Which gestures the renderer takes, which `connectGraph` hears from here. */
  protected override gesturesChanged(): void {
    this.dispatchEvent(new HelixGraphPartChangeEvent({ kind: 'gestures' }))
  }

  /** How many notes the list holds, in the page's numbers. */
  private countText(): string {
    return formatWords(this, 'countLabel', { count: this.entries.length })
  }

  /** How a row stands to the selected note, in words, or nothing where it does not. */
  private relationText(entry: Entry): string {
    const selected = this.nodes.find((node) => node.id === this.active)
    const note = selected ? nameOf(selected) : ''
    switch (entry.relation) {
      case 'selected':
        return this.selectedLabel
      case 'to':
        return formatWords(this, 'linkedFromLabel', { note })
      case 'from':
        return formatWords(this, 'linksToLabel', { note })
      case 'both':
        return formatWords(this, 'linkedBothLabel', { note })
      default:
        return ''
    }
  }

  /**
   * Fits the legend to `legendLines` lines, with `legend-overflow="more"`, as
   * the frame's width or its groups change. The frame's own resize, which
   * renders, brings it here, and `fitEntries` leaves the line as it decides.
   */
  private fitLegend(): void {
    const legend = this.partNamed('legend')
    const more = this.partNamed('legend-more')
    if (this.legendOverflow !== 'more' || !legend || !more) {
      if (this.legendFits !== undefined) {
        this.legendFits = undefined
      }
      this.legendFitted = ''
      return
    }
    const fitted = `${legend.getBoundingClientRect().width}\u0000${this.legendLines}\u0000${this.groups.map((group) => group.name).join('\u0000')}`
    if (fitted === this.legendFitted && this.legendFits !== undefined) {
      return
    }
    const items = [...legend.children].filter(
      (child): child is HTMLElement => child !== more && child instanceof HTMLElement,
    )
    const fits = fitEntries(items, more, this.legendLines)
    this.legendFitted = fitted
    if (fits !== this.legendFits) {
      this.legendFits = fits
    }
  }

  /** Opens the legend's panel or closes it, from "+N more". */
  private toggleLegend(): void {
    if (this.legendOpen) {
      this.closeLegend()
      return
    }
    this.legendOpen = true
    void this.updateComplete.then(() =>
      this.partNamed('more-panel')
        ?.querySelector<HTMLInputElement>('input[type="search"]')
        ?.focus(),
    )
  }

  /** Closes the legend's panel and empties its field, giving focus back to "+N more" where it was inside. */
  private closeLegend(): void {
    if (!this.legendOpen) {
      return
    }
    const inside = this.partNamed('more-panel')?.contains(this.shadowRoot?.activeElement ?? null)
    this.legendOpen = false
    this.legendQuery = ''
    if (inside) {
      this.partNamed('legend-more')?.focus()
    }
  }

  /** Shows a group's notes or hides them, through the request a page can refuse. */
  private toggleGroup(name: string): void {
    this.hideGroups(
      this.hiddenGroups.includes(name)
        ? this.hiddenGroups.filter((group) => group !== name)
        : [...this.hiddenGroups, name],
    )
  }

  /** Hides these groups and shows the rest, through the request a page can refuse. */
  private hideGroups(hidden: string[]): void {
    if (this.dispatchEvent(new HelixBeforeGraphFilterEvent({ hidden }))) {
      this.hiddenGroups = hidden
      this.countAsked = true
      this.dispatchEvent(new HelixGraphFilterEvent({ hidden }))
    }
  }

  /**
   * The groups over the drawing, with `legend`, each a button pressed while
   * its notes are shown. **Nothing for one group or none**: a legend of one
   * names what every note is, and turning it off empties the graph.
   */
  private renderLegend(): TemplateResult | typeof nothing {
    if (!this.legend || this.groups.length < 2) {
      return nothing
    }
    const hidden = new Set(this.hiddenGroups)
    /* **A toolbar**, the role that says the arrows move among its buttons,
       and one tab stop: a group of twelve buttons was twelve stops between
       the controls and the list. */
    const more = this.legendOverflow === 'more'
    const fits = more ? (this.legendFits ?? this.groups.length) : this.groups.length
    const left = this.groups.length - fits
    return html`<div part="legend" role="toolbar" aria-label=${this.legendLabel}>
      ${this.groups.map(({ name, series, tone }, index) => {
        const shown = !hidden.has(name)
        const focused = name === this.focusedGroup
        return html`<button
          part="legend-item${shown ? '' : ' legend-item-hidden'}${focused ? ' legend-item-focused' : ''}"
          type="button"
          aria-pressed=${shown ? 'true' : 'false'}
          aria-current=${focused ? 'true' : nothing}
          data-series=${series}
          data-tone=${tone ?? nothing}
          ?hidden=${index >= fits}
          @click=${() => this.toggleGroup(name)}
        >
          <span part="legend-swatch" aria-hidden="true"></span>${name}
        </button>`
      })}${
        more
          ? html`<button
              part="legend-more"
              type="button"
              aria-controls="more-panel"
              aria-expanded=${this.legendOpen ? 'true' : 'false'}
              aria-haspopup="dialog"
              ?hidden=${left <= 0}
              @click=${() => this.toggleLegend()}
            >
              ${formatWords(this, 'legendMoreLabel', { count: left })}
            </button>`
          : nothing
      }
    </div>`
  }

  /**
   * The panel "+N more" opens: every group, in the legend's order, with a
   * field that finds one by name, a box that shows or hides its notes, and
   * how many notes it holds.
   */
  private renderLegendPanel(): TemplateResult | typeof nothing {
    if (!this.legend || this.legendOverflow !== 'more' || this.groups.length < 2) {
      return nothing
    }
    const hidden = new Set(this.hiddenGroups)
    const counts = new Map<string, number>()
    for (const node of this.nodes) {
      const group = node.group ?? ''
      counts.set(group, (counts.get(group) ?? 0) + 1)
    }
    const entries = this.groups.map(({ name, series, tone }) => ({
      count: counts.get(name) ?? 0,
      hidden: hidden.has(name),
      index: series,
      name,
      tone,
    }))
    const shown = entries.filter((entry) => !entry.hidden).length
    return html`${this.sheeter?.drawSheet('backdrop') ?? nothing}<div
      part="more-panel"
      id="more-panel"
      role="dialog"
      aria-label=${this.legendLabel}
      popover="manual"
      ?hidden=${!this.legendOpen}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          this.closeLegend()
        } else if (event.key === 'Tab') {
          /* **Out, and the panel goes with it**, as Menu's does: nothing
             else closes it when focus leaves, and a sheet left up would hold
             the page still behind where the reader tabbed to. Not prevented,
             so focus carries on outward, and not a trap, since Tab is a way
             out. Asked once the move has landed, so Tab between the field and
             the boxes keeps it open. */
          const panel = event.currentTarget as HTMLElement
          setTimeout(() => {
            if (!panel.contains(this.shadowRoot?.activeElement ?? null)) {
              this.closeLegend()
            }
          })
        }
      }}
    >
      ${this.sheeter?.drawSheet('grip') ?? nothing}${
        this.legendOpen
          ? drawMoreList({
              button: this.tag('button'),
              checkbox: this.tag('checkbox'),
              counted: formatWords(this, 'legendShownLabel', { shown, total: entries.length }),
              entries,
              findLabel: this.legendFindLabel,
              hideAllLabel: this.legendHideAllLabel,
              label: this.legendLabel,
              noneLabel: this.legendNoneLabel,
              onFind: (query) => {
                this.legendQuery = query
              },
              onHide: (names) => this.hideGroups([...names]),
              query: this.legendQuery,
              showAllLabel: this.legendShowAllLabel,
              swatch: () => html`<span part="more-swatch" aria-hidden="true"></span>`,
              toggles: true,
            })
          : nothing
      }
    </div>`
  }

  /** Asks for a note to be selected, and remembers the ask, so the selection is said once it lands. */
  override requestActive(next: string, cause?: string): boolean {
    if (next !== this.active) {
      this.selectionAsked = next
    }
    return super.requestActive(next, cause)
  }

  /** Selects the note a row names, through the request a page can refuse. */
  private choose(index: number): void {
    const entry = this.entries[index]
    if (entry) {
      this.requestActive(entry.node.id)
    }
  }

  /**
   * Moves the keyboard to a row, and the list to show it.
   *
   * **The row the keys are on is always drawn**, beside the window where it is
   * outside it, so `aria-activedescendant` names a row that exists. The list
   * then scrolls to it, see `revealCursor`.
   */
  private moveTo(index: number, walking = false): void {
    if (!walking) {
      this.trail = []
    }
    const last = this.entries.length - 1
    this.cursor = Math.min(Math.max(index, 0), Math.max(last, 0))
    void this.updateComplete.then(() => this.revealCursor())
  }

  /**
   * Brings the cursor's row into the list's box.
   *
   * **By the row's own box once it is in the window, and by the window
   * otherwise.** The offset of a row that has not been drawn is a guess at its
   * height, and a guess at 32 pixels was where End and Page Down sent the list
   * when rows were taller: the list landed far from the row, which then was
   * not drawn. So the window is moved toward the row, the rows it draws are
   * measured, and the next try starts from there, a few times at most.
   */
  private revealCursor(attempts = 8): void {
    const list = this.notesPart('list')
    if (!list) {
      return
    }
    const { first, last } = this.virtualize.window
    if (this.cursor >= first && this.cursor < last) {
      const row = this.notesRoot.querySelector?.<HTMLElement>(`[data-index="${this.cursor}"]`)
      if (row) {
        scrollWithin(row, list)
      }
      return
    }
    if (attempts === 0) {
      return
    }
    this.virtualize.reveal(this.cursor)
    this.virtualize.measure()
    void this.updateComplete.then(() => this.revealCursor(attempts - 1))
  }

  /** The cursor's row, where it is outside the window and drawn beside it. */
  private get keptRow(): number | undefined {
    const { first, last } = this.virtualize.window
    const cursor = this.cursor
    return this.entries.length > 0 && (cursor < first || cursor >= last) ? cursor : undefined
  }

  /**
   * The keys in the list. **Kept from the frame**, whose arrows pan the
   * drawing: a reader moving through the list was moving the graph under it.
   */
  private readonly handleListKeydown = (event: KeyboardEvent): void => {
    if (this.walk(event)) {
      return
    }
    const moves: Record<string, number> = {
      ArrowDown: this.cursor + 1,
      ArrowUp: this.cursor - 1,
      End: this.entries.length - 1,
      Home: 0,
      PageDown: this.cursor + this.pageRows(),
      PageUp: this.cursor - this.pageRows(),
    }
    if (event.key in moves) {
      event.preventDefault()
      event.stopPropagation()
      this.moveTo(moves[event.key] as number)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) {
        this.choose(this.cursor)
      }
      return
    }
    if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      event.stopPropagation()
      this.typeahead(event.key)
    }
  }

  /** What has been typed toward a note's name. */
  private readonly typed = new Typeahead()

  /**
   * Moves to the next note whose name starts with what was typed, through
   * core's `Typeahead`, as a listbox does: letters within half a second run
   * together, and a repeated letter steps through the names that start with it.
   */
  private typeahead(letter: string): void {
    const at = this.typed.match(
      letter,
      this.entries.map((entry) => nameOf(entry.node)),
      this.cursor,
    )
    if (at >= 0) {
      this.moveTo(at)
    }
  }

  /**
   * The rows of the notes `id` links to or is linked from, in the list's
   * order, which is the order of their names. Only the notes the list holds:
   * a search, the legend, or `depth` leaves the others out.
   */
  private linkedRows(id: string): number[] {
    const near = this.adjacency.get(id)
    if (!near) {
      return []
    }
    const rows: number[] = []
    for (const [index, entry] of this.entries.entries()) {
      const other = entry.node.id
      if (other !== id && (near.to.has(other) || near.from.has(other))) {
        rows.push(index)
      }
    }
    return rows
  }

  /** How the note `id` stands to the note `from`, in the words the list uses for the selection. */
  private relationFrom(from: string, id: string): string {
    const near = this.adjacency.get(from)
    const origin = this.nodes.find((node) => node.id === from)
    const note = origin ? nameOf(origin) : from
    const to = near?.to.has(id) === true
    const back = near?.from.has(id) === true
    return formatWords(
      this,
      to && back ? 'linkedBothLabel' : to ? 'linkedFromLabel' : 'linksToLabel',
      { note },
    )
  }

  /**
   * A walk along the links from the note the keys are on, with Alt and the
   * arrow keys, so a reader follows the lines of the drawing and not only
   * the order of the list. **The same four keys a tree takes**, with Alt,
   * since the list's own arrows already move through it:
   *
   * - Alt+Right follows a link, to the first note the one the keys are on
   *   links to or from.
   * - Alt+Down and Alt+Up move to the next and the previous note linked to
   *   the one the step came from, wrapping.
   * - Alt+Left goes back along the links walked.
   *
   * Right and Left swap on a right-to-left page. Each step says the note, how
   * it stands to the note it was reached from, and its place among that
   * note's links. Returns whether the key was one of the walk's.
   */
  private walk(event: KeyboardEvent): boolean {
    if (!event.altKey || event.ctrlKey || event.metaKey || this.entries.length === 0) {
      return false
    }
    const flip = isRtl(this)
    const key =
      event.key === 'ArrowRight'
        ? flip
          ? 'back'
          : 'follow'
        : event.key === 'ArrowLeft'
          ? flip
            ? 'follow'
            : 'back'
          : event.key === 'ArrowDown'
            ? 'next'
            : event.key === 'ArrowUp'
              ? 'previous'
              : undefined
    if (key === undefined) {
      return false
    }
    event.preventDefault()
    event.stopPropagation()
    const here = this.entries[this.cursor]?.node.id
    if (here === undefined) {
      return true
    }
    if (key === 'back') {
      const back = this.trail.pop()
      const row =
        back === undefined ? -1 : this.entries.findIndex((entry) => entry.node.id === back)
      const at = row >= 0 ? row : this.cursor
      this.moveTo(at, true)
      this.sayLinks(at)
      return true
    }
    /* Follow, or the first press of Down or Up, steps from the note the keys
       are on; Down and Up after a step move among the links of the note it
       came from. */
    const from = key === 'follow' || this.trail.length === 0 ? here : (this.trail.at(-1) as string)
    const rows = this.linkedRows(from)
    if (rows.length === 0) {
      this.sayLinks(this.cursor)
      return true
    }
    let place: number
    if (from === here) {
      place = key === 'previous' ? rows.length - 1 : 0
      this.trail.push(here)
    } else {
      const now = rows.indexOf(this.cursor)
      const by = key === 'previous' ? -1 : 1
      place = now < 0 ? 0 : (now + by + rows.length) % rows.length
    }
    const at = rows[place] as number
    this.moveTo(at, true)
    const entry = this.entries[at] as Entry
    this.say(
      formatWords(this, 'walkLabel', {
        count: rows.length,
        index: place + 1,
        note: nameOf(entry.node),
        relation: this.relationFrom(from, entry.node.id),
      }),
    )
    return true
  }

  /** Says the note at row `at` and how many notes in the list it links to or from. */
  private sayLinks(at: number): void {
    const entry = this.entries[at]
    if (entry) {
      this.say(
        formatWords(this, 'linkCountLabel', {
          count: this.linkedRows(entry.node.id).length,
          note: nameOf(entry.node),
        }),
      )
    }
  }

  /**
   * How many rows Page Down and Page Up move: the rows that fit in the list's
   * box, or in the window where the list does not scroll, less one, so the
   * row at one edge lands at the other.
   */
  private pageRows(): number {
    const room = scrollRoom(this.notesPart('list'))
    const tall = this.virtualize.sizeOf(this.cursor) || 32
    return Math.max(1, Math.floor(room / tall) - 1)
  }

  /**
   * The search field's keys, which belong to the field and never pan the
   * graph.
   *
   * **The field is a combobox over the list**, as React Aria's Autocomplete
   * and the APG combobox are: the focus stays in the field, and Down and Up
   * move the keys through the notes, which the field names as its
   * `aria-activedescendant`. Down starts on the note the keys were last on,
   * the first after a search, and Up on the last. Page Down and Page Up move
   * a page, Enter selects, Alt and the arrows walk the links as in the list,
   * and Left, Right, Home and End go back to the text.
   *
   * Escape lets the note go, then empties a search that has words in it, and
   * passes through an empty one to whatever the page does with it.
   */
  private readonly handleSearchKeydown = (event: KeyboardEvent): void => {
    if (composing(event)) {
      return
    }
    if (this.fieldKeys && this.walk(event)) {
      return
    }
    const last = this.entries.length - 1
    const moves: Record<string, number> = this.fieldKeys
      ? {
          ArrowDown: this.cursor + 1,
          ArrowUp: this.cursor - 1,
          PageDown: this.cursor + this.pageRows(),
          PageUp: this.cursor - this.pageRows(),
        }
      : { ArrowDown: this.cursor, ArrowUp: last }
    if (event.key in moves && !event.altKey && last >= 0) {
      event.preventDefault()
      this.fieldKeys = true
      this.moveTo(moves[event.key] as number)
    } else if (event.key === 'Enter' && this.fieldKeys) {
      event.preventDefault()
      if (!event.repeat) {
        this.choose(this.cursor)
      }
    } else if (event.key === 'Escape') {
      if (this.fieldKeys) {
        event.preventDefault()
        this.fieldKeys = false
      } else if (this.query === '') {
        return
      } else {
        event.preventDefault()
        this.query = ''
      }
    } else if (['ArrowLeft', 'ArrowRight', 'End', 'Home'].includes(event.key)) {
      this.fieldKeys = false
    }
    /* F6 goes on to a Stage, which moves between its panels by it. */
    if (event.key !== 'F6') {
      event.stopPropagation()
    }
  }

  /** Leaving the field lets go of the note its keys were on. */
  private readonly handleSearchBlur = (): void => {
    this.fieldKeys = false
  }

  /**
   * Opens the search and the list over the drawing, or closes them, with
   * `no-panel`. **Opened, the search field takes the focus**, since finding
   * a note is what the button is pressed for; closed from inside, the focus
   * goes back to the button, where it was.
   */
  private togglePanel(open = !this.panelOpen): void {
    const inside =
      this.panelOpen && this.partNamed('panel')?.contains(this.shadowRoot?.activeElement ?? null)
    this.panelOpen = open
    void this.updateComplete.then(() => {
      if (open) {
        ;(this.partNamed('search-field') as HTMLElement | null)?.focus()
      } else if (inside) {
        ;(this.partNamed('notes-toggle') as HTMLElement | null)?.focus()
      }
    })
  }

  /** Escape in the panel closes it, with `no-panel`, once the search it holds is empty. */
  private readonly handlePanelKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.noPanel && this.panelOpen) {
      event.preventDefault()
      event.stopPropagation()
      this.togglePanel(false)
    }
  }

  /**
   * The button that opens the search and the list over the drawing, among
   * the controls after zoom, where the frame leaves them out with `no-panel`.
   */
  protected override renderMoreControls(): TemplateResult | typeof nothing {
    if (!this.noPanel || this.notesPlace) {
      return nothing
    }
    const button = this.controlTag
    const tip = this.tag('tooltip')
    const { material, raised } = this.controlAxes
    return staticHtml`<${button}
      part="notes-toggle"
      id="notes-toggle"
      exportparts="button: notes-toggle-button, live: notes-toggle-live, spinner: notes-toggle-spinner, text: notes-toggle-text"
      aria-controls="panel"
      .expanded=${this.panelOpen}
      label=${this.notesLabel}
      material=${material ?? nothing}
      ?raised=${raised}
      @click=${() => this.togglePanel()}
      @helix-press=${stopPress}
    >
      <svg aria-hidden="true" fill="currentColor" viewBox=${list.viewBox}>
        ${unsafeSVG(list.content)}
      </svg>
    </${button}><${tip} for="notes-toggle" content=${this.notesLabel} exportparts="arrow: tooltip-arrow, arrow-bottom: tooltip-arrow-bottom, arrow-left: tooltip-arrow-left, arrow-right: tooltip-arrow-right, arrow-top: tooltip-arrow-top, surface: tooltip-surface, surface-bottom: tooltip-surface-bottom, surface-left: tooltip-surface-left, surface-right: tooltip-surface-right, surface-top: tooltip-surface-top"></${tip}>`
  }

  /** Typing is a new search, read from its top, with no note under the keys until Down. */
  private readonly handleSearch = (event: Event): void => {
    this.query = (event.target as HTMLInputElement).value
    this.fieldKeys = false
  }

  /**
   * The mark in the search field, behind a seam: a slot for the page, and a
   * method for the tier above, as the listbox's filter has.
   */
  protected renderFilterIcon(): TemplateResult {
    return html`<slot name="filter-icon">${filterMark()}</slot>`
  }

  /** What the search field and the list show and answer, for `drawGraphNotes`. */
  private get notesView(): GraphNotesView {
    const window = this.virtualize.window
    const { first, last } = window
    const total = this.entries.length
    const indices = Array.from(
      { length: Math.max(0, Math.min(last, total) - first) },
      (_, at) => first + at,
    )
    /* The cursor's row, drawn beside the window, takes its room out of the
       spacer on its side so the rows in the window stay where they were. */
    const kept = this.keptRow
    if (kept !== undefined && kept < total) {
      if (kept < first) {
        indices.unshift(kept)
      } else {
        indices.push(kept)
      }
    }
    const room = kept === undefined ? 0 : this.virtualize.sizeOf(kept)
    return {
      after: Math.max(0, window.after - (kept !== undefined && kept >= last ? room : 0)),
      before: Math.max(0, window.before - (kept !== undefined && kept < first ? room : 0)),
      count: this.countText(),
      cursor: this.cursor,
      emptyText: this.emptyLabel ?? this.emptyText,
      entries: this.entries,
      fieldKeys: this.fieldKeys,
      indices,
      loading: this.loading,
      loadingText: this.loadingLabel ?? this.loadingText,
      noteContent: this.noteContent,
      notesLabel: this.notesLabel,
      onChoose: this.handleRowClick,
      onListFocus: this.handleListFocus,
      onListKeydown: this.handleListKeydown,
      onListScroll: this.handleListScroll,
      onSearch: this.handleSearch,
      onSearchBlur: this.handleSearchBlur,
      onSearchKeydown: this.handleSearchKeydown,
      query: this.query,
      relation: (entry) => this.relationText(entry),
      searchLabel: this.searchLabel,
    }
  }

  /** A press on a row puts the keys on it and selects it. */
  private readonly handleRowClick = (index: number): void => {
    this.cursor = index
    this.choose(index)
  }

  private readonly handleListFocus = (focused: boolean): void => {
    this.listKeys = focused
  }

  private readonly handleListScroll = (): void => this.virtualize.measure()

  protected override render(): TemplateResult {
    return html`<div
      part="region"
      role="group"
      aria-label=${this.label || this.getAttribute?.('aria-label') || this.fallbackLabel}
      aria-roledescription=${(this.label || this.getAttribute?.('aria-label')) && this.roleLabel ? this.roleLabel : nothing}
      aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Plus Minus"
      tabindex="0"
      @focusin=${this.idle.stir}
      @keydown=${this.handleKeydown}
      @pointerleave=${this.handlePointerLeave}
      @pointermove=${this.idle.stir}
    >
      <div part="header">
        <slot name="header"></slot>
      </div>
      <div part="body">
        <div part="stage">
          <div part="viewport">
            <slot></slot>
            ${this.renderGestures()}
            ${
              this.layout?.unseen
                ? html`<div part="settling" role="status">${this.settlingLabel}</div>`
                : nothing
            }
            ${
              this.stoppable
                ? html`<button part="stop-layout" type="button" @click=${this.handleStopLayout}>
                    ${this.stopLayoutLabel}
                  </button>`
                : nothing
            }
          </div>
          ${this.renderControls()} ${this.renderLegend()}${this.renderLegendPanel()}
        </div>
        ${
          this.notesPlace
            ? nothing
            : html`<div
                part="panel"
                id="panel"
                ?hidden=${this.noPanel && !this.panelOpen}
                @keydown=${this.handlePanelKeydown}
              >
                ${drawGraphNotes(this.notesView, this.renderFilterIcon())}
              </div>`
        }
      </div>
      <div part="footer">
        <slot name="footer"></slot>
      </div>
      <span part="live" role="status">${this.said}</span>
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-graph': HelixHeadlessGraph
  }
}
