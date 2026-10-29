import {
  AriaForwardController,
  capturePointer,
  closestInstance,
  commaList,
  customElement,
  formatPercent,
  formatWords,
  HelixBeforeResizeEvent,
  HelixElement,
  HelixResizedEvent,
  inlineStep,
  isRtl,
  numberConverter,
  requestChange,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { snapTo } from '@fusion.dev/helix-core/splitter'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { HelixBeforeCollapseEvent, HelixCollapseEvent } from '../events/index.js'

/**
 * The inline size under which `orientation="auto"` stacks, in pixels.
 *
 * 32rem at the default root size. Two panes side by side under this have about
 * 240px each before the divider, which is narrower than the content anybody
 * puts in one: the sandbox at 390 gave its source pane 237px and cut every line
 * mid-token, which is the measurement this number comes from.
 *
 * A constant and not a property, until something wants a different one. The
 * axis is the decision worth exposing; where it turns is a detail of this
 * component doing what it was asked.
 */
const STACK_BELOW = 512

/** A CSS length a position or a bound can be written in, besides a bare percentage. */
const LENGTH = /^(-?[\d.]+)(em|px|rem)$/

/** Whether a position or a bound was written as a length rather than a percentage. */
const isLength = (value: number | string): boolean =>
  typeof value === 'string' && LENGTH.test(value.trim())

/**
 * A position or a bound as the stylesheet takes it: a percentage, or the length
 * it was written in, and `fallback` for anything that is neither.
 */
const asCss = (value: number | string, fallback: string): string => {
  if (isLength(value)) {
    return String(value).trim()
  }
  const percent =
    typeof value === 'number' ? value : value.trim() === '' ? Number.NaN : Number(value)
  return Number.isFinite(percent) ? `${percent}%` : fallback
}

/**
 * Reads a position attribute. A number is a percentage, as it always was, and a
 * length such as `280px` is kept as written, for the stylesheet to place.
 * Anything else is read as `numberConverter` reads it, which warns once and
 * keeps the default.
 */
const positionConverter = (attribute: string, fallback: number | undefined) => {
  const numbers = numberConverter(attribute, fallback)
  return {
    fromAttribute: (value: string | null): number | string | undefined =>
      value !== null && isLength(value) ? value.trim() : numbers.fromAttribute?.(value),
  }
}

/** What a nested splitter tells the one it crosses. */
interface Crossed {
  /** Records that `by` crosses this splitter at `at` percent along it. */
  cross(by: HelixHeadlessSplitter, at: number): void
  /** Forgets `by`, which has left the tree. */
  uncross(by: HelixHeadlessSplitter): void
}

/**
 * Each splitter's channel, by splitter. A map rather than methods, so the
 * coordination between two splitters is nothing a consumer can call.
 */
const channel = new WeakMap<HelixHeadlessSplitter, Crossed>()

/** What F6 can move focus to in a pane. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * @summary Two panes and a divider that you can move.
 *
 * @description
 * A splitter has one axis. Nest splitters to get two axes and three-pane or
 * four-pane layouts.
 *
 * When a splitter is slotted into a pane of another at a right angle, a corner
 * handle appears where the dividers cross. It shows the `move` cursor, responds
 * to both arrow axes, and a drag moves both dividers at once. The corner is
 * added at `firstUpdated` and is not in the server markup. Before it appears,
 * both dividers work on their own.
 *
 * The divider has `role="separator"` and `aria-valuenow`, with
 * `aria-valuetext` saying the start pane's share as a percentage in the
 * nearest `lang`, or in the reader's locale where no `lang` is set, and `aria-controls` names the start pane. Drag it with a pointer or move it with the arrow keys,
 * press `Home` or `End` to move it to its bounds, and press `Enter` to collapse
 * the start pane and open it again. A drag in progress is tracked as a state, so both dividers a
 * corner moves stay lit for as long as they move.
 *
 * A pane can be collapsed, which is a separate state from a divider at the
 * edge. `collapsed` names the shut pane, `start` or `end`, and the pane opens
 * back to the position where the collapsing gesture began. A drag records that position
 * on press, and every other way of collapsing records it in `settle`.
 * `collapsed-size` keeps a sliver of the pane visible, such as a tab strip.
 * Collapsing overrides `min` and `max`. `collapsible` says which panes can be
 * collapsed at all, as Zag's panels each say.
 *
 * `min` is the least the start pane keeps and `end-min` the least the end pane
 * keeps, each a percentage or a CSS length such as `16rem`.
 *
 * `position` and `default-position` take a length as well as a percentage,
 * such as `280px`, which is the start pane's size. The stylesheet places it
 * with nothing measured, so the divider is where it belongs from the first
 * paint, and the start pane keeps that size as the splitter's own size changes.
 *
 * Without `primary`, both panes keep their share when the splitter's own size
 * changes.
 *
 * **Three or more panes along one axis are splitters nested on that axis.**
 * The nested one keeps the pane on its far side the size it was while the
 * outer divider moves, as Zag's splitter does with any number of panels. Where
 * the whole row is resized, every pane keeps its share, unless `primary` says
 * otherwise.
 *
 * **Keyboard.** The divider is one tab stop.
 *
 * | Key | What it does |
 * |---|---|
 * | Left, Right | Moves a side-by-side divider by `step`. On a right-to-left page, Left moves it toward the end. |
 * | Up, Down | Moves a stacked divider by `step`. |
 * | Home, End | Moves the divider to its bounds. |
 * | Enter | Collapses the start pane, or the end pane where `collapsible="end"`, and opens it again. |
 * | F6 | Moves focus from one pane to the first control in the other, and from the divider to the start pane. |
 *
 * @since 0.1.0
 * @status stable
 * @category layout
 * @aliases SplitPane, Resizable, SplitView
 * @use Two panes, such as files and an editor, whose share of the space you set by dragging.
 * @instead grid - Columns whose widths the page sets.
 * @instead drawer - A panel that slides in over the page from an edge.
 * @anatomy start
 * @anatomy separator
 * @anatomy end
 * @practice Set `primary` to a sidebar's pane. - That pane keeps its size when the splitter's own size changes, and the other pane takes all of the change.
 * @practice {bounds} Set `min` and `end-min` to the least each pane needs. - By default the divider reaches either edge, so you can drag a pane fully closed.
 * @practice {nested} For three columns, nest a splitter in the `end` pane of another. - A divider then resizes only the two panes beside it.
 * @documentation https://fusion.dev/design/components/splitter
 *
 * @slot end - The pane after the divider.
 * @slot handle - A mark drawn at the middle of the divider, such as a grip icon. It takes no focus and no pointer of its own: a press on it is a press on the divider.
 * @slot start - The pane before the divider.
 *
 * @event {HelixBeforeCollapseEvent} helix-before-collapse - Fired before a pane shuts or reopens, whether or not the resize that caused it was allowed. It carries its own position, because a shut pane sits at `collapsed-size`. Cancelable: canceling it leaves the pane as it was and the divider where the gesture put it.
 * @event {HelixBeforeResizeEvent} helix-before-resize - Fired before the divider settles, and only when the gesture moved it. A press that moved nothing, a drag that came back, an arrow key with no room left, and a corner that moved only the other divider do not fire it. Cancelable: canceling it leaves the position to you and keeps the rest of the gesture, so a collapse the gesture reached still fires `helix-before-collapse`, which you can also cancel. A dragged divider stays where it was dropped until you set your own `position`.
 * @event {HelixCollapseEvent} helix-collapse - Fired after a pane shuts or reopens, with the side that is shut, or empty where both are open.
 * @event {HelixResizedEvent} helix-resized - Fired after the divider settles somewhere new, with the new position.
 * @event {Event} input - Fired each time the divider moves, as a range input does: on each step of a drag, and before `helix-resized` for a key, a double click or a corner. Read `position` for where it is now.
 *
 * @csspart corner - The handle where two dividers cross, added on the client.
 * @csspart end - The box that holds the second pane.
 * @csspart separator - The divider itself.
 * @csspart start - The box that holds the first pane.
 *
 * @cssproperty --splitter-corner-at - Where a nested splitter crosses this one, as a percentage.
 * @cssproperty --splitter-position - Where the divider sits: a percentage of the box, or, for a position written as a length, that length held between `min` and `max`.
 *
 * @cssstate collapsed - While a pane is shut. `data-collapsed` on the host says which.
 * @cssstate dragging - While the pointer or a corner holds the divider.
 * @cssstate vertical - While the panes are one above the other, whether `orientation` says so or `auto` turned them.
 */
/*
 * How a corner is drawn, which is not a consumer's business and is worth
 * writing down.
 *
 * **The outer splitter draws it and the nested one announces itself upward.**
 * The nested one drawing its own is the tempting version, since it already knows
 * where its divider begins, and it is clipped: the crossing lies on the boundary
 * between a pane and the divider beside it, a handle centered there reaches back
 * over the boundary, and a pane is `overflow: auto`. Exactly half the corner is
 * cut off. The outer separator is the one element that straddles the seam.
 *
 * That makes the channel a single call in a single direction: `cross(child, at)`
 * says where the child crosses, `moveTo` drives either one, and neither reads
 * the other's state. The child calls it, because a parent cannot poll for a
 * child that has not upgraded yet.
 *
 * The one number it carries is a percentage rather than a measurement, which is
 * what keeps either from measuring the other, and it assumes the nested splitter
 * fills its pane. Give it its own inset and the corner is drawn where the
 * crossing would be rather than where it is.
 *
 * Where two dividers are parallel there is no corner, there being nothing to
 * take hold of. Where they cross without one, the inner divider takes the
 * pointer: every separator sits on the same layer, so a tie goes to document
 * order and a deeper splitter is always later.
 */
@customElement('helix-headless-splitter')
export class HelixHeadlessSplitter extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-splitter': { fallbackLabel: 'Bereiche anpassen' } })`.
   */
  static words = 'helix-splitter'

  /**
   * Which pane is shut, if either.
   *
   * The same accessor pair as `position`, and deliberately a second state
   * rather than a reading of the first. A pane shut by dragging the divider to
   * the edge and a pane shut on purpose look identical in geometry and are not
   * the same thing: only the second knows where to go back to. Kept apart, the
   * open position is simply the one collapsing never overwrote, so restoring
   * needs no memory of its own.
   *
   * It overrides `min` and `max`, which is the point of it. Those keep a sliver
   * of a pane during a drag; this is the thing that says the sliver can go.
   */
  @property()
  get collapsed(): 'end' | 'start' | undefined {
    const held = this.collapsedState
    if (held === undefined) {
      return this.defaultCollapsed
    }
    return held === 'none' ? undefined : held
  }

  set collapsed(next: 'end' | 'start' | undefined) {
    const previous = this.collapsed
    /* `none` rather than `undefined`, because the two mean different things
       here and conflating them cost a spec: `undefined` is nobody having
       spoken, which is the seed's cue to answer, so clearing a collapse handed
       it straight back to `default-collapsed` and the pane would not open. */
    this.collapsedState = next ?? 'none'
    /* The consumer has spoken, as a `position` does, so a drag stops standing
       in for the divider. Left, `showing` kept drawing the pane where it was
       dropped, and a pane collapsed after being resized stayed open on screen
       while it reported shut. */
    this.reached = undefined
    this.requestUpdate('collapsed', previous)
  }

  /**
   * The divider's value while a pane is shut, as text in place of a number.
   *
   * **A shut pane is off the scale the divider reports**, which is `min` to
   * `max`, the sliver a drag keeps. The divider said a value outside its own
   * range, 0 against a minimum of 20, which reads as broken rather than as
   * shut. While shut it reports the whole 0 to 100 it sits on and says this.
   */
  @words
  @property({ attribute: 'collapsed-label' })
  collapsedLabel = 'Collapsed'

  /**
   * How much of a shut pane is still shown, as a percentage.
   *
   * Zero by default, which is a pane fully gone. A tab strip or a title bar
   * that should survive its own collapse says how much of itself to keep, and
   * only whoever put it there knows that, which is the same reason `min` is a
   * consumer's to set.
   */
  @property({ attribute: 'collapsed-size', converter: numberConverter('collapsed-size', 0) })
  collapsedSize = 0

  /**
   * Which panes can be collapsed, as Zag's panels each take `collapsible`:
   * `start`, `end`, `both`, or `none`. A pane that cannot be collapsed stops
   * at the edge without shutting. `Enter` collapses the end pane where only
   * the end pane can be collapsed, and the start pane otherwise.
   *
   * Unset is `both`, and the attribute stays absent until you write it.
   */
  @property()
  collapsible?: 'both' | 'end' | 'none' | 'start'

  /**
   * The name of the handle where two dividers cross, read by screen readers.
   */
  @words
  @property({ attribute: 'corner-label' })
  cornerLabel = 'Resize both'

  /**
   * What the handle where two dividers cross says it is set to, both dividers
   * at once: `{across}` is where the divider that runs down stands, and
   * `{down}` where the one that runs across stands, each a percentage.
   *
   * **Both, because the handle moves both**, and a number names one: the
   * handle's `aria-valuenow` is the divider its `aria-orientation` names, and
   * these words are the whole of where it is.
   */
  @words
  @property({ attribute: 'corner-value-label' })
  cornerValueLabel = '{across} across, {down} down'

  /**
   * Which pane starts shut, when `collapsed` is not set.
   */
  @property({ attribute: 'default-collapsed' })
  defaultCollapsed?: 'end' | 'start'

  /**
   * Where the divider starts, when `position` is not set: a percentage, or a
   * length such as `280px`, as `position` takes.
   */
  @property({ attribute: 'default-position', converter: positionConverter('default-position', 50) })
  defaultPosition: number | string = 50

  /**
   * The least the end pane keeps, in the units `min` takes: a percentage, or
   * a CSS length such as `16rem` resolved against the splitter's box. The
   * divider stops that far from the end, whatever `max` allows, so `min` and
   * `end-min` hold a minimum for each pane, as Zag's panels each take
   * `minSize`.
   */
  @property({ attribute: 'end-min' })
  endMin: number | string = 0

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Resize panes'

  /**
   * The divider's name, read by screen readers.
   *
   * An `aria-label` or `aria-labelledby` on the host names the divider too,
   * and wins over this.
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /** Carries a host `aria-label` and `aria-labelledby` to the divider. */
  protected readonly aria = new AriaForwardController(this, {
    label: true,
    target: () => this.partNamed('separator'),
  })

  /**
   * How close the divider can come to the end, in the same units as `min`.
   */
  @property()
  max: number | string = 100

  /**
   * How close the divider can come to the start.
   *
   * A bare number is a percentage, which is what this always took. A CSS length
   * is resolved against the splitter's own box along its axis, so `min="15rem"`
   * means fifteen rem of pane whatever the container is doing.
   *
   * **The length is the one that holds.** A percentage minimum does not: twenty
   * per cent is 280px in a 1400px splitter and 100px in a 500px one, and the
   * number a consumer picked was almost certainly about how much text fits
   * rather than about a ratio. The pane that a percentage protects at desk
   * width is squeezed past reading at half of it.
   *
   * **It does not fight `collapsed`.** Collapse overrides `min` and `max`, as
   * the class docstring says, so a pane can still be shut and reopened. What a
   * minimum forbids is the space between shut and usable: a pane wide enough to
   * be there and too narrow to read is the state nobody wants and every drag
   * passes through.
   */
  @property()
  min: number | string = 0

  /**
   * Either kind of bound as a percentage of the box.
   *
   * Measured rather than cached: a length is only meaningful against the size
   * the splitter is right now, and the drag that asks is already reading layout.
   * Falls back where there is nothing to measure, which is the server and an
   * element that is not displayed, so `aria-valuemin` is a number either way.
   */
  private toPercent(value: number | string, fallback: number): number {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : fallback
    }
    const text = value.trim()
    if (text === '') {
      return fallback
    }
    const bare = Number(text)
    if (Number.isFinite(bare)) {
      return bare
    }
    const length = LENGTH.exec(text)
    if (!length || typeof window === 'undefined') {
      return fallback
    }
    const amount = Number(length[1])
    const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const own = Number.parseFloat(getComputedStyle(this).fontSize) || root
    const pixels = length[2] === 'px' ? amount : amount * (length[2] === 'rem' ? root : own)
    const box = this.getBoundingClientRect()
    const extent = this.vertical ? box.height : box.width
    return extent > 0 ? (pixels / extent) * 100 : fallback
  }

  /** `min` as a percentage, whichever way it was written. */
  private get minPercent(): number {
    return this.toPercent(this.min, 0)
  }

  /** `max` as a percentage, whichever way it was written. */
  private get maxPercent(): number {
    return Math.min(this.toPercent(this.max, 100), 100 - this.toPercent(this.endMin, 0))
  }

  /**
   * Which way the panes are laid out.
   *
   * `horizontal` is side by side with an upright divider between them, and
   * `aria-orientation` on that divider is therefore `vertical`: a separator's
   * orientation is the direction it is *drawn* in, not the axis it moves along,
   * so the two words are opposite each other here on purpose.
   *
   * Unset is horizontal and stays unset, so a reflected default cannot appear on
   * a host whose server output never had it.
   *
   * **`auto` lays the panes out along whichever axis the splitter has room for**,
   * stacking them once its own inline size falls under `STACK_BELOW`. It is a
   * value rather than a default because turning a splitter is not a style
   * change: the drag axis, the arrow keys and `aria-orientation` all turn with
   * it, so a CSS-only version would look stacked and behave side by side, with
   * the keyboard moving the wrong way and the accessibility tree saying
   * something untrue. Everything here reads `vertical` rather than this
   * property, which is what makes one getter enough to turn all three together.
   *
   * **Its own width and not the viewport**: a splitter in a 300px panel of a
   * 1400px window has no room for two panes side by side, and a media query would hand it the
   * desktop branch. A `ResizeObserver` on the host asks the only question that
   * has an honest answer.
   */
  @property({ reflect: true })
  orientation?: 'auto' | 'horizontal' | 'vertical'

  /**
   * Where the divider sits, as a percentage of the whole.
   *
   * Reading gives where it is; writing declares it the consumer's, and
   * `default-position` seeds one this element owns. The same accessor pair
   * `Pagination.page` and the calendar's `month` carry.
   *
   * **Written as a length, such as `280px` or `16rem`, it is the start pane's
   * size**, which the stylesheet lays out as written, between `min` and `max`.
   * Nothing is measured to place it, so it is where it belongs on the first
   * paint and in the server's markup, and it keeps its size as the splitter's
   * own size changes. A percentage is drawn only once the splitter knows its
   * box, so a sidebar of a fixed width written as one is drawn at some other
   * width first and corrected, which a browser counts as a layout shift.
   *
   * Reading always gives a percentage, measured against the box, and 50 where
   * there is no box yet. A drag, a key or a double click settles on a
   * percentage, and `helix-resized` carries one: a consumer keeping a length
   * converts it and writes the length back.
   */
  @property({ converter: positionConverter('position', undefined) })
  get position(): number {
    const shut = this.collapsed
    if (shut) {
      return shut === 'start' ? this.sliver : 100 - this.sliver
    }
    return this.clamp(this.toPercent(this.declared, 50))
  }

  set position(next: number | string) {
    const previous = this.position
    const written = this.declared
    this.positionState = next
    /* Lit compares the percentage read back, and a length can change what is
       drawn without changing it: 280px and 300px both read 50 in a box nobody
       has measured yet, so the second would never be drawn. */
    if (next !== written) {
      this.requestUpdate()
    }
    /* The consumer has spoken, so the drag stops standing in for them. Without
       this the divider flashes back: `showing` falls to the position set before
       the gesture and is drawn there for the frame it takes them to answer the
       announcement, snapping to where the drag started and then jumping to
       where it was dropped. */
    this.reached = undefined
    this.requestUpdate('position', previous)
  }

  /**
   * The pane that keeps its size when the splitter's own size changes. The
   * other pane takes all of the change. Unset, both keep their share.
   */
  @property()
  primary?: 'end' | 'start'

  /** Watches this element's length along its axis while `primary` is set. */
  private lengths: ResizeObserver | undefined

  /**
   * The splitter this one is nested in on the same axis, and the pane of it
   * this one is in, for a row of three or more panes.
   */
  private chain: { by: HelixHeadlessSplitter; side: 'end' | 'start' } | null = null

  /** The length of the splitter this one is chained to, last seen. */
  private chainLength = 0

  /**
   * The pane that keeps its pixels as this splitter's length changes:
   * `primary`, or the far pane of one chained into another, whose divider
   * would otherwise drag this one's along with it.
   */
  private get held(): 'end' | 'start' | undefined {
    return this.primary ?? this.chain?.side
  }

  /** The chained splitter's length along the shared axis, in pixels. */
  private measureChain(): number {
    const box = this.chain?.by.getBoundingClientRect()
    return box ? (this.vertical ? box.height : box.width) : 0
  }

  /** The length along the axis last seen, in pixels. */
  private length = 0

  /**
   * Whether the position or a bound is written as a length, which reads as a
   * different percentage at every length of the splitter.
   */
  private get inLengths(): boolean {
    return [this.declared, this.min, this.max, this.endMin].some(isLength)
  }

  /**
   * Starts or stops watching the length, according to `primary` and to
   * whether anything is written as a length. It holds the primary pane's
   * size in pixels as the length changes, and, where something is written as
   * a length, draws the divider again, so the percentage it announces is the
   * one it is drawn at.
   */
  private watchLength(): void {
    if ((!this.held && !this.inLengths) || typeof ResizeObserver === 'undefined') {
      this.lengths?.disconnect()
      this.lengths = undefined
      this.length = 0
      return
    }
    if (this.lengths) {
      return
    }
    this.lengths = new ResizeObserver(([entry]) => {
      const box = entry?.borderBoxSize?.[0]
      const length =
        (this.vertical
          ? (box?.blockSize ?? entry?.contentRect.height)
          : (box?.inlineSize ?? entry?.contentRect.width)) ?? 0
      const before = this.length
      this.holdPrimary(length)
      if (this.inLengths && length !== before) {
        this.requestUpdate()
      }
    })
    this.lengths.observe(this)
  }

  /**
   * Moves the divider so the primary pane keeps the pixels it had, as the
   * splitter's length goes from the one last seen to `length`. Not while a
   * pane is shut or a drag holds the divider.
   */
  private holdPrimary(length: number): void {
    const before = this.length
    this.length = length
    const held = this.held
    /* A chained splitter holds its far pane only while the outer divider
       moves: where the outer one changed length too, the whole row was
       resized, and every pane keeps its share. */
    if (!this.primary && this.chain) {
      const outer = this.measureChain()
      const outerBefore = this.chainLength
      this.chainLength = outer
      if (outer !== outerBefore) {
        return
      }
    }
    if (!held || before <= 0 || length <= 0 || length === before) {
      return
    }
    if (this.collapsed || this.dragging) {
      return
    }
    /* A start pane written as a length already keeps its pixels: the
       stylesheet lays it out as written, whatever the length of the whole. */
    if (held === 'start' && isLength(this.declared)) {
      return
    }
    const position = this.position
    const kept = ((held === 'start' ? position : 100 - position) / 100) * before
    const share = (kept / length) * 100
    const previous = position
    this.positionState = this.clamp(held === 'start' ? share : 100 - share)
    this.requestUpdate('position', previous)
  }

  /**
   * F6, which moves focus between the panes, as the window splitter pattern
   * allows: from the start pane to the end pane, and from the end pane or the
   * divider to the start pane. Only a pane that holds a control takes focus.
   */
  private readonly handlePaneKeys = (event: KeyboardEvent): void => {
    if (
      event.key !== 'F6' ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.defaultPrevented
    ) {
      return
    }
    const path = event.composedPath()
    const pane = (name: 'end' | 'start'): Element[] =>
      this.renderRoot
        ?.querySelector<HTMLSlotElement>(`slot[name="${name}"]`)
        ?.assignedElements({ flatten: true }) ?? []
    /* The innermost splitter answers: a nested one sits in a pane of this one,
       and its F6 is its own. */
    const inner = path.find((node) => node instanceof HelixHeadlessSplitter)
    if (inner !== this) {
      return
    }
    const fromStart = pane('start').some((one) => path.includes(one))
    const to = pane(fromStart ? 'end' : 'start')
    const first = to.flatMap((one) => [
      ...(one instanceof HTMLElement && one.matches(FOCUSABLE) ? [one] : []),
      ...one.querySelectorAll<HTMLElement>(FOCUSABLE),
    ])[0]
    if (first) {
      event.preventDefault()
      first.focus()
    }
  }

  /**
   * Where a dragged divider snaps, comma separated, as Web Awesome's split
   * panel does: a bare number is a percentage and a length such as `240px` is
   * measured along the splitter, so `snap="25, 50, 75"` or `snap="240px, 50"`.
   * The arrow keys move by `step` and do not snap.
   */
  @property()
  snap = ''

  /**
   * How close a drag has to come to a snap point to land on it, in pixels.
   */
  @property({
    attribute: 'snap-threshold',
    converter: numberConverter('snap-threshold', 12, 'pixels'),
  })
  snapThreshold = 12

  /**
   * How far one arrow key press moves the divider, as a percentage.
   */
  @property({ converter: numberConverter('step', 2) })
  step = 2

  /** The position, whoever set it, and `undefined` until somebody has. */
  private positionState: number | string | undefined = undefined

  /** The position as it was written, by whoever wrote it last. */
  private get declared(): number | string {
    return this.positionState ?? this.defaultPosition
  }

  /**
   * The position as the stylesheet takes it, in `--splitter-position`.
   *
   * A length stays a length, held between `min` and `max` by CSS rather than by
   * a measurement, so the browser places the divider with nothing to correct.
   * Everything else is the percentage `showing` gives: a drag in progress, a
   * shut pane, and a position written as a percentage.
   */
  private get drawn(): string {
    const declared = this.declared
    if (this.reached !== undefined || this.collapsed || !isLength(declared)) {
      return `${this.showing}%`
    }
    const least = `max(0%, ${asCss(this.min, '0%')})`
    const most = `min(100%, ${asCss(this.max, '100%')}, calc(100% - ${asCss(this.endMin, '0%')}))`
    return `clamp(${least}, ${String(declared).trim()}, ${most})`
  }

  /** The collapse, whoever set it, and `undefined` until somebody has. */
  private collapsedState: 'end' | 'none' | 'start' | undefined = undefined

  /**
   * Where the divider was before the gesture that may be about to shut it.
   *
   * A drag writes a position on every pointer move, so by the time it reaches
   * the edge the number it started from is gone. Taken once, on the press, and
   * written back if the gesture ends shut, so the pane opens to where it was
   * rather than to the edge it was dragged against.
   *
   * **A pointer gesture only, because it is the only one that loses it**, and
   * `settle` answers for the rest from `began`: a key and a double click apply
   * nothing before they settle, so where the divider is at the top of that
   * method is where it was. Read once and cleared there, exactly as `began` is,
   * and for the second reason as well as the first. Left standing it measured
   * the next gesture against the last one's press, so a collapse pressed from
   * 20 reopened at the 60 a drag had started from an hour earlier.
   */
  private opened: number | undefined = undefined

  /**
   * Where the divider was when the gesture now under way began.
   *
   * Taken on the press, read once by `settle` and cleared there. `undefined`
   * between gestures and for every discrete path, where nothing has been
   * applied yet and so the position it has *is* the position it began at.
   *
   * Beside `opened` rather than folded into it: that one is `undefined` for a
   * pane that starts shut, which is a different question and a real answer.
   */
  private began: number | undefined = undefined

  /**
   * Where the gesture has moved to, whether or not it was applied. See `move`.
   *
   * `@state`, because the divider is drawn from it while a drag is under way.
   */
  @state()
  private reached: number | undefined = undefined

  /**
   * The position to draw, which is not always the position to report.
   *
   * A controlled splitter applies nothing, so `position` holds still for the
   * whole gesture: drawn from it, the divider stays where it was until the
   * pointer comes up and the consumer answers, jumping to the end rather than
   * following the hand.
   *
   * So a drag draws itself. The number is still not announced until it settles,
   * and the consumer's answer takes over the moment they give one.
   */
  private get showing(): number {
    return this.reached === undefined ? this.position : this.clamp(this.reached)
  }

  /**
   * Whether this divider is being moved right now, by anything.
   *
   * `:hover` is not enough on its own. A drag holds the pointer through capture
   * and a fast one leaves the eight pixel target behind, and a corner moves a
   * divider the pointer is nowhere near: the nested one, while the reader is on
   * the crossing. Both are dividers that are moving and should say so.
   *
   * A `data-` attribute on an element in this shadow root, never on the host.
   */
  @state()
  private dragging = false

  /**
   * Nested splitters that cross this one, and how far along they cross it.
   *
   * Written by the child, not found by the parent: a parent cannot poll for a
   * child that has not upgraded, so the child announces itself once it has. The
   * number is the child's own `position`, which is also its offset along this
   * divider, because the child fills the pane and the pane spans this splitter
   * end to end on the axis the divider runs.
   *
   * Not `@state`, because the array is mutated in place. The channel's `cross`
   * and `uncross` request the update themselves.
   */
  private crossings: Array<{ at: number; by: HelixHeadlessSplitter }> = []

  /** The splitter this one is nested in, once it has found it. */
  private outer: HelixHeadlessSplitter | null = null

  /** The last position announced upward, so an unchanged one costs nothing. */
  private crossedAt: number | undefined = undefined

  /** The two boxes a corner drag is measured against, taken once. */
  private cornerOrigin: {
    by: HelixHeadlessSplitter
    inner: { length: number; start: number }
    outer: { length: number; start: number }
  } | null = null

  /**
   * The host's box, measured once when a drag starts.
   *
   * Measuring per move is a forced layout on every pointer event, in the middle
   * of a gesture whose whole job is to stay ahead of the pointer. Nothing about
   * it moves while the divider does.
   */
  private origin: { length: number; start: number } | null = null

  /**
   * Moves the divider. With `settled` set, it also fires the events for a
   * finished move.
   *
   * Public because a corner on a nested splitter has to drive the one it is
   * nested in, and that is the whole of what it needs: the pair are not
   * otherwise coupled and neither reads the other's state. `settled` is false
   * for each step of a drag and true once, at the end, for the reason a drag
   * announces once: only the position it ends at is a preference.
   */
  moveTo(next: number, settled = false): void {
    /* An unsettled move is a drag in progress, which is what `settled` already
       means, so the nested splitter a corner drives lights up without either of
       them being told about the other's presentation. */
    this.dragging = !settled
    if (settled) {
      this.settle(next)
    } else {
      this.move(next)
    }
  }

  /** The collapsed size, held inside the range a percentage can be. */
  private get sliver(): number {
    return Math.min(100, Math.max(0, this.collapsedSize))
  }

  /**
   * Whether the divider is against an edge with nothing beside it.
   *
   * Geometry, not state. Asking whether the pane is `collapsed` is the wrong
   * question: a divider driven to the edge by a consumer setting `position` is
   * just as flush and would still get a line drawn. What the stylesheet needs
   * to know is whether there is a pane on both sides, which is a fact about
   * where the divider is however it got there.
   *
   * Still not the same question as `collapsed`: a pane shut to a sliver has a
   * boundary worth drawing, and one shut to nothing has the container's own edge
   * there instead.
   */
  private get flush(): boolean {
    return this.sliver === 0 && this.shutAt(this.position) !== undefined
  }

  /**
   * The collapse a settled position amounts to, if any, so a pane dragged shut
   * and a pane shut by a consumer's button are the same state.
   *
   * No separate threshold. Landing on the collapsed size *is* the gesture, and
   * `clamp` puts every overshoot exactly on the bound, so the default of zero
   * latches on any drag that runs off the end.
   */
  private shutAt(position: number): 'end' | 'start' | undefined {
    const size = this.sliver
    if (position <= size && this.canCollapse('start')) {
      return 'start'
    }
    return position >= 100 - size && this.canCollapse('end') ? 'end' : undefined
  }

  /** Whether `collapsible` lets this pane be collapsed. */
  private canCollapse(pane: 'end' | 'start'): boolean {
    const collapsible = this.collapsible ?? 'both'
    return collapsible === 'both' || collapsible === pane
  }

  /** Pulled between the bounds, which are the ends unless a consumer moved them. */
  private clamp(next: number): number {
    const min = Math.max(0, Math.min(100, this.minPercent))
    const max = Math.max(min, Math.min(100, this.maxPercent))
    return Math.min(max, Math.max(min, Number.isFinite(next) ? next : min))
  }

  /**
   * Whether `auto` has resolved to stacked, which only the observer sets.
   */
  @state()
  private stacked = false

  /** Watches this element's own width while `auto` is what it was asked for. */
  private sizes: ResizeObserver | undefined

  /**
   * Starts or stops watching, according to what the axis was asked to be.
   *
   * Called from `firstUpdated` and from `updated`, so a consumer switching to
   * `auto` after mount is observed and one switching away stops being: an
   * observer left running would keep writing `stacked` that nothing reads, and
   * a splitter told `horizontal` has been given its answer already.
   */
  private watchWidth(): void {
    if (this.orientation !== 'auto') {
      this.sizes?.disconnect()
      this.sizes = undefined
      return
    }
    if (this.sizes) {
      return
    }
    this.sizes = new ResizeObserver(([entry]) => {
      const width = entry?.borderBoxSize?.[0]?.inlineSize ?? entry?.contentRect.width ?? 0
      /* Zero while the element is `display: none` or not yet laid out, and a
         zero is not a narrow splitter: taking it would stack every instance
         that starts hidden and never turn it back. */
      if (width > 0) {
        this.stacked = width < STACK_BELOW
      }
    })
    this.sizes.observe(this)
  }

  /**
   * Where a crossing stands in words: this splitter's divider at `own` and the
   * nested one's at `theirs`, as `corner-value-label` puts them.
   */
  private cornerWords(own: number, theirs: number): string {
    const locale = wordsLocale(this)
    const mine = formatPercent(Math.round(own) / 100, locale)
    const nested = formatPercent(Math.round(theirs) / 100, locale)
    return formatWords(this, 'cornerValueLabel', {
      across: this.vertical ? nested : mine,
      down: this.vertical ? mine : nested,
    })
  }

  /**
   * Whether the panes are stacked. Public because a nested splitter compares
   * its axis with the one it is in.
   *
   * The one place the axis is decided, which is why `auto` costs a single line
   * here rather than a pass over seventeen readers: the drag, the arrow keys and
   * `aria-orientation` all ask this and all turn together.
   */
  get vertical(): boolean {
    return this.orientation === 'vertical' || (this.orientation === 'auto' && this.stacked)
  }

  /**
   * Moves the divider under a gesture that is still happening.
   *
   * Not announced per step: `helix-before-resize` is the settling, below. A drag that
   * announced every position would be asking a consumer to record a hundred
   * decisions to keep one.
   *
   * **A drag only, which is the whole of why applying before announcing is
   * right here.** The divider has to follow the hand, and the one number worth
   * a decision is where the hand let go. Nothing discrete calls this: a key and
   * a double click go straight to `settle`, so their announcement comes before
   * their change and refusing one takes the decision, and the corner's arrows
   * already did.
   */
  private move(next: number): void {
    const wanted = this.clamp(next)
    /* Where the gesture has reached, recorded before anything decides whether to
       apply it. A controlled splitter applies nothing, so its `position` is
       whatever the consumer last said, and settling at *that* would announce
       the number it already had: the drag ends where it began and the divider
       never moves. Only the pointer is exposed to it, the keyboard computing
       its next position rather than reading it back. */
    this.reached = wanted
    if (wanted === this.position) {
      return
    }
    const previous = this.position
    this.positionState = wanted
    /* A divider that is moving is a pane that is opening, and a shut one is
       still draggable precisely so it can be. Silent, like the move itself:
       the settling below is what announces either. */
    this.collapsedState = 'none'
    this.requestUpdate('position', previous)
    /* Each step of a drag, for a page that lays something out with the panes
       as they move (Ark's `onResize`). The settling is `helix-resized`'s. */
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  }

  /**
   * Says the arrangement has settled, so a consumer can keep it.
   *
   * Through the audited path, so a consumer who owns `position` is told what was
   * asked for and decides, and one who does not has already had it applied.
   *
   * **A refused resize ends the resize and not the gesture.** `shutAt` reads the
   * position the gesture ended on, so the collapse is computed from a number the
   * consumer may have declined, and the reading this replaces was that the two
   * are therefore one decision: refuse the first and the second cannot stand.
   * That is a reasonable thing to believe about a splitter nobody else owns, and
   * it takes "no" to mean the gesture is over. What it misses is that a consumer
   * who owns the position refuses in order to *take* the decision, not to end
   * it. The sandbox two folders away refuses every `helix-before-resize` from
   * the splitter inside it, re-announces the same move in its own vocabulary and
   * writes the answer back through `position`, which is what makes it the single
   * decision point; returning on its refusal left `panel-collapsed-size` inert
   * there, the shipped `with-a-panel` example measuring a 0px panel against the
   * 36 it asks for. So the collapse is reached either way and is refused, or
   * not, on its own.
   *
   * **Which is honest because the collapse carries its own position.** A shut
   * pane sits at `collapsed-size`, which is where `position` reads it from once
   * `collapsed` is set, and never at the number the resize named: refuse a drag
   * to 100 on a splitter with `collapsed-size="10"`, allow the collapse, and the
   * divider is at 90. Nothing writes the refused number either, `requestChange`
   * applying nothing when it is refused and the collapse below writing the open
   * position back over whatever a drag had already drawn, so a consumer who says
   * no to the position and yes to the collapse gets the pane shut and keeps the
   * number they had to reopen to. The two coincide only where `collapsed-size`
   * is zero, and the states differ even there: a shut pane knows where to open
   * back to and a divider parked at the edge does not.
   *
   * Refusing the collapse alone still leaves the resize, which is the other way
   * round and is coherent: the divider goes where the drag put it and the pane
   * is not declared shut.
   *
   * **The open position is taken here for every door but the pointer's, which
   * is the same split `began` makes and for the same reason.** A drag has
   * overwritten the position on the way to the edge, so it reads it on the
   * press; a key, a double click and `moveTo` apply nothing until the request
   * below, so where the divider is at the top of this method is where it was.
   * Captured on the press alone, the class docstring's promise that a shut pane
   * knows where to open back to held for a drag and for nothing else: measured
   * 17 Sep 2026, `Home` on a splitter resting at 60 shut the start pane and
   * reopened it at 0, the resize above having written the edge and the collapse
   * having nothing to put back. Stale, it was worse than absent, `opened` never
   * being cleared: a press at 60, then a key collapse from 20, reopened at 60.
   *
   * **A gesture that moved nothing announces nothing, and this is the one place
   * that can say so.** A change carrying the position the divider already had
   * rewrites a consumer's stored value from a gesture that moved nothing:
   * harmless where the value round-trips exactly, and not where it does not,
   * which is any consumer storing pixels and dividing by a box. The separator's
   * `pointerup` held that as an early return of its own and was the only door
   * with one. There are five: the separator's pointer and arrows, the corner's
   * pointer and arrows, and a double click through `reset`, and `moveTo` is a
   * sixth a consumer can open. Measured in Chromium 17 Sep 2026 on the built
   * bundle, every door but the guarded one announced a move of zero: a corner
   * press with nothing between announced on both splitters, `Home` on a divider
   * already at its minimum announced, and a double click on one already at its
   * default announced.
   *
   * **Measured against where the gesture began, and not against `position`.**
   * `move` applies as it goes, so by the time a drag settles the position is
   * already the number about to be announced, and comparing those two would
   * silence every drag there is. `began` is the press; a discrete path takes
   * none and compares against the position, which for it is the same thing.
   *
   * **Per divider rather than per gesture, which is the corner's question.** The
   * corner drives two at once, so "moved nothing" cannot mean "neither moved":
   * a drag along one axis moves one of them, and the other would be announcing
   * a number nobody asked to change. Each settles on its own and guards on its
   * own, so the one that moved still announces while the one that did not stays
   * quiet. That is also why the guard cannot live in `handleCornerUp`, which
   * only ever sees the pair.
   *
   * **The collapse counts as movement, because a refusal can leave the two
   * disagreeing.** A consumer who refuses `helix-before-collapse` has a pane at
   * the edge that is not declared shut, and a guard reading the position alone
   * would then never offer the collapse again: `Home` is already at the
   * minimum, so every later press is a move of zero.
   */
  private settle(next: number): void {
    const wanted = this.clamp(next)
    const shut = this.shutAt(wanted)
    /* Cleared before anything can return, or a number left standing measures
       the next gesture against the last one's press. */
    const began = this.began ?? this.position
    this.began = undefined
    /* Where a pane shut by this gesture opens back to, on the same terms and
       cleared for the same reason. A pointer drag has already overwritten the
       position by now, so it took its own reading on the press; every other
       door applies nothing until below, where `began` is that reading. Undefined
       for a pane that was already shut, which is a pane with no open position
       to keep rather than one at the edge. */
    const opened = this.opened ?? (this.collapsed ? undefined : began)
    this.opened = undefined
    if (wanted === began && shut === this.collapsed) {
      return
    }
    /* The answer is deliberately not read, which is the one place in this file
       where that is right: nothing below is conditional on it, because a
       refusal ends this request and not the gesture. See above. */
    requestChange({
      apply: (value) => {
        const previous = this.position
        this.positionState = value
        this.requestUpdate('position', previous)
        /* A drag said each step as it went, and its settling moves nothing
           more. A key, a double click and a corner move here, so they say
           it here, as a range input sends `input` for a key too. */
        if (value !== previous) {
          this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
        }
        this.dispatchEvent(new HelixResizedEvent({ value: String(value) }))
      },
      event: (value) => new HelixBeforeResizeEvent({ value: String(value) }),
      host: this,
      next: wanted,
    })
    if (shut !== this.collapsed) {
      /* Two values from one gesture, so two announcements. `ChangeDetail`
         carries a name for exactly this, and a consumer listening for one of
         them is not made to care about the other. */
      requestChange({
        apply: (value) => {
          const previous = this.collapsed
          // Back to where the gesture started, so opening it again is a return
          // rather than a jump to the edge it was driven against.
          if (value !== '' && opened !== undefined) {
            this.positionState = opened
          }
          this.collapsedState = value === '' ? 'none' : (value as 'end' | 'start')
          this.requestUpdate('collapsed', previous)
          this.dispatchEvent(new HelixCollapseEvent({ value }))
        },
        event: (value) => new HelixBeforeCollapseEvent({ value }),
        host: this,
        next: shut ?? '',
      })
    }
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    /* The main button only: a right press opens a menu, and the drag it began
       had no release to end it. */
    if (event.button !== 0) {
      return
    }
    const separator = event.currentTarget as HTMLElement
    const box = this.getBoundingClientRect()
    this.origin = this.vertical
      ? { length: box.height, start: box.top }
      : { length: box.width, start: box.left }
    /* Captured, so the divider keeps the pointer once it has it: a drag that
       outruns a thin target otherwise ends the moment the pointer leaves it,
       which on a fast gesture is immediately. */
    capturePointer(separator, event.pointerId)
    this.opened = this.collapsed ? undefined : this.position
    // Where this gesture starts from, which is what says whether it moved. See `settle`.
    this.began = this.position
    // Cleared, so a number from the last gesture cannot settle this one.
    this.reached = undefined
    // On the press rather than the first move, so holding it still says so too.
    this.dragging = true
    event.preventDefault()
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const origin = this.origin
    if (!origin || origin.length === 0) {
      return
    }
    const along = this.vertical ? event.clientY : event.clientX
    /* Signed against the writing direction, because a pointer is physical and
       the panes are not: in a right-to-left document the start pane is on the
       right, so dragging right makes it *larger*. */
    const raw = ((along - origin.start) / origin.length) * 100
    const rtl = !this.vertical && isRtl(this)
    this.move(this.snapped(rtl ? 100 - raw : raw, origin.length))
  }

  /** Where a drag at `position` lands once `snap` has had its say. */
  private snapped(position: number, length: number): number {
    if (this.snap === '' || length <= 0) {
      return position
    }
    const points = commaList(this.snap)
      .map((point) => this.toPercent(point, Number.NaN))
      .filter((point) => Number.isFinite(point))
    return snapTo(position, points, (this.snapThreshold / length) * 100)
  }

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.origin) {
      return
    }
    const separator = event.currentTarget as HTMLElement
    if (separator.hasPointerCapture(event.pointerId)) {
      separator.releasePointerCapture(event.pointerId)
    }
    this.origin = null
    this.dragging = false
    /* `reached` is deliberately left standing. It is what the divider is drawn
       from until the consumer answers, and the setter is what clears it.

       A press with no move between has none, and a drag that came back to where
       it started has one equal to where it started: `settle` refuses both, on
       the one rule its docblock carries, and the corner's own release is the
       same line for the same reason. This asked `reached === undefined` here
       instead, which is a narrower question than the one worth asking and was
       the only door that asked it at all. */
    this.settle(this.reached ?? this.position)
  }

  /**
   * The keys a separator answers.
   *
   * One axis, the one the divider actually travels along, plus `Home` and `End`
   * for its bounds. The other two arrows are left alone and the page scrolls
   * under them as it would anywhere else.
   *
   * **Not all four, which is the tempting version.** Taking every arrow would
   * mean `ArrowLeft` moving a horizontal divider up and down: not a reader
   * being helped past a wrong guess, an arrow that does not go the way it
   * points. A reader who guesses wrong is answered better by the corner, where
   * all four are live and each moves the divider it points along, which is the
   * only place in a splitter where a second axis means anything.
   */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      if (!event.repeat) {
        this.toggleCollapse()
      }
      event.preventDefault()
      return
    }
    const toward = this.travel(event.key)
    let next: number
    if (toward !== 0) {
      next = this.position + toward * this.step
    } else if (event.key === 'Home') {
      next = this.minPercent
    } else if (event.key === 'End') {
      next = this.maxPercent
    } else {
      return
    }
    /* **Straight to the settling, and this called `move` first.** `move` applies
       without announcing, which is right for a drag: the divider has to follow
       the hand, and the one decision worth recording is where the hand let go.
       A key is not a drag. There is one discrete step and nothing to draw ahead
       of, so moving first put `preventDefault` after the change it was refusing:
       a reader pressing Home on a splitter whose consumer refuses the resize
       moved the divider to the edge anyway. The corner's own arrow keys already
       go straight here, which is the two halves of one file disagreeing. */
    this.settle(next)
    // Or the arrows scroll the page under the divider being moved.
    event.preventDefault()
  }

  /**
   * Which way a key moves the divider, as a sign on `position`, or `0` for a key
   * that is not along its axis.
   *
   * **The arrow says where the divider goes on screen**, the way the window
   * splitter pattern words it: left moves a side-by-side divider to the left.
   * `position` is the start pane's share, and the start pane is on the right of
   * a right-to-left page, so there the left arrow grows it. It used to shrink
   * it on every page, which on a right-to-left one sent the divider right.
   */
  private travel(key: string): -1 | 0 | 1 {
    if (!this.vertical) {
      return inlineStep(this, key)
    }
    return key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0
  }

  /**
   * Collapses the start pane, or opens whichever pane is collapsed, which is
   * what `Enter` does on the divider.
   *
   * The window splitter pattern's own key, and the one way the keyboard
   * reaches `collapsed` where `min` keeps `Home` short of the edge. Collapse
   * overrides `min` and `max`, as it does for every other way in.
   *
   * Asked through `helix-before-collapse` alone. The pane opens back to the
   * position it was collapsed from, or to `default-position` where that was
   * the edge itself.
   */
  private toggleCollapse(): void {
    const shut = this.collapsed
    const pane = this.collapsible === 'end' ? 'end' : 'start'
    if (!shut && !this.canCollapse(pane)) {
      return
    }
    const opened = shut ? undefined : this.position
    requestChange({
      apply: (value) => {
        const previous = this.collapsed
        if (opened !== undefined) {
          this.positionState = opened
        } else if (this.shutAt(this.clamp(this.toPercent(this.declared, 50)))) {
          this.positionState = this.defaultPosition
        }
        this.collapsedState = value === '' ? 'none' : (value as 'end' | 'start')
        this.requestUpdate('collapsed', previous)
        this.dispatchEvent(new HelixCollapseEvent({ value }))
      },
      event: (value) => new HelixBeforeCollapseEvent({ value }),
      host: this,
      next: shut ? '' : pane,
    })
  }

  /** Puts the divider back where the markup put it. */
  private reset(): void {
    /* `default-position`, never the position captured at first render. Those
       are the same only when nobody owns the position: a consumer who does owns
       what it was on that first frame too, and theirs can be a number they
       cannot compute yet, as the sandbox's is, sizing its panel in pixels with
       no box to divide by until it has rendered once. Home would then be
       "panel closed" and a double click would shut the panel rather than
       restore it.

       Declared rather than remembered, so it is a value a consumer can state
       and change, and it needs no capture at all. */
    const home = this.clamp(this.toPercent(this.defaultPosition, 50))
    // Announced before it is applied, for the reason the key handler records.
    this.settle(home)
    /* A home written as a length goes back to being one where nobody refused
       it, so the pane keeps its size again as the splitter's changes. */
    if (this.positionState === home && isLength(this.defaultPosition)) {
      this.positionState = this.defaultPosition
    }
  }

  private readonly handleDoubleClick = (): void => {
    this.reset()
  }

  /**
   * Both of them, because the corner moves both.
   *
   * Its own handler, because the corner is a sibling of the separator rather
   * than a child of it, for the stacking reason in the stylesheet, so nothing
   * reaches the separator's own double click by bubbling.
   */
  private readonly handleCornerDoubleClick = (event: MouseEvent): void => {
    const crossing = this.crossings[Number((event.currentTarget as HTMLElement).dataset.cross)]
    if (!crossing) {
      return
    }
    this.reset()
    crossing.by.reset()
    this.leaveSeparator(event)
  }

  /**
   * Opens the channel a nested splitter reports through: where it crosses this
   * one, and when it has left. It runs one way, the child telling the parent
   * where it is and the parent drawing the corner and driving them both, so
   * nothing is read back. Kept off the element, so it is no API of it.
   */
  constructor() {
    super()
    channel.set(this, {
      cross: (by, at) => {
        const found = this.crossings.find((crossing) => crossing.by === by)
        if (found) {
          if (found.at === at) {
            return
          }
          found.at = at
        } else {
          this.crossings.push({ at, by })
        }
        this.requestUpdate()
      },
      uncross: (by) => {
        const at = this.crossings.findIndex((crossing) => crossing.by === by)
        if (at === -1) {
          return
        }
        this.crossings.splice(at, 1)
        this.requestUpdate()
      },
    })
  }

  /**
   * Announces this splitter to the one it is nested in, if they cross.
   *
   * Client only. The server has no tree to walk, and a parent that has not
   * upgraded has no `orientation` to compare against, so this waits for
   * `firstUpdated`. That is what the corner is allowed to be: an affordance
   * rather than content, absent from the served markup and appearing at
   * hydration, with two working dividers in the meantime.
   *
   * `parentElement` first, so a splitter does not find itself.
   *
   * **By identity rather than by tag, which is what `closestInstance` exists
   * for.** A selector like `'helix-splitter, helix-headless-splitter'` names a
   * styled tag from a headless package and misses any third tag, which is
   * exactly what subclassing a headless element produces: the lookup returns
   * null, the nested splitter gets no corner, and nothing reports an error.
   *
   * It also crosses shadow boundaries, which `closest` does not: a splitter
   * slotted into another component's shadow root has a `parentNode` chain
   * ending at a `ShadowRoot`, and nesting through a slot is the ordinary case
   * for anything composable.
   */
  private findOuter(): void {
    const outer = closestInstance(this.parentElement, HelixHeadlessSplitter)
    this.chain = null
    if (outer && outer !== this && outer.vertical === this.vertical) {
      /* Parallel dividers never meet, so there is no corner to take hold of,
         and the two are one row of panes: this one holds its far pane while
         the outer divider moves. */
      let node: Element = this
      while (node.parentElement && node.parentElement !== outer) {
        node = node.parentElement
      }
      this.chain = { by: outer, side: node.slot === 'start' ? 'start' : 'end' }
      this.chainLength = this.measureChain()
      return
    }
    if (!outer || outer === this) {
      return
    }
    this.outer = outer
    this.crossedAt = this.position
    channel.get(outer)?.cross(this, this.position)
  }

  private readonly handleCornerDown = (event: PointerEvent): void => {
    /* The main button only, as on the divider. */
    if (event.button !== 0) {
      return
    }
    const handle = event.currentTarget as HTMLElement
    const crossing = this.crossings[Number(handle.dataset.cross)]
    if (!crossing) {
      return
    }
    const mine = this.getBoundingClientRect()
    const theirs = crossing.by.getBoundingClientRect()
    this.cornerOrigin = {
      by: crossing.by,
      inner: crossing.by.vertical
        ? { length: theirs.height, start: theirs.top }
        : { length: theirs.width, start: theirs.left },
      outer: this.vertical
        ? { length: mine.height, start: mine.top }
        : { length: mine.width, start: mine.left },
    }
    capturePointer(handle, event.pointerId)
    this.opened = this.collapsed ? undefined : this.position
    crossing.by.opened = crossing.by.collapsed ? undefined : crossing.by.position
    /* One apiece, because the corner moves two dividers and either of them can
       be the one this gesture leaves where it found it. See `settle`. */
    this.began = this.position
    crossing.by.began = crossing.by.position
    this.reached = undefined
    crossing.by.reached = undefined
    /* Both of them, on the press. The nested one is reachable here because it is
       the same class, and this is the whole of what the corner needs beyond
       `moveTo`: a divider being moved looks like one. */
    this.dragging = true
    crossing.by.dragging = true
    this.leaveSeparator(event)
  }

  /** Both axes at once, each measured against the splitter that owns it. */
  private readonly handleCornerMove = (event: PointerEvent): void => {
    const origin = this.cornerOrigin
    if (!origin) {
      return
    }
    const rtl = isRtl(this)
    const along = (
      box: { length: number; start: number },
      at: number,
      inline: boolean,
    ): number | undefined => {
      if (box.length === 0) {
        return undefined
      }
      const raw = ((at - box.start) / box.length) * 100
      return inline && rtl ? 100 - raw : raw
    }
    const mine = along(origin.outer, this.vertical ? event.clientY : event.clientX, !this.vertical)
    const theirs = along(
      origin.inner,
      origin.by.vertical ? event.clientY : event.clientX,
      !origin.by.vertical,
    )
    if (mine !== undefined) {
      this.moveTo(mine)
    }
    if (theirs !== undefined) {
      origin.by.moveTo(theirs)
    }
    this.leaveSeparator(event)
  }

  private readonly handleCornerUp = (event: PointerEvent): void => {
    const origin = this.cornerOrigin
    if (!origin) {
      return
    }
    const handle = event.currentTarget as HTMLElement
    if (handle.hasPointerCapture(event.pointerId)) {
      handle.releasePointerCapture(event.pointerId)
    }
    this.cornerOrigin = null
    /* Both, unconditionally, and each one silent if it did not move: the corner
       feeds `move` on every step whether or not the pointer traveled along that
       divider's axis, so the one the gesture left alone has a `reached` too,
       equal to the position it already had. What separates them is where each
       began, which only `settle` is holding. */
    this.moveTo(this.reached ?? this.position, true)
    origin.by.moveTo(origin.by.reached ?? origin.by.position, true)
    this.leaveSeparator(event)
  }

  /**
   * The corner takes every arrow, each moving the splitter whose axis it points
   * along, which is the only reading a keyboard can give a handle that moves in
   * two directions.
   */
  private readonly handleCornerKeydown = (event: KeyboardEvent): void => {
    const crossing = this.crossings[Number((event.currentTarget as HTMLElement).dataset.cross)]
    if (!crossing) {
      return
    }
    const inner = crossing.by
    const mine = this.travel(event.key)
    const theirs = inner.travel(event.key)

    if (mine !== 0) {
      this.moveTo(this.position + mine * this.step, true)
    } else if (theirs !== 0) {
      inner.moveTo(inner.position + theirs * inner.step, true)
    } else {
      return
    }
    this.leaveSeparator(event)
  }

  /**
   * Keeps a gesture on the corner to itself.
   *
   * The stop is not redundant with the corner being a sibling of the separator.
   * Should a press on the corner ever reach the separator, the separator calls
   * `setPointerCapture`, which retargets every later pointer event to *it*: the
   * corner's `pointerup` never arrives, its origin is never cleared, and it
   * goes on resizing with no button held. Worse than moving twice.
   *
   * `preventDefault` is needed either way: a drag across a pane would otherwise
   * select the text under it.
   */
  private leaveSeparator(event: Event): void {
    event.stopPropagation()
    event.preventDefault()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // Only on a re-connect. The first pass waits for `firstUpdated`, which is
    // where a parent is guaranteed to have upgraded.
    if (this.hasUpdated) {
      /* The width watch too, and it belongs here for a plainer reason than the
         one above: `disconnectedCallback` drops the observer on every move, so
         a splitter reordered in the DOM would stop watching its own width and
         `auto` would freeze on whatever it last saw. */
      this.watchWidth()
      this.findOuter()
      this.watchLength()
    }
    this.addEventListener('keydown', this.handlePaneKeys)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('keydown', this.handlePaneKeys)
    this.sizes?.disconnect()
    this.sizes = undefined
    this.lengths?.disconnect()
    this.lengths = undefined
    this.length = 0
    this.chain = null
    if (this.outer) {
      channel.get(this.outer)?.uncross(this)
    }
    this.outer = null
    this.crossedAt = undefined
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.watchWidth()
    this.findOuter()
    this.watchLength()
    /* The server wrote its own locale's percentage, which this reader's may
       write differently. */
    this.finishHydration()
  }

  /** Keeps the corner in step while this divider moves under it. */
  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('orientation')) {
      this.watchWidth()
    }
    if (
      ['primary', 'position', 'defaultPosition', 'min', 'max', 'endMin'].some((key) =>
        changed.has(key),
      )
    ) {
      this.watchLength()
    }
    /* The resolved collapse, mirrored for a consumer's own rules: a shut pane
       usually wants its contents to stop being read as well as stop being seen.
       `data-` and not `collapsed`, so a serialized host cannot be re-parsed with
       it declared, which is the trap `value` records. It carries which pane
       rather than a bare boolean, and that is still a state and not a payload:
       two names for the two sides, nothing of the consumer's in it. */
    if (this.collapsed) {
      this.dataset.collapsed = this.collapsed
    } else {
      delete this.dataset.collapsed
    }
    /* The resolved axis, mirrored for the same reason and on the same terms: a
       stylesheet selecting `[orientation="vertical"]` cannot see an `auto` that
       has turned, so the layout would stay side by side while the drag, the keys
       and `aria-orientation` had all gone the other way. That is the lie the
       policy warns a CSS-only version tells, arrived at from the other side.

       Only where `auto` produced it. An explicit `vertical` already carries an
       attribute saying so, and writing a second would put two sources of one
       truth on the host and a flash of the wrong axis before hydration. */
    if (this.orientation === 'auto' && this.stacked) {
      this.dataset.axis = 'vertical'
    } else {
      delete this.dataset.axis
    }
    /* `showing` rather than `position`, so a corner drawn on the splitter above
       follows this divider through a drag instead of catching up at the end. */
    if (this.outer && this.showing !== this.crossedAt) {
      this.crossedAt = this.showing
      channel.get(this.outer)?.cross(this, this.showing)
    }
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* A custom state, which no server markup carries, so the host can say it
       where a `data-` attribute could not. */
    this.toggleState('dragging', this.dragging)
    this.toggleState('collapsed', this.collapsed !== undefined)
    this.toggleState('vertical', this.vertical)
  }

  protected override render(): TemplateResult {
    const position = this.showing
    /* The panes are marked while the divider moves, so the styled tier can take
       them out of the pointer's way.
       A pane holds whatever a consumer put in it, and an `<iframe>` is the case
       that breaks: a cross-origin frame is its own hit-testing world, and a drag
       whose path crosses one can be lost to it. The sandbox is exactly this, a
       sandboxed preview sitting against the panel divider, so the drag that
       makes the panel bigger is the drag that goes straight over it.
       On the panes rather than on the host, which the `dragging` state above
       records as a rule: a `data-` attribute here is one this element owns, and
       one on the host is one a React consumer's server markup never had. */
    /* **A pane shut to nothing is out of reach as well as out of sight.** With
       no width it still held its controls in the tab order: tabbing through a
       phone form reached a toggle in the hidden pane beside it. A pane shut to
       a sliver keeps them, since the sliver is what it shows. */
    const shut = this.flush ? this.shutAt(position) : undefined
    return html`<div
        part="start"
        id="start"
        ?data-dragging=${this.dragging}
        ?inert=${shut === 'start'}
        style="--splitter-position: ${this.drawn}"
      >
        <slot name="start"></slot>
      </div>
      <div
        part="separator"
        role="separator"
        tabindex="0"
        aria-controls="start"
        aria-label=${this.label || this.fallbackLabel}
        aria-orientation=${this.vertical ? 'horizontal' : 'vertical'}
        aria-valuemax=${this.collapsed ? 100 : this.clamp(this.maxPercent)}
        aria-valuemin=${this.collapsed ? 0 : this.clamp(this.minPercent)}
        aria-valuenow=${Math.round(position)}
        aria-valuetext=${
          this.collapsed
            ? this.collapsedLabel
            : this.hydrating
              ? nothing
              : formatPercent(Math.round(position) / 100, wordsLocale(this))
        }
        ?data-dragging=${this.dragging}
        ?data-flush=${this.flush}
        @dblclick=${this.handleDoubleClick}
        @keydown=${this.handleKeydown}
        @pointercancel=${this.handlePointerUp}
        @pointerdown=${this.handlePointerDown}
        @pointermove=${this.handlePointerMove}
        @pointerup=${this.handlePointerUp}
      >
        <slot name="handle"></slot>
      </div>
      <div part="end" ?data-dragging=${this.dragging} ?inert=${shut === 'end'}>
        <slot name="end"></slot>
      </div>
      ${this.crossings.map(
        (crossing, index) => html`<div
          part="corner"
          role="separator"
          tabindex="0"
          aria-label=${this.cornerLabel}
          aria-orientation=${crossing.by.vertical ? 'horizontal' : 'vertical'}
          aria-valuemax="100"
          aria-valuemin="0"
          aria-valuenow=${Math.round(crossing.at)}
          aria-valuetext=${this.cornerWords(position, crossing.at)}
          data-cross=${index}
          style="--splitter-corner-at: ${crossing.at}%; --splitter-position: ${this.drawn}"
          @dblclick=${this.handleCornerDoubleClick}
          @keydown=${this.handleCornerKeydown}
          @pointercancel=${this.handleCornerUp}
          @pointerdown=${this.handleCornerDown}
          @pointermove=${this.handleCornerMove}
          @pointerup=${this.handleCornerUp}
        ></div>`,
      )}`
  }
}
