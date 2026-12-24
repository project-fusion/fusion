import {
  customElement,
  deepActiveElement,
  deepContains,
  focusableElements,
  formatWords,
  HelixElement,
  words,
} from '@fusion.dev/helix-core'
import { html, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { TableBinding, type ToolTable } from '../../data-table/binding.js'

/**
 * @summary A bar that says how many of a Data Table's rows are selected, with what you can do to them and a way to clear them.
 *
 * @description
 * Slot your actions into the bar, such as Archive and Export, and Clear
 * unselects every row.
 *
 * ```html
 * <helix-data-table selectable row-key="id">
 *   <helix-selection-bar slot="selection">
 *     <helix-button>Archive</helix-button>
 *   </helix-selection-bar>
 * </helix-data-table>
 * ```
 *
 * Clear asks the table with `helix-before-select`, as a reader's own choice
 * does.
 *
 * @since 0.238.0
 * @status experimental
 * @category data
 * @aliases Bulk actions, Action bar
 * @use Actions on the rows selected in a Data Table, with how many are selected.
 * @instead toolbar - Controls that stay in place whatever is selected.
 * @anatomy count
 * @anatomy actions
 * @anatomy clear
 * @practice Put Selection Bar in the Data Table's selection slot. - It then takes the toolbar's place while rows are selected.
 * @practice {outside-the-table} Set `for` to the table's id where the bar is written outside the table. - Written inside the table, it finds the table.
 * @documentation https://fusion.dev/design/components/selection-bar
 *
 * @slot - What you can do to the selected rows, such as buttons.
 *
 * @csspart actions - The region that holds the slotted actions.
 * @csspart clear - The button that clears the selection.
 * @csspart count - Says how many rows are selected.
 */
@customElement('helix-headless-selection-bar')
export class HelixHeadlessSelectionBar extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-selection-bar': { clearLabel: 'Auswahl aufheben' } })`.
   */
  static words = 'helix-selection-bar'

  /** The words on the button that clears the selection. */
  @words
  @property({ attribute: 'clear-label' })
  clearLabel = 'Clear'

  /** What the bar says. `{count}` is how many rows are selected. */
  @words
  @property({ attribute: 'count-label' })
  countLabel = '{count} selected'

  /**
   * The id of the `DataTable` whose selection the bar shows, in the same
   * document or shadow root. Left empty, the bar takes the table it is written
   * in.
   */
  @property()
  for = ''

  protected readonly binding = new TableBinding(this)

  /** The bound table, once it is in the tree. */
  get table(): ToolTable | null {
    return this.binding.table
  }

  /** How many rows are selected. */
  get count(): number {
    return this.table?.selected.split(',').filter(Boolean).length ?? 0
  }

  /** Unselects every row, as Clear does. Returns whether the selection changed. */
  clear(): boolean {
    return this.table?.selectRows([]) ?? false
  }

  /** What held focus in the bar as this update began. */
  private held: Element | undefined

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    const active = this.hasUpdated ? deepActiveElement() : null
    this.held = active && deepContains(this, active) ? active : undefined
  }

  /**
   * Moves focus to the table where clearing the selection hid what held it.
   *
   * Clear hides itself, and in the table's `selection` slot the whole bar goes
   * with it. Focus fell to the page's body, and the next Tab started from the
   * top of the page.
   */
  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    const { held, table } = this
    this.held = undefined
    if (!held || !table || this.count > 0 || held.checkVisibility?.() !== false) {
      return
    }
    const stop =
      table.shadowRoot?.querySelector<HTMLElement>('[part~="table"] [tabindex="0"]') ??
      focusableElements(table).find((one) => !deepContains(this, one))
    stop?.focus({ preventScroll: true })
  }

  /* **Clear only while something is selected.** With nothing selected the bar
     offered to clear nothing, "0 selected" beside a Clear that did nothing
     (round 17). */
  protected override render(): TemplateResult {
    return html`<span part="count">${formatWords(this, 'countLabel', { count: this.count })}</span>
      <div part="actions"><slot></slot></div>
      <button part="clear" type="button" ?hidden=${this.count === 0} @click=${() => this.clear()}>${this.clearLabel}</button>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-selection-bar': HelixHeadlessSelectionBar
  }
}
