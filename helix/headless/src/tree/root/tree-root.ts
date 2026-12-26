import {
  AriaForwardController,
  auditName,
  closestInstance,
  commaList,
  customElement,
  deepActiveElement,
  formatWords,
  HelixElement,
  inlineStep,
  isHeldPress,
  keyClaimed,
  LayoutMotionController,
  MixinCollection,
  MixinControllerActive,
  ReorderController,
  requestReorder,
  rowKeyClaimed,
  scrollItemIntoView,
  selectsAll,
  slottedWords,
  Typeahead,
  treeArrow,
  typesCharacter,
  UpgradeController,
  whenHydrated,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { fromGrip } from '../grip.js'
import { HelixHeadlessTreeItem } from '../item/tree-item.js'
import { type CheckableRow, checkedState, checkRows, pressRow } from '../selection.js'

/** Keys the tree handles, per the APG tree pattern. */
const KEYS = new Set([
  'ArrowDown',
  'ArrowUp',
  'ArrowRight',
  'ArrowLeft',
  'Home',
  'End',
  'Enter',
  ' ',
])

/** What one read of the whole tree says. */
interface Survey {
  /** The items that hold others. */
  branches: ReadonlySet<HelixHeadlessTreeItem>
  /** Every item, in the order a reader meets them. */
  items: readonly HelixHeadlessTreeItem[]
  /** The values of the enabled leaves under each branch, at any depth, in order. */
  leaves: ReadonlyMap<HelixHeadlessTreeItem, readonly string[]>
  /** How deep each item sits, from 1. */
  levels: ReadonlyMap<HelixHeadlessTreeItem, number>
}

/**
 * @summary A hierarchy of items, with branches that open and close.
 *
 * @description
 * The tree is a single tab stop, and arrow keys move focus between items, as
 * the tree pattern requires, so Tab moves past a long sidebar in one press. The
 * tree moves the tab stop to the focused item, so the browser's focus order
 * stays intact.
 *
 * Items are found with `instanceof`, never by tag name, so the headless tier
 * does not depend on the styled one.
 *
 * Typing a letter moves to the next visible item whose name starts with it,
 * and `*` opens every branch beside the focused item.
 *
 * `selection-mode="multiple"` draws a check mark on every row and lets a
 * reader check many, as Web Awesome's and Ark UI's checkbox trees do. Checking
 * a branch checks every item under it, and a branch some of whose items are
 * checked is partly checked. Space or a press on the mark checks the focused
 * row, and Enter or a press on a branch's row opens it. `active` then holds the
 * checked values, comma separated, which `values` also gives as a list, and
 * the tree says `aria-multiselectable`.
 *
 * `selection-mode="leaf"` chooses one item at a time and only the items at the
 * ends: a press, Enter or Space on a branch opens or closes it and chooses
 * nothing, as Web Awesome's `leaf` mode does.
 *
 * Keys: Up and Down Arrow move between the items a reader can see; Right
 * Arrow opens a shut branch and then moves into it, and Left Arrow shuts an
 * open one and then moves to its parent, the two swapping on a right-to-left
 * page. Home and End go to the first and the last item, Enter and Space choose
 * or open, and the tree's one tab stop stays on the item last reached. In a
 * tree of check marks, Control+A (Command+A on an Apple keyboard) checks every
 * item or clears them all, and Shift with Up or Down Arrow moves and checks.
 * Shift+Space checks every item from the one last checked to the focused one,
 * and Control+Shift+Home or End checks every item from the focused one to the
 * first or the last, then moves there, as the tree pattern's range keys do.
 *
 * Tab moves from the focused item into its `actions`, and out of the tree
 * after them. A key pressed there is the control's, so the arrows, Enter,
 * Space and typed letters move and choose nothing in the tree.
 *
 * A tree with no name of its own is announced as "Tree", which says nothing
 * about what it holds, so a development build warns once with the kind
 * `missing-name` where neither `label` nor an `aria-label` names it.
 *
 * Removing the item that has focus moves focus to the item after it among its
 * siblings, or the one before, or its parent, so focus stays in the tree.
 *
 * **`reorderable` lets you move items among their siblings.** Alt with Up or
 * Down moves the focused item a place, and Alt with Home or End to the first
 * or the last place among its siblings, as the APG's rearrangeable listbox
 * does. Each row gets a grip at its far end: drag it to move the item, and the
 * tree scrolls near an edge. A click on a grip picks the item up and a click on
 * one of its siblings drops it there, which needs no drag. The arrows move an
 * item picked up that way, Enter or Space drops it, and Escape puts it back.
 * The tree says each step in its `live` region. A drop sends
 * `helix-before-reorder`, which you can refuse, and then `helix-reorder`, whose
 * `keys` hold the siblings in the new order.
 *
 * **Alt with the arrow along the line moves an item into another branch.**
 * Alt with the arrow that opens a branch (Right on a left-to-right page) puts
 * the focused item last inside the item before it, and opens that item; Alt
 * with the other arrow puts it after its parent, a level out. The same
 * `helix-before-reorder` and `helix-reorder` are sent, with `parent` naming
 * the branch it moves into by its key, `''` for the top level, and `keys`
 * holding that branch's items in their new order. The tree says the move with
 * `moved-into-label`.
 *
 * **Items slide to their places.** When you move, add, remove or hide items,
 * each one moves from where it was drawn to where it is now, a branch carrying
 * its rows with it, and an item you add fades in. The tree times it from
 * `--tree-move-duration` and `--tree-move-easing`, which the styled tier sets
 * from the duration and easing tokens. Here neither is set, so nothing moves
 * until you set them. Under reduced motion nothing moves, whatever they say.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @aliases FileTree, Navigation tree
 * @use A hierarchy you open branch by branch, such as the files and folders of a project.
 * @instead drilldown - Nested lists you step into one level at a time, on a narrow screen.
 * @instead accordion - Sections of content that open and close, one level deep.
 * @instead object-inspector - A structured value, such as JSON, shown as a tree.
 * @anatomy item
 * @anatomy toggle
 * @anatomy children
 * @practice {reordering} Move the items yourself in a `reorderable` tree. - The tree moves no element of yours, and focus follows the moved item once you have.
 * @practice Set `active` from your router when the address changes. - The marked item then follows the Back button as well as a press.
 * @documentation https://fusion.dev/design/components/tree
 *
 * @slot - The tree's items.
 *
 * @event {HelixActivateEvent} helix-activate - Fired after the current node changes, so the tree already holds the new one.
 * @event {HelixBeforeActivateEvent} helix-before-activate - Fired before the current node changes, and cancelable. Canceling it is the only way to stop the change.
 * @event {HelixBeforeReorderEvent} helix-before-reorder - Fired when an item is dropped at a new place among its siblings, in a `reorderable` tree, with the siblings' keys in the new order. Cancelable: cancel it to keep the item where it is.
 * @event {HelixBeforeSelectEvent} helix-before-select - Fired when an item is chosen. The item sends it, and you can listen for it on the tree. Cancelable: canceling it changes nothing.
 * @event {HelixReorderEvent} helix-reorder - Fired after `helix-before-reorder` when nobody canceled it. Move your items to the order in `keys`, each an item's `value`, or its words where it has none.
 *
 * @csspart drag-preview - A copy of the row a pointer drags by its grip, which follows the pointer in the top layer until the item is let go, in a `reorderable` tree. Hidden from assistive technology.
 * @csspart empty - Shown when there are no rows to show.
 * @csspart live - A copy of the empty and loading messages, and each step of a move in a `reorderable` tree, in a live region that announces them when they change. Visually hidden in the styled tier.
 * @csspart loading - Shown while the rows load.
 * @csspart tree - The tree container.
 *
 * @cssproperty --tree-move-duration - How long an item takes to slide to its new place, or to fade in. Unset, nothing moves.
 * @cssproperty --tree-move-easing - The curve an item slides and fades in along.
 */
@customElement('helix-headless-tree')
export class HelixHeadlessTree extends MixinCollection(MixinControllerActive(HelixElement)) {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-tree': { droppedLabel: 'Abgelegt' } })`.
   */
  static words = 'helix-tree'

  /**
   * What screen readers hear when a held item is put back, or a move is
   * refused, in a `reorderable` tree.
   */
  @words
  @property({ attribute: 'canceled-label' })
  canceledLabel = 'Canceled'

  /** What screen readers hear when a held item is dropped, in a `reorderable` tree. */
  @words
  @property({ attribute: 'dropped-label' })
  droppedLabel = 'Dropped'

  /**
   * Accessible name for the tree.
   *
   * An `aria-label` or `aria-labelledby` on the host names the tree too, and
   * wins over this.
   *
   * Empty by default, so a page that leaves it empty gives the element no
   * name, and a development build warns.
   */
  @property()
  label = ''

  /**
   * What screen readers hear when an item moves into another branch, in a
   * `reorderable` tree. `{name}` is the item's words, `{parent}` the words of
   * the branch it moved into, or the tree's `label` for the top level,
   * `{position}` its place there, counting from 1, and `{count}` the number of
   * items there.
   */
  @words
  @property({ attribute: 'moved-into-label' })
  movedIntoLabel = '{name} moved into {parent}, position {position} of {count}'

  /**
   * What screen readers hear each time an item moves, in a `reorderable`
   * tree. `{name}` is the item's words, `{position}` its place among its
   * siblings, counting from 1, and `{count}` the number of siblings.
   */
  @words
  @property({ attribute: 'moved-label' })
  movedLabel = '{name} moved to position {position} of {count}'

  /** Carries a host `aria-label` and `aria-labelledby` to the tree. */
  protected readonly aria = new AriaForwardController(this, {
    label: true,
    target: () => this.partNamed('tree'),
  })

  /** The letters typed so far, for moving to an item by its name. */
  private readonly typeahead = new Typeahead()

  /** Sliding each item to its new place when the page moves, adds, removes or hides items. */
  protected readonly motion = new LayoutMotionController(this, {
    items: () => this.items,
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--tree-move-duration'),
        easing: style.getPropertyValue('--tree-move-easing'),
      }
    },
  })

  /**
   * Moving items among their siblings, in a `reorderable` tree. The items are
   * the page's, so a drop asks the page to move them.
   */
  private readonly reorder = new ReorderController(this, {
    axis: 'block',
    box: (key) => this.itemFor(key)?.getBoundingClientRect(),
    current: (event) => this.keyAt(event),
    grip: (event) => {
      const item = this.itemOf(event)
      const element = fromGrip(event) && item?.focusTarget
      return item && element ? { element, key: this.keyOf(item) } : undefined
    },
    item: (event) => this.keyAt(event),
    keys: (key) => this.siblingKeys(key),
    name: (key) => {
      const item = this.itemFor(key)
      return (item && slottedWords(item, [''])) || key
    },
    preview: (key) => this.itemFor(key)?.shadowRoot?.querySelector('[part="row"]'),
    refocus: (key) => this.focusOn(this.itemFor(key)),
  })

  /** The key an item is moved by: its `value`, or its words where it has none. */
  private keyOf(item: HelixHeadlessTreeItem): string {
    return item.value || slottedWords(item, [''])
  }

  /** The item that stands for a key. */
  private itemFor(key: string): HelixHeadlessTreeItem | undefined {
    return this.items.find((item) => this.keyOf(item) === key)
  }

  /** The innermost item an event came from. */
  private itemOf(event: Event): HelixHeadlessTreeItem | undefined {
    const item = closestInstance(event.composedPath()[0] as Element, HelixHeadlessTreeItem)
    return item && this.items.includes(item) ? item : undefined
  }

  /** The key of the innermost item an event came from, unless it is disabled. */
  private keyAt(event: Event): string | undefined {
    const item = this.itemOf(event)
    return item && !item.disabled ? this.keyOf(item) : undefined
  }

  /** An item and the items beside it, under the same parent, in order. */
  private siblingsOf(item: HelixHeadlessTreeItem): HelixHeadlessTreeItem[] {
    return [...(item.parentElement?.children ?? [])].filter(
      (node): node is HelixHeadlessTreeItem =>
        node instanceof HelixHeadlessTreeItem && node.slot === item.slot,
    )
  }

  /**
   * The keys of the items a key's item moves among: its siblings, a disabled
   * one included, which stays where it is while the others move past it.
   */
  private siblingKeys(key: string): string[] {
    const item = this.itemFor(key)
    return item ? this.siblingsOf(item).map((one) => this.keyOf(one)) : []
  }

  /**
   * What a deeper level means: `peer` for no change, `subordinate` for a lower
   * rank, or `heading` for a parent that heads the items under it.
   *
   * All three answers are right, for different trees, which is why this is
   * asked rather than decided. `peer` is a file explorer: every row is the same
   * kind of thing, a name that may hold more names, and the indent alone says
   * where one sits. It is a documentation sidebar too, wherever a group and a
   * page stand at one level: any difference between the two there reads as a
   * fault. `subordinate` is side navigation or a categorization: a
   * section holds pages and a facet holds values, so a step inward is a change
   * of kind and the rows say so. `heading` is a list in titled sections, where
   * the change is at the *parent*: "Installation" is not a lesser page than
   * the pages under it and not a page at all, it is the name of the list, so
   * the branch takes the rail-heading treatment and its children stay at the
   * size every other row is.
   *
   * `subordinate` and `heading` are not the same answer said twice. One keys on
   * depth and quiets the child; the other keys on holding children and relabels
   * the parent, so a top-level leaf beside a branch is untouched by the first
   * and untouched by the second for opposite reasons.
   *
   * On the root rather than the item, because it is a fact about the tree. Set
   * per row it would make a tree writable in which one branch ranks its
   * children and the next does not, and it would have to be repeated on every
   * row to say one thing.
   *
   * Here rather than on the styled tier, because it is not about paint: with
   * every stylesheet deleted it is still true that this tree ranks its depths,
   * that this one heads them, and that a file explorer does neither. The styled
   * tier steps a subordinate row once down the type scale and sets a heading
   * branch as a label, in the muted ink over leaves in the full foreground; a
   * headless consumer reads the attribute and the `--tree-level` each row
   * carries, and draws either however they like.
   *
   * **Optional, with no default**, per the reflected-property rule: a value
   * written here appears in the served markup of every tree anybody renders.
   * The resting state is the absence of the attribute, which is `peer`.
   */
  @property({ reflect: true })
  nesting?: 'heading' | 'peer' | 'subordinate'

  /**
   * What screen readers hear when a click on a grip picks up an item, in a
   * `reorderable` tree. `{name}` is the item's words.
   */
  @words
  @property({ attribute: 'picked-up-label' })
  pickedUpLabel = 'Picked up {name}'

  /**
   * Lets you move items among their siblings, by dragging a grip or with Alt
   * and an arrow. The tree moves no item itself: you move your data on
   * `helix-reorder`.
   */
  @property({ type: Boolean })
  reorderable = false

  /**
   * Whether a reader can check many items, or choose only the items at the
   * ends. Unset, one item is chosen at a time, branches included.
   *
   * Optional, so a tree of one choice writes no attribute onto the host.
   */
  @property({ attribute: 'selection-mode', reflect: true })
  selectionMode?: 'leaf' | 'multiple'

  /**
   * The checked values, as a list, under `selection-mode="multiple"`, and the
   * chosen value alone otherwise. Writing it sets `active`.
   */
  get values(): string[] {
    return this.multiple ? commaList(this.active) : this.active === '' ? [] : [this.active]
  }

  set values(next: string[]) {
    this.active = next.join(',')
  }

  /** Whether many items can be checked. */
  private get multiple(): boolean {
    return this.selectionMode === 'multiple'
  }

  private watcher: MutationObserver | undefined

  /* An item that upgrades after it arrived gets its level and its place. */
  protected readonly upgradeWatch = new UpgradeController(this, () => this.syncItems(), {
    subtree: true,
  })

  /** The item that last had focus, so its removal can hand focus on. */
  private focused: HelixHeadlessTreeItem | undefined

  /** The item last checked or unchecked, where a range Shift+Space checks starts. */
  private anchor: HelixHeadlessTreeItem | undefined

  private readonly handleFocusIn = (event: FocusEvent): void => {
    /* The innermost item on the path, which comes first: a nested item is
       inside every branch above it. */
    this.focused = event
      .composedPath()
      .find((node): node is HelixHeadlessTreeItem => node instanceof HelixHeadlessTreeItem)
  }

  /**
   * Puts focus back in the tree where the item that had it was removed and
   * focus fell to the page: on the item after it among its siblings, or the
   * one before, or its parent. Read from the removal itself, which knows where
   * the item stood.
   */
  private refocus(records: MutationRecord[]): void {
    const gone = this.focused
    if (!gone || this.items.includes(gone)) {
      return
    }
    this.focused = undefined
    const active = deepActiveElement()
    if (active !== null && active !== document.body) {
      return
    }
    const record = records.find((one) =>
      [...one.removedNodes].some((node) => node === gone || node.contains(gone)),
    )
    const near = (
      from: Node | null | undefined,
      forward: boolean,
    ): HelixHeadlessTreeItem | undefined => {
      let node = from ?? null
      while (node) {
        if (node instanceof HelixHeadlessTreeItem && !node.disabled && node.isConnected) {
          return node
        }
        node = forward ? node.nextSibling : node.previousSibling
      }
      return undefined
    }
    const parent = record ? closestInstance(record.target as Element, HelixHeadlessTreeItem) : null
    const next =
      near(record?.nextSibling, true) ??
      near(record?.previousSibling, false) ??
      (parent instanceof HelixHeadlessTreeItem && this.items.includes(parent)
        ? parent
        : undefined) ??
      this.visibleItems.find((item) => !item.disabled)
    this.focusOn(next)
  }

  /**
   * Every item, in the order a reader moving down would meet them.
   *
   * **By identity rather than by tag**, which is the same reason Splitter
   * writes out at `findOuter`: a tag list names one tier's element from the
   * other's package, and misses any third tag, which is exactly what
   * subclassing an item produces. The item then never enters the array a single
   * arrow press rebuilds, so it is silently unreachable from the keyboard.
   *
   * `'*'` and a filter rather than a tag: the walk is one native pass and the
   * `instanceof` is what narrows it, so the labels, icons and whatever a
   * consumer slotted into a row are gone by the time the array exists.
   */
  private get items(): HelixHeadlessTreeItem[] {
    return [...this.querySelectorAll('*')].filter(
      (node): node is HelixHeadlessTreeItem => node instanceof HelixHeadlessTreeItem,
    )
  }

  /** Items a reader can actually reach: not inside a collapsed branch. */
  private get visibleItems(): HelixHeadlessTreeItem[] {
    return this.shownOf(this.items)
  }

  /** The items of a list that no closed branch hides. */
  private shownOf(items: readonly HelixHeadlessTreeItem[]): HelixHeadlessTreeItem[] {
    return items.filter((item) => {
      let parent = item.parentElement
      while (parent && parent !== this) {
        if (parent instanceof HelixHeadlessTreeItem && !parent.open) {
          return false
        }
        parent = parent.parentElement
      }
      return true
    })
  }

  /* Through the mixin, so a consumer can refuse the change. Writing the value
     straight from the event makes `helix-before-activate` an announcement
     nobody can answer.

     **And only if the item's own choice stood.** `helix-before-select` is cancelable
     and the item documents it as refusable; this element is the only thing that
     acts on it, so a refusal nothing read was a veto that did nothing. The rows
     are still synced either way: what a refusal stops is the selection moving,
     not the tree redrawing what it already holds. */
  private readonly handleSelection = (event: Event): void => {
    /* Only a choice made by one of this tree's own items. A menu in a row's
       `end` slot sends `helix-before-select` too, and it bubbles out of the row. */
    const origin = event.target
    if (!(origin instanceof HelixHeadlessTreeItem) || !this.items.includes(origin)) {
      return
    }
    if (!event.defaultPrevented) {
      this.requestActive(
        this.multiple
          ? pressRow(this.rowOf(origin, this.survey()), this.values, this.order).join(',')
          : (event as CustomEvent<{ value: string }>).detail.value,
      )
      this.anchor = origin
    }
    this.syncItems()
  }

  /** Every value in the tree, in the order a reader meets the items. */
  private get order(): string[] {
    return this.items.map((item) => item.value).filter((value) => value !== '')
  }

  /**
   * Reads the tree once: every item in order, how deep each sits, which hold
   * others, and the leaves under each branch.
   *
   * **One pass for everything a sync or a press asks.** Each `items` read
   * walks the whole subtree, and asking it per item made a tree of check marks
   * quadratic: 2,000 items took 1.7 s to open and 1.3 s for each press
   * (December 22, 2026).
   *
   * **An item hydrating what a server sent has not said it is a branch yet**:
   * it learns that from its children on the render after, and nothing then
   * asks the tree again. Read from its own render alone, a folder served with
   * one of its files checked was counted a leaf and drawn unchecked rather
   * than partly checked, once hydrated. So a branch is read from the tree as
   * well as from the item.
   */
  private survey(): Survey {
    const items = this.items
    const around = new Map<HelixHeadlessTreeItem, HelixHeadlessTreeItem | undefined>()
    const levels = new Map<HelixHeadlessTreeItem, number>()
    const branches = new Set<HelixHeadlessTreeItem>()
    const leaves = new Map<HelixHeadlessTreeItem, string[]>()
    for (const item of items) {
      let node = item.parentElement
      while (node && node !== this && !(node instanceof HelixHeadlessTreeItem)) {
        node = node.parentElement
      }
      const parent = node instanceof HelixHeadlessTreeItem ? node : undefined
      around.set(item, parent)
      /* In document order, so the item around this one is here already. */
      levels.set(item, (parent ? (levels.get(parent) ?? 0) : 0) + 1)
      if (item.isBranch) {
        branches.add(item)
      }
      if (parent) {
        branches.add(parent)
      }
    }
    for (const item of items) {
      if (branches.has(item) || item.disabled || item.value === '') {
        continue
      }
      for (let above = around.get(item); above; above = around.get(above)) {
        const held = leaves.get(above)
        if (held) {
          held.push(item.value)
        } else {
          leaves.set(above, [item.value])
        }
      }
    }
    return { branches, items, leaves, levels }
  }

  /** What the multiple selection reads of an item. */
  private rowOf(item: HelixHeadlessTreeItem, { branches, leaves }: Survey): CheckableRow {
    return {
      branch: branches.has(item),
      disabled: item.disabled,
      leaves: leaves.get(item) ?? [],
      value: item.value,
    }
  }

  /**
   * Pushes tree-owned state down: which item is selected, which holds the tab
   * stop, and how deep each one sits.
   *
   * Depth is computed here rather than by each item counting its own ancestors,
   * so an item moved in the tree gets the right indent without knowing it moved.
   */
  private syncItems(): void {
    const tree = this.survey()
    const visible = this.shownOf(tree.items)
    /* Through the mixin, which resolves an exact match and otherwise falls back
       to the first item that is not disabled. */
    const chosen = this.resolveActive(visible)
    /* The keyboard keeps its place: the stop moves only when the row holding it
       is no longer reachable. Bound to the selection instead, a branch opening
       or a child arriving throws the reader back to the selected row from
       wherever they had arrowed to. */
    /* A stop inside a branch that has just closed goes to the nearest row
       still showing above it, which is where a reader who closed the branch
       is. */
    const held =
      visible.find((item) => item.focusable) ??
      this.visibleAncestor(
        tree.items.find((item) => item.focusable),
        visible,
      )
    const stop = held ?? chosen
    /* A branch under `leaf` is not chosen, which is what heading a list
       already means to an item. */
    const heads = this.nesting === 'heading' || this.selectionMode === 'leaf'
    const multiple = this.multiple
    const checked = new Set(this.values)

    /* Each item's place among its siblings, read once per parent. */
    const places = new Map<HelixHeadlessTreeItem, { position: number; size: number }>()
    for (const item of tree.items) {
      if (!places.has(item)) {
        const siblings = this.siblingsOf(item)
        siblings.forEach((one, at) => {
          places.set(one, { position: at + 1, size: siblings.length })
        })
      }
    }

    for (const item of tree.items) {
      const key = this.keyOf(item)
      const place = places.get(item)
      const selected = !multiple && item.value !== '' && item.value === this.active
      const state = multiple ? checkedState(this.rowOf(item, tree), checked) : false
      const focusable = item === stop
      const level = tree.levels.get(item) ?? 1
      /* Not into a row still hydrating what a server sent: see `whenHydrated`.
         `Steps` writes into its children the same way, and here the write is
         load-bearing rather than tidy. A row serves no `aria-level` at all,
         because a server cannot count ancestors it has no tree to walk; landed
         in the hydrating render, the depth is primed as the committed value and
         never written, so the attribute would be missing for the life of the
         page. Waiting for that render lets the one after it write the depth. */
      whenHydrated(item, () => {
        item.selected = selected
        item.checkable = multiple
        item.checked = state
        item.focusable = focusable
        item.level = level
        item.position = place?.position
        item.setSize = place?.size
        item.heads = heads
        /* A disabled item draws no grip, and the others move past it. */
        item.grip = this.reorderable
        item.move = this.reorder.moveOf(key)
      })
    }
  }

  /** The nearest item around `item` that a reader can see, if any. */
  private visibleAncestor(
    item: HelixHeadlessTreeItem | undefined,
    visible: readonly HelixHeadlessTreeItem[],
  ): HelixHeadlessTreeItem | undefined {
    let node = item?.parentElement ?? null
    while (node && node !== this) {
      if (node instanceof HelixHeadlessTreeItem && visible.includes(node)) {
        return node
      }
      node = node.parentElement
    }
    return undefined
  }

  /**
   * Moves to the next visible item whose name starts with the letters typed,
   * or opens every branch beside the focused item on `*`.
   *
   * Returns whether the press was one of those.
   */
  private handleTyping(current: HelixHeadlessTreeItem, event: KeyboardEvent): boolean {
    if (!typesCharacter(event) || keyClaimed(event)) {
      return false
    }
    if (event.key === ' ' && !this.typeahead.typing()) {
      return false
    }
    if (event.key === '*') {
      for (const sibling of this.siblingsOf(current)) {
        if (sibling.isBranch && !sibling.open) {
          sibling.requestOpen(true)
        }
      }
      this.syncItems()
      return true
    }
    const visible = this.visibleItems
    const at = this.typeahead.match(
      event.key,
      visible.map((item) => slottedWords(item, [''])),
      visible.indexOf(current),
    )
    if (at >= 0) {
      this.focusOn(visible[at])
    }
    return true
  }

  /**
   * The keys of a tree of check marks, as the tree pattern gives them:
   * Control+A (Command+A on an Apple keyboard) checks every item, or clears
   * them all where every one is checked, and Shift with Up or Down Arrow moves
   * to the item before or after and checks or unchecks it.
   *
   * Returns whether the press was one of those.
   */
  private handleMultiple(current: HelixHeadlessTreeItem, event: KeyboardEvent): boolean {
    if (selectsAll(event)) {
      const { branches, items } = this.survey()
      const leaves = items
        .filter((item) => !branches.has(item) && !item.disabled && item.value !== '')
        .map((item) => item.value)
      this.requestActive(
        pressRow(
          { branch: true, disabled: false, leaves, value: '' },
          this.values,
          this.order,
        ).join(','),
      )
      this.syncItems()
      return true
    }
    const visible = this.visibleItems
    const at = visible.indexOf(current)
    if (event.shiftKey && event.key === ' ') {
      /* From the item last checked to this one, or this one alone. */
      const from = this.anchor ? visible.indexOf(this.anchor) : -1
      const range = from < 0 ? [current] : visible.slice(Math.min(from, at), Math.max(from, at) + 1)
      this.checkRange(range)
      return true
    }
    if (
      event.shiftKey &&
      (event.ctrlKey || event.metaKey) &&
      (event.key === 'Home' || event.key === 'End')
    ) {
      const range = event.key === 'Home' ? visible.slice(0, at + 1) : visible.slice(at)
      this.checkRange(range)
      this.focusOn(event.key === 'Home' ? range[0] : range.at(-1))
      return true
    }
    if (event.shiftKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const next = visible[at + (event.key === 'ArrowDown' ? 1 : -1)]
      if (next) {
        this.focusOn(next)
        next.select()
      }
      return true
    }
    return false
  }

  /** Checks every item of a range, and keeps the ones already checked. */
  private checkRange(range: HelixHeadlessTreeItem[]): void {
    const tree = this.survey()
    this.requestActive(
      checkRows(
        range.map((item) => this.rowOf(item, tree)),
        this.values,
        this.order,
      ).join(','),
    )
    this.syncItems()
  }

  /**
   * Moves the focused item into another branch, in a `reorderable` tree: last
   * inside the item before it, `toward` the line's end, or after its parent,
   * toward its start. Asks the page, which moves the item, and says where it
   * went or that the move was refused. Returns whether the key moved anything.
   */
  private nest(current: HelixHeadlessTreeItem, toward: number): boolean {
    const siblings = this.siblingsOf(current)
    const from = siblings.indexOf(current)
    const key = this.keyOf(current)
    let into: HelixHeadlessTreeItem | undefined
    let keys: string[]
    if (toward > 0) {
      const before = siblings[from - 1]
      if (!before || before.disabled) {
        return false
      }
      into = before
      const inside = [...before.children].filter(
        (node): node is HelixHeadlessTreeItem => node instanceof HelixHeadlessTreeItem,
      )
      keys = [...inside.map((one) => this.keyOf(one)), key]
    } else {
      const parent = closestInstance(current.parentElement, HelixHeadlessTreeItem)
      if (!(parent instanceof HelixHeadlessTreeItem) || !this.items.includes(parent)) {
        return false
      }
      const above = closestInstance(parent.parentElement, HelixHeadlessTreeItem)
      into =
        above instanceof HelixHeadlessTreeItem && this.items.includes(above) ? above : undefined
      keys = this.siblingsOf(parent).map((one) => this.keyOf(one))
      keys.splice(keys.indexOf(this.keyOf(parent)) + 1, 0, key)
    }
    const to = keys.indexOf(key)
    const stood = requestReorder(this, {
      from,
      key,
      keys,
      kind: 'item',
      parent: into ? this.keyOf(into) : '',
      to,
      value: keys.join(','),
    })
    const name = slottedWords(current, ['']) || key
    this.announced = stood
      ? formatWords(this, 'movedIntoLabel', {
          count: keys.length,
          name,
          parent: into ? slottedWords(into, ['']) || this.keyOf(into) : this.label,
          position: to + 1,
        })
      : this.canceledLabel
    this.requestUpdate()
    if (stood) {
      if (into && !into.open) {
        into.requestOpen(true)
      }
      this.follow(key)
    }
    return true
  }

  /**
   * Gives focus back to a moved item once the page has moved it, where moving
   * it sent focus to the body, as a move among siblings does.
   */
  private follow(key: string): void {
    const lost = (): boolean => {
      const active = deepActiveElement()
      return !active || active === document.body
    }
    if (lost()) {
      this.focusOn(this.itemFor(key))
      return
    }
    const watch = new MutationObserver(() => {
      watch.disconnect()
      if (lost()) {
        this.focusOn(this.itemFor(key))
      }
    })
    watch.observe(this, { childList: true, subtree: true })
  }

  private move(from: HelixHeadlessTreeItem, delta: number): void {
    const visible = this.visibleItems
    const index = visible.indexOf(from)
    const next = visible[Math.min(visible.length - 1, Math.max(0, index + delta))]
    this.focusOn(next)
  }

  private focusOn(item: HelixHeadlessTreeItem | undefined): void {
    if (!item) {
      return
    }
    for (const entry of this.items) {
      entry.focusable = entry === item
    }
    item.focusItem()
    /* And bring it into view, or focus lands below the fold and the tree stays
       where it is.

       Not `scrollIntoView`, which scrolls every scrollable ancestor including
       the page. A reader who pressed Down in a sidebar did not ask the document
       to move. */
    scrollItemIntoView(item, { padding: 4 })
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    /* The innermost item the press came from, which `find` cannot give.
     *
     * `items` is every tree item in document order and a nested one is inside
     * all of its ancestors, so `entry.contains(target)` matches the outermost
     * ancestor first and every key pressed on a nested node moves the root of
     * its branch instead. The shallow cases all look right.
     *
     * `closestInstance` walks up by identity and crosses shadow roots on the
     * way, which is the util that exists for exactly this. `closest('*')` is a
     * no-op: it returns the element it was called on. */
    const current = closestInstance(event.target as Element | null, HelixHeadlessTreeItem)
    if (!current || !this.items.includes(current)) {
      return
    }
    /* A key pressed in a row's actions is the control's: Space on a menu
       button opens the menu, and the arrows move inside it. */
    if (current.fromActions(event) || rowKeyClaimed(event, current)) {
      return
    }
    if (this.multiple && this.handleMultiple(current, event)) {
      event.preventDefault()
      return
    }
    if (this.handleTyping(current, event)) {
      event.preventDefault()
      return
    }
    if (!KEYS.has(event.key)) {
      return
    }
    if (isHeldPress(event)) {
      event.preventDefault()
      return
    }
    this.typeahead.reset()

    /* In and out are along the line, which is where a shut branch's chevron
       points: right on a left-to-right page and left on a right-to-left one,
       so the key that opens a branch is the one its chevron points along. */
    const along = inlineStep(this, event.key)

    if (event.altKey && along !== 0 && this.reorderable) {
      if (!current.disabled && this.nest(current, along)) {
        event.preventDefault()
      }
      return
    }

    /* Space checks the row in a tree of check marks, and leaves a branch open
       or shut: Enter is what opens one there. */
    if (this.multiple && event.key === ' ') {
      current.select()
      this.anchor = current
      event.preventDefault()
      return
    }

    if (event.key === 'ArrowDown') {
      this.move(current, 1)
    } else if (event.key === 'ArrowUp') {
      this.move(current, -1)
    } else if (event.key === 'Home') {
      this.focusOn(this.visibleItems[0])
    } else if (event.key === 'End') {
      this.focusOn(this.visibleItems.at(-1))
    } else if (along !== 0) {
      // Open a closed branch, then step into it. Two presses rather than one
      // that does both, which is what the pattern specifies.
      const arrow = treeArrow(
        { branch: current.isBranch, disabled: current.disabled, open: current.open },
        along,
      )
      if (arrow === 'open' || arrow === 'close') {
        current.requestOpen(arrow === 'open')
        this.syncItems()
      } else if (arrow === 'child') {
        this.move(current, 1)
      } else if (arrow === 'parent') {
        const parent = closestInstance(current.parentElement, HelixHeadlessTreeItem)
        this.focusOn(parent instanceof HelixHeadlessTreeItem ? parent : undefined)
      }
    } else {
      if (current.isBranch) {
        if (current.choosable) {
          current.select()
        }
        current.toggleOpen()
        this.syncItems()
      } else {
        /* `activate`, not `select`. Announcing the choice and stopping there
           leaves a tree used as navigation walkable with the arrows and never
           enterable: the pointer has a link under it and the keyboard has
           nothing. */
        current.activate()
      }
    }

    event.preventDefault()
  }

  /**
   * A branch opened or closed, whoever did it.
   *
   * Listening for the item's own `toggle` rather than calling `syncItems` from
   * each keyboard path: that misses the pointer, and collapsing a branch by
   * clicking its row then left the tree's one tab stop on a row inside the
   * subtree just hidden, so Tab passed over the tree. It also covers a
   * consumer setting `open` directly.
   *
   * **In capture**, because `toggle` does not bubble, which is the platform's
   * shape for it. The `helix-before-*` pair this listened for does not bubble
   * either, and is sent before the branch has moved.
   */
  private readonly handleBranch = (): void => {
    this.syncItems()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('helix-before-select', this.handleSelection)
    this.addEventListener('toggle', this.handleBranch, true)
    this.addEventListener('keydown', this.handleKeydown)
    this.addEventListener('focusin', this.handleFocusIn)
    /* Nested items arrive on a *branch's* slot, not on this element's, so the
       root's `slotchange` never fires for them: without this, a subtree
       rendered after first paint gets no `level`, no `selected` and no
       `focusable`, and sits at the wrong indent with no way into it. A
       framework filling a branch on demand is exactly that case. */
    this.watcher = new MutationObserver((records) => {
      this.syncItems()
      this.refocus(records)
    })
    this.watcher.observe(this, { childList: true, subtree: true })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('helix-before-select', this.handleSelection)
    this.removeEventListener('toggle', this.handleBranch, true)
    this.removeEventListener('keydown', this.handleKeydown)
    this.removeEventListener('focusin', this.handleFocusIn)
    this.watcher?.disconnect()
    this.watcher = undefined
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.syncItems()
    /* A tree has no built-in name, so one the page did not name is unnamed.
       Development builds only. */
    auditName(
      this,
      () => null,
      'tree',
      () => this.label !== '',
    )
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (
      changed.has('active') ||
      changed.has('nesting') ||
      changed.has('selectionMode') ||
      this.reorderable ||
      changed.has('reorderable')
    ) {
      this.syncItems()
    }
  }

  protected override render(): TemplateResult {
    return html`<div
      part="tree"
      role="tree"
      aria-busy=${this.loading ? 'true' : nothing}
      aria-multiselectable=${this.multiple ? 'true' : nothing}
      aria-label=${this.label || nothing}
    >
      <slot
        @slotchange=${(event: Event) => {
          this.countRows(event)
          this.syncItems()
        }}
      ></slot>
      ${this.renderStatus(this.hasRows)}
    </div>${this.renderLive(this.hasRows)}${this.reorder.drawDragPreview()}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-tree': HelixHeadlessTree
  }
}
