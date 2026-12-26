import { deepContains } from '../focusable-elements/focusable-elements.js'

/** What takes focus by its own kind, or by a `tabindex` a page gave it. */
const NATIVE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable]:not([contenteditable="false"]), [tabindex]'

/** An editable region with no `tabindex`, a stop whose `tabIndex` browsers give as -1. */
const EDITABLE = '[contenteditable]:not([contenteditable="false"], [tabindex])'

/** How a search reads the elements it passes. */
export interface TabStopOptions {
  /**
   * Counts what a composite holds out of the tab order with `tabindex="-1"`,
   * as a grid holds the controls in its cells. Only in the tree the search
   * starts in: inside a component, `-1` is the component's own business.
   */
  held?: boolean
}

interface Search extends TabStopOptions {
  /** Counts stops that are not drawn, which a caller holding them wants too. */
  undrawn?: boolean
}

/** Whether the element has a box the reader can see, which focus needs. */
const isDrawn = (element: HTMLElement): boolean =>
  element.getClientRects().length > 0 &&
  element.checkVisibility?.({ visibilityProperty: true }) !== false

const isRadio = (element: Element): element is HTMLInputElement =>
  element.localName === 'input' && (element as HTMLInputElement).type === 'radio'

/** Whether two native radios are in one group, which Tab takes as one stop. */
const sameGroup = (one: Element, other: Element): boolean =>
  isRadio(one) &&
  isRadio(other) &&
  one.name !== '' &&
  one.name === other.name &&
  one.form === other.form &&
  one.getRootNode() === other.getRootNode()

/** Whether a native radio gives its group's stop to the one that is checked. */
const yieldsToChecked = (element: Element): boolean =>
  isRadio(element) &&
  !element.checked &&
  [
    ...(element.getRootNode() as ParentNode).querySelectorAll<HTMLInputElement>(
      'input[type="radio"]',
    ),
  ].some((one) => one.checked && sameGroup(one, element))

/** Whether Tab stops at the element, by its own kind and `tabindex`. */
const isStop = (element: HTMLElement, held: boolean): boolean =>
  (element.matches(EDITABLE) ||
    /* A link in editable text is text. */
    (element.tabIndex >= 0 && !(element.localName === 'a' && element.isContentEditable)) ||
    (held && element.hasAttribute('tabindex'))) &&
  !(element as HTMLButtonElement).disabled &&
  !element.matches(':disabled') &&
  !yieldsToChecked(element)

/** An element the search came to: a stop, or one it passed over with all it holds. */
interface Step {
  /** How far down the composed tree, so a slot's elements count as in its box. */
  depth: number
  element: HTMLElement
  kind: 'over' | 'stop' | 'through'
}

/**
 * The composed tree under `node`, in the order Tab goes through it: a host's
 * shadow root in place of its children, and a slot's assigned elements in place
 * of its fallback. Lazy, so asking for the first stop reads no further.
 */
function* walk(node: Element, search: Search, tree: Node | undefined, depth = 0): Generator<Step> {
  const element = node as HTMLElement
  const root = element.shadowRoot
  const out = element.hasAttribute('tabindex') && element.tabIndex < 0
  const held = tree !== undefined && out && element.getRootNode() === tree
  /* Tab passes over all of a component whose host is out of the order, as a
     grid's controls are until their cell is entered. */
  if (element.hidden || element.inert || (root && out && !held)) {
    yield { depth, element, kind: 'over' }
    return
  }
  const stop =
    !root?.delegatesFocus &&
    !(root && held) &&
    isStop(element, held) &&
    (search.undrawn || isDrawn(element))
  yield { depth, element, kind: stop ? 'stop' : 'through' }
  const assigned = node instanceof HTMLSlotElement ? node.assignedElements() : []
  let within = false
  for (const child of assigned.length > 0 ? assigned : (root ?? node).children) {
    for (const step of walk(child, search, tree, depth + 1)) {
      within ||= step.kind === 'stop'
      yield step
    }
  }
  /* A held component with no control inside takes focus on its host. */
  if (root && held && !within && (search.undrawn || isDrawn(element))) {
    yield { depth, element, kind: 'stop' }
  }
}

function* stopsIn(root: Element, search: Search = {}): Generator<HTMLElement> {
  for (const { element, kind } of walk(
    root,
    search,
    search.held ? root.getRootNode() : undefined,
  )) {
    if (kind === 'stop') {
      yield element
    }
  }
}

/**
 * Every element in `root` that Tab stops at, `root` itself included, in the
 * order Tab reaches them, through shadow roots and slots.
 *
 * **The one search for what the keyboard reaches.** A query on the page finds
 * a component only if it delegates focus, and most fields keep their stops in
 * a shadow root and delegate none: Select, Switch, Date Input. Whatever asks
 * for the first control, the last, or the next asks here, or through
 * `controlsIn`, `firstControl`, `tabStopsAround` and `takesFocus` below.
 *
 * A host that delegates its focus is passed through to what it delegates to.
 * Anything `hidden`, `inert`, disabled or not drawn is left out, and a group of
 * native radios counts its checked one.
 */
export const tabStops = (root: Element, options: TabStopOptions = {}): HTMLElement[] => [
  ...stopsIn(root, options),
]

/** The tab stops among some elements and inside them, in order. */
export const controlsIn = (
  elements: Iterable<Element>,
  options: TabStopOptions = {},
): HTMLElement[] => [...elements].flatMap((one) => tabStops(one, options))

/** The first tab stop among some elements and inside them. */
export const firstTabStop = (
  elements: Iterable<Element>,
  options: TabStopOptions = {},
): HTMLElement | undefined => {
  for (const one of elements) {
    for (const stop of stopsIn(one, options)) {
      return stop
    }
  }
  return undefined
}

/** The element of `tree` that a stop is, or is inside the shadow root of. */
const inTree = (stop: HTMLElement, tree: Node): HTMLElement => {
  let one = stop
  for (let root = one.getRootNode(); root !== tree && 'host' in root; root = one.getRootNode()) {
    one = root.host as HTMLElement
  }
  return one
}

/**
 * What to focus to start at the first control among some elements: the stop,
 * or the component it is in where the component says where focus goes, by
 * delegating it or by a `focus()` of its own. A composer starts in its text
 * and not on the button before it.
 */
export const firstControl = (
  elements: Iterable<Element>,
  options: TabStopOptions = {},
): HTMLElement | undefined => {
  const all = [...elements]
  const stop = firstTabStop(all, options)
  const tree = all[0]?.getRootNode()
  if (!stop || !tree) {
    return undefined
  }
  const host = inTree(stop, tree)
  return host.shadowRoot?.delegatesFocus || host.focus !== HTMLElement.prototype.focus ? host : stop
}

/** The tab stops in `root`, by where they are from a node in it. */
export interface TabStopsAround {
  after: HTMLElement[]
  before: HTMLElement[]
  /** The node itself, where it is a stop, and the stops drawn inside it, a slot's too. */
  inside: HTMLElement[]
}

/**
 * The tab stops before, inside and after `node` in the order Tab reaches them,
 * or `undefined` where `node` is not in `root`. The node need not be a stop
 * itself. From a native radio, the others in its group are left out, since Tab
 * leaves the group.
 */
export const tabStopsAround = (root: Element, node: Element): TabStopsAround | undefined => {
  const found: TabStopsAround = { after: [], before: [], inside: [] }
  let side: keyof TabStopsAround = 'before'
  let at = 0
  for (const { depth, element, kind } of walk(root, {}, undefined)) {
    if (
      side === 'before' &&
      (element === node || (kind === 'over' && deepContains(element, node)))
    ) {
      side = 'inside'
      at = depth
    } else if (side === 'inside' && depth <= at) {
      side = 'after'
    }
    if (kind === 'stop' && (element === node || !sameGroup(element, node))) {
      found[side].push(element)
    }
  }
  return side === 'before' ? undefined : found
}

/**
 * Whether an element is a control as the page it is written in sees it: a
 * native one, one with a `tabindex`, or a component with a tab stop in its
 * shadow root. Drawn or not, since a caller that holds controls out of the tab
 * order has to hold the ones that show later too.
 */
export const takesFocus = (element: Element): element is HTMLElement => {
  if (element.matches(NATIVE)) {
    return true
  }
  const root = element.shadowRoot
  if (!root || root.delegatesFocus) {
    return root !== null
  }
  return [...root.children].some((one) => !stopsIn(one, { undrawn: true }).next().done)
}

/**
 * Settles once the components in `root` that have not rendered yet have, or is
 * `undefined` where there are none. A component has no control inside before
 * its first render, so a search made then passes over it.
 */
export const untilRendered = (root: Element): Promise<unknown> | undefined => {
  const waiting = [
    ...root.querySelectorAll<
      HTMLElement & Partial<{ hasUpdated: boolean; updateComplete: Promise<unknown> }>
    >('*'),
  ].flatMap((one) => (one.hasUpdated === false && one.updateComplete ? [one.updateComplete] : []))
  return waiting.length > 0 ? Promise.all(waiting) : undefined
}
