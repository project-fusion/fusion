import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { CHART_PLOT } from '../../controllers/chart-pointer-controller/chart-pointer-controller.js'
import type { HelixElement } from '../../helix-element/helix-element.js'
import { words } from '../../words/words.js'

// biome-ignore lint/suspicious/noExplicitAny: mixin constructors are variadic by nature
type Constructor<T> = new (...args: any[]) => T

/** A chart that reads a table or data, and knows whether it has looked yet. */
interface ChartHost extends HelixElement {
  /** Whether the readings have been looked for, which a server never does. */
  readonly readingsKnown: boolean
  /** The chart's name, which the plot keeps while it has nothing to draw. */
  readonly named: string
  /** The reading shown, by its place, or -1 for none. */
  readonly pointer: { readonly at: number }
}

/**
 * The public surface `MixinChartStatus` adds.
 *
 * Declared apart from the class for the reason `MixinChartSourceInterface`
 * gives: TypeScript cannot emit declarations for an anonymous class with
 * protected members.
 */
export declare class MixinChartStatusInterface {
  /**
   * The words shown in place of the drawing when the table has no readings,
   * and the fallback of the `empty` slot.
   */
  emptyText: string
  /**
   * The words shown in place of the drawing when the readings did not load,
   * such as "The visits did not load". Empty, the default, shows nothing.
   */
  errorText: string
  /**
   * Whether the readings are still on their way. The chart shows
   * `loading-text` in place of an empty drawing until it has readings.
   */
  loading: boolean
  /**
   * The words shown in place of the drawing while `loading` is set and there
   * are no readings yet, and the fallback of the `loading` slot.
   */
  loadingText: string
  /**
   * What stands in the plot while there is nothing to draw: the `error` line,
   * the `loading` line, the `empty` line, or nothing while the table cannot be
   * read yet.
   */
  protected renderStatus(): TemplateResult | typeof nothing
  /**
   * The plot while there is nothing to draw: a group named as the chart is,
   * holding `renderStatus`.
   */
  protected renderEmpty(): TemplateResult
  /**
   * The row of labels a chart with readings draws under its plot, kept empty
   * while there is nothing to draw, so the chart is one height before and
   * after its readings arrive.
   */
  protected renderLabelsKept(): TemplateResult
}

/**
 * What a chart shows in place of its drawing when it has no readings: words
 * while they load, and words when the table it reads has none.
 *
 * **And words when they did not load.** `error-text` stands in the plot in
 * place of the other two while it is set, in the danger ink with its mark, and
 * the `error` slot takes markup after the words, such as a button that tries
 * again. The words stay: with the slot in their place, a page following the
 * documented example showed a button and no reason for it. `Table`, `List`,
 * and `Listbox` take the same property and slot.
 *
 * **A blank box said neither.** A chart pointed at an empty table drew its
 * plot at full height with nothing in it, which reads as a chart that failed,
 * and one waiting for a request drew the same. `Table` and `Data Table` take
 * the same pair, `empty-text` and `loading-text` with `empty` and `loading`
 * slots for markup, such as a link to add the first reading.
 *
 * **Nothing at all while the readings cannot be looked for**, which is a
 * server render and the hydrating one after it: there is no document to
 * resolve `for` in and `data` is drawn on the client only, so "No readings"
 * there would be a claim about readings nobody has looked at. `Heatmap` keeps
 * the same rule for its own `empty-text`.
 *
 * **The plot keeps the chart's name while it has nothing to draw**, as a
 * group around the words, so the chart is still found by its name.
 *
 * **Four custom states follow:** `active` while a reading is shown, under the
 * pointer or the keys, with its tooltip open; `empty` while the empty words
 * stand in the plot; `loading` while the loading words do; and `error` while
 * the error words do.
 *
 * Applied by every chart family that reads a table. The slots,
 * parts and states are documented on each of them, a class-level tag on a
 * mixin reaching no manifest.
 */
export const MixinChartStatus = <T extends Constructor<ChartHost>>(
  Base: T,
): T & Constructor<MixinChartStatusInterface> => {
  class ChartStatusElement extends Base {
    /**
     * The key the empty and loading words are registered under: the host's
     * own, which each chart names with its styled tag, `static words =
     * 'helix-line-chart'`. A host with none reads its tag name.
     */
    static words = ''

    /**
     * The words shown in place of the drawing when the table has no readings,
     * and the fallback of the `empty` slot.
     */
    @words
    @property({ attribute: 'empty-text' })
    emptyText = 'No readings'

    /**
     * The words shown in place of the drawing when the readings did not load,
     * such as "The visits did not load". Empty, the default, shows nothing.
     *
     * While it is set and the chart has no readings to draw, the `error` line
     * stands in the plot in place of the empty and loading words, followed by
     * your own content in the `error` slot, such as a button that tries again,
     * and the chart takes the `error` state. Clear it once you try again. Announced as
     * it appears, being news you act on.
     */
    @property({ attribute: 'error-text' })
    errorText = ''

    /**
     * Whether the readings are still on their way. The chart shows
     * `loading-text` in place of an empty drawing until it has readings.
     *
     * Reflected, so a stylesheet can treat the chart while it waits. A chart
     * that already has readings keeps drawing them, so a refresh does not
     * blank it.
     */
    @property({ reflect: true, type: Boolean })
    loading = false

    /**
     * The words shown in place of the drawing while `loading` is set and
     * there are no readings yet, and the fallback of the `loading` slot.
     */
    @words
    @property({ attribute: 'loading-text' })
    loadingText = 'Loading readings'

    /**
     * What stands in the plot while there is nothing to draw: the `error`
     * line, the `loading` line, the `empty` line, or nothing while the table
     * cannot be read yet.
     *
     * The error comes first, on the server too, being a fact the page gave
     * the chart and no claim about readings nobody has looked at.
     *
     * `dir="auto"`, so words in a right-to-left script read their own way in
     * a plot that holds itself left to right, as Scatter Chart's does.
     */
    protected renderStatus(): TemplateResult | typeof nothing {
      if (this.errorText) {
        return html`<p dir="auto" part="error" role="alert">${this.errorText}<slot name="error"></slot></p>`
      }
      if (this.loading) {
        return html`<p dir="auto" part="loading"><slot name="loading">${this.loadingText}</slot></p>`
      }
      return this.readingsKnown
        ? html`<p dir="auto" part="empty"><slot name="empty">${this.emptyText}</slot></p>`
        : nothing
    }

    /**
     * The plot while there is nothing to draw: a group named as the chart is,
     * holding `renderStatus`. Not focusable, there being no reading to walk.
     */
    protected renderEmpty(): TemplateResult {
      const named = this.named
      return html`<div
        aria-label=${named || nothing}
        id=${CHART_PLOT}
        part="plot"
        role=${named ? 'group' : nothing}
      >${this.renderStatus()}</div>`
    }

    /**
     * The `labels` row, holding one hidden label so it is a label's line tall.
     *
     * **Kept so the chart does not grow when its readings come.** A chart
     * that loads or has none drew its plot alone, and the labels row and the
     * gap above it arrived with the readings: Line, Bar and Area stood 174
     * pixels tall while loading or empty and 196 once drawn, so the page
     * under them moved 22 pixels when the data came. A chart whose labels sit
     * beside the plot, such as a horizontal Bar Chart, does not call it.
     */
    protected renderLabelsKept(): TemplateResult {
      return html`<div aria-hidden="true" part="labels"><span part="label" style="visibility: hidden">&nbsp;</span></div>`
    }

    /** Records what the plot shows as the `active`, `empty`, `loading` and `error` states. */
    protected override updated(changed: PropertyValues): void {
      super.updated(changed)
      const root = this.renderRoot
      this.toggleState('active', this.pointer.at >= 0)
      this.toggleState('empty', root.querySelector('[part="empty"]') !== null)
      this.toggleState('loading', root.querySelector('[part="loading"]') !== null)
      this.toggleState('error', root.querySelector('[part="error"]') !== null)
    }
  }

  return ChartStatusElement as unknown as T & Constructor<MixinChartStatusInterface>
}
