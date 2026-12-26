import {
  customElement,
  focusItemOf,
  HelixElement,
  KeyboardNavigationController,
  type NavigableItem,
  numberConverter,
  onUnlessFalse,
  whenHydrated,
} from '@fusion.dev/helix-core'
import { html, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { HelixHeadlessAccordionItem } from '../item/accordion-item.js'

/**
 * An item as the keyboard controller moves through it.
 *
 * **`contains` is the item itself and not `Node.contains`, and that is the
 * reason this is an adapter rather than the item implementing the interface.**
 * The controller asks each item whether the press came from inside it, and an
 * accordion item holds its content as well as its trigger: a text field in an
 * open section is inside the item, so `Node.contains` would hand its arrow
 * keys to the accordion and the caret would stop moving. A press on the
 * trigger is retargeted to the item at the accordion's boundary, so the item
 * being the target is exactly "the press came from a trigger".
 *
 * Arriving chooses nothing, since a trigger is not a choice. A disabled item
 * is skipped, its trigger being a disabled button that cannot take focus.
 */
const navigable = (item: HelixHeadlessAccordionItem): NavigableItem =>
  focusItemOf(item, {
    disabled: item.disabled,
    focus: () => item.focusTrigger(),
    owns: (node) => node === item,
  })

/**
 * @summary A group of collapsible sections.
 *
 * @description
 * Holds the mode. Each item coordinates itself: when you click an item, it
 * finds the nearest accordion, reads the mode, and closes the other items.
 *
 * The accordion does not listen for items opening. `helix-before-open` does not
 * bubble and is not composed, because overlays nest and an inner overlay's
 * events must stay separate from the outer one's.
 *
 * Items are found when they are clicked, so there is no registry to keep up to
 * date. An item added after render coordinates on its first click. Items are
 * matched with `instanceof HelixHeadlessAccordionItem`, so the headless tier
 * does not depend on the styled tier's tag names.
 *
 * Keys, on a trigger: Up and Down Arrow move to the previous and the next
 * trigger, and so do Left and Right, wrapping at the ends; Home and End go to
 * the first and the last. Enter and Space open and close the section. Disabled
 * sections are passed over. Under `single` the open section's trigger is
 * `aria-disabled`, because a press cannot close it.
 *
 * Each trigger is a button with `aria-expanded` and `aria-controls`, inside a
 * heading, level 3 unless `heading-level` says otherwise, so the sections are
 * in a screen reader's list of headings. An open section is a region named by
 * its trigger.
 *
 * Find in page searches the closed sections too, and opens the one it matches
 * in. `hidden-until-found="false"` turns that off.
 *
 * @since 0.1.0
 * @status stable
 * @category layout
 * @aliases Collapse, Expander group
 * @use Sections that you open and close in place, such as questions and answers on a help page.
 * @instead tabs - A few sections that you switch between from a row of names.
 * @instead drawer - Details that slide in over the page from an edge.
 * @instead card - Content that stays open on a surface of its own.
 * @anatomy item
 * @anatomy trigger
 * @anatomy chevron
 * @anatomy content
 * @practice Set `heading-level` to the level that fits the page's outline. - The sections join the page's headings, at level 3 unless it is set.
 * @practice {events} Listen for the toggle event on each section. - It does not bubble to the accordion.
 * @documentation https://fusion.dev/design/components/accordion
 *
 * @slot - The accordion's items.
 */
@customElement('helix-headless-accordion')
export class HelixHeadlessAccordion extends HelixElement {
  /**
   * The level of the heading around each trigger, from 1 to 6.
   *
   * Unset is 3. An item's own `heading-level` wins over this.
   */
  @property({ attribute: 'heading-level', converter: numberConverter('heading-level', undefined) })
  headingLevel?: number

  /**
   * Whether find in page searches every closed section, and opens the one it
   * matches in.
   *
   * On by default, as in React Aria's disclosure. Write
   * `hidden-until-found="false"` to turn it off for every section; an item's
   * own `hidden-until-found` wins for that item.
   */
  @property({ attribute: 'hidden-until-found', converter: onUnlessFalse })
  hiddenUntilFound = true

  /**
   * How many sections may be open at once.
   *
   * Absent is `multiple`, so nothing closes unexpectedly and the default costs
   * no attribute on the host. `single` keeps exactly one open and refuses to
   * close the last; `single-collapsible` keeps at most one and lets it close.
   *
   * Held however a section opens: a press, `open` set from a script,
   * `toggleOpen()`, or `default-open` in the markup. Opening one closes the
   * others, and on first render only the first section written open stays
   * open. Under `single` the first section opens when none is written open.
   *
   * A union rather than a mode plus a `collapsible` boolean, which would make
   * `collapsible` alongside `multiple` expressible and meaningless.
   */
  @property({ reflect: true })
  mode?: 'single' | 'single-collapsible'

  /** The accordion's own items, in the order they are written. Browser only. */
  get items(): HelixHeadlessAccordionItem[] {
    return [...this.children].filter(
      (child): child is HelixHeadlessAccordionItem => child instanceof HelixHeadlessAccordionItem,
    )
  }

  /* Arrow keys, Home and End between the triggers, wrapping. Same controller
     as the tabs and the toggle group: `origin: 'focus'` because the press says
     which item it came from, and `selects` off because arriving on a trigger
     opens nothing. Both axes, by the controller's own argument, where the
     hand-written copy this replaces answered only up and down. */
  protected readonly keys = new KeyboardNavigationController(this, {
    items: () => this.items.map(navigable),
    origin: 'focus',
    selects: () => false,
  })

  /**
   * Holds the mode over the sections as written, and passes the heading level
   * down. A section opened later closes its peers itself.
   */
  private settle(): void {
    const items = this.items
    for (const item of items) {
      whenHydrated(item, () => {
        item.groupHeadingLevel = this.headingLevel
        item.groupHiddenUntilFound = this.hiddenUntilFound
        item.groupMode = this.mode
      })
    }
    if (this.mode === undefined) {
      return
    }
    const open = items.filter((item) => item.open)
    for (const extra of open.slice(1)) {
      whenHydrated(extra, () => {
        extra.open = false
      })
    }
    const first = items[0]
    if (this.mode === 'single' && open.length === 0 && first) {
      whenHydrated(first, () => {
        first.open = true
      })
    }
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.settle()
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (
      this.hasUpdated &&
      (changed.has('mode') || changed.has('headingLevel') || changed.has('hiddenUntilFound'))
    ) {
      this.settle()
    }
  }

  protected override render(): TemplateResult {
    return html`<slot @slotchange=${() => this.settle()}></slot>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-accordion': HelixHeadlessAccordion
  }
}
