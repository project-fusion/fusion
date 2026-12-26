import {
  auditEntry,
  customElement,
  formatWords,
  HelixElement,
  PopoverController,
  requestValue,
  type Series,
  type SheetController,
  SourceController,
  seriesIndex,
  ToolbarController,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { isHidden, namesIn, toggledNames } from '../hidden-series.js'
import { drawMoreList, fitEntries, type ListedEntry } from '../overflow.js'
import '../../button/index.js'
import '../../checkbox/index.js'

/**
 * @summary A list of the series in a chart, each name beside the color it is drawn in.
 *
 * @description
 * Renders a legend as a list, separate from any chart, so any chart can use
 * one.
 *
 * `entries` sets how the table is read:
 *
 * - `series`: one entry per data column, named by the header row.
 * - `categories`: one entry per body row.
 * - `measures`: drops the first data column.
 * - `groups`: one entry per value of the `group-by` column.
 *
 * The table is resolved on the client. There is no server pass.
 *
 * **`toggles` makes each entry a button that hides its series.** Every chart
 * reading the same table draws without a hidden series and fits its scale to
 * the rest, and the series keeps its color. The button says whether its
 * series is shown with `aria-pressed`. The buttons are a `toolbar`, named
 * as the list is, and one tab stop: the arrow keys move between them, Home
 * and End go to the first and the last, and a typed letter goes to the next
 * name starting with it.
 * `hidden-series` holds the hidden names,
 * so a page can start with some hidden or read which are. Two legends on one
 * table show the same hidden series: the list written last wins, and the
 * other legend takes it for its own entries.
 *
 * **`overflow="more"` keeps a legend of many entries to its lines.** The
 * entries that fit in `lines` lines show, measured as the legend's width
 * changes, and a "+N more" button after them opens every entry in one panel:
 * a field that narrows them by name, and under `toggles` a checkbox for each,
 * with Show All and Hide All. Under `entries="groups"` each row there says how
 * many rows of the table its group holds. The panel floats in the top layer,
 * against the button, and closes on Escape or a press outside it. Absent,
 * the entries wrap onto as many lines as they need, as they always have. Set
 * it where a chart can have more than about a dozen series or groups, so the
 * legend never covers the chart.
 *
 * **A sheet on a phone.** With `@fusion.dev/helix/legend/sheet` imported and
 * `presentation` set to `sheet`, the panel opens from the bottom of the
 * window over a scrim, with a grip at its top that a finger drags down to
 * close, as Menu's sheet does. `auto` opens a sheet where the window is
 * narrower than 640 pixels with a coarse pointer, and as a popover elsewhere.
 *
 * @since 0.1.0
 * @status stable
 * @category charts
 * @aliases Series Key
 * @use The names and colors of a chart's series, under or beside the chart.
 * @use Buttons that hide and show each series of the charts that read one table.
 * @anatomy entry
 * @anatomy name
 * @practice Set `for` to the table the chart reads. - The legend takes its entries from that table, so the two always match.
 * @practice {categories} Set `entries="categories"` for a donut chart, and `entries="measures"` for a scatter chart. - A donut's slices are the table's rows, and a scatter's first data column is measured across.
 * @practice Set `entries="groups"` and the chart's `group-by` for a chart that colors by a column of text. - Spatial Treemap and Spatial Scatter Chart color each group, and the legend lists the groups in the same order.
 * @documentation https://fusion.dev/design/components/legend
 *
 * @event {Event} change - Fired once a toggle has hidden or shown a series.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired before a toggle hides or shows a series, with the `hidden-series` it would leave. Cancelable.
 *
 * @csspart backdrop - With the sheet imported and `presentation` set to `sheet` or `auto`, the box that covers the page behind an open sheet. A press on it closes the panel.
 * @csspart entry - One name and its swatch. Draw the swatch with
 * `::part(entry)::before` in your stylesheet. The entry holds its series color
 * as `--chart-series`, and this tier ships no CSS.
 * @csspart entry-hidden - An entry whose series is hidden. Set alongside `entry`.
 * @csspart grip - With the sheet imported, the bar at the top of an open sheet that a finger drags down. Hidden from screen readers, and hidden while the panel opens as a popover.
 * @csspart list - The list of entries, a `toolbar` under `toggles`.
 * @csspart more - With `overflow="more"`, the "+N more" button after the entries that fit, which opens `more-panel`. Hidden while every entry fits.
 * @csspart more-checkbox - Under `toggles`, the `Checkbox` that shows or hides an entry's series. Its own parts are forwarded as `more-checkbox-box`, `more-checkbox-control`, `more-checkbox-field`, `more-checkbox-label`, `more-checkbox-mark` and `more-checkbox-mark-checked`.
 * @csspart more-checkbox-box - The box drawn for an entry's checkbox.
 * @csspart more-checkbox-control - The native input inside an entry's checkbox.
 * @csspart more-checkbox-field - The row inside an entry's checkbox.
 * @csspart more-checkbox-label - The label beside an entry's box.
 * @csspart more-checkbox-mark - The check mark on an entry's box.
 * @csspart more-checkbox-mark-checked - Added to `more-checkbox-mark` while the entry's series shows.
 * @csspart more-count - Under `toggles`, how many entries are shown of how many there are.
 * @csspart more-entries - The list of entries in the panel.
 * @csspart more-entry - One entry in the panel. Carries `data-series`, its palette slot.
 * @csspart more-entry-count - Under `entries="groups"`, how many rows the entry's group holds.
 * @csspart more-entry-hidden - Added to `more-entry` while its series is hidden.
 * @csspart more-find - The field that narrows the panel's entries by name.
 * @csspart more-footer - Under `toggles`, the row holding Show All and Hide All.
 * @csspart more-header - The panel's top line, holding `more-title` and `more-count`.
 * @csspart more-hide-all - The `Button` that hides every series.
 * @csspart more-hide-all-button - The native button inside `more-hide-all`.
 * @csspart more-item - The list item that holds `more`, last in `list`.
 * @csspart more-name - An entry's name in the panel.
 * @csspart more-none - What the panel says where nothing matches the field.
 * @csspart more-panel - The panel `more` opens, a dialog in the top layer holding every entry.
 * @csspart more-show-all - The `Button` that shows every series.
 * @csspart more-show-all-button - The native button inside `more-show-all`.
 * @csspart more-swatch - The mark in the entry's color, before its name in the panel.
 * @csspart more-title - The panel's heading: the legend's name.
 * @csspart name - One series name.
 * @csspart toggle - The button around a name under `toggles`, which hides or shows its series.
 *
 * @cssproperty --legend-drag-progress - How far a drag, and the glide after it, has taken a sheet toward the bottom edge, from `0` to `1` at its own height. Written on the backdrop only while the host has `:state(dragging)`.
 * @cssproperty --legend-release-duration - The longest a released sheet takes to go, or to go back to rest. Unset, it lands at once.
 * @cssproperty --legend-release-easing - The curve a released sheet goes back to rest along, with the speed it was let go carried in.
 *
 * @cssstate dragging - From the moment a finger starts dragging a sheet until its release has come to rest.
 * @cssstate sheet - The panel opened as a sheet, from the moment it opens until it next opens, so a closing sheet leaves as one.
 */
@customElement('helix-headless-legend')
export class HelixHeadlessLegend extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-legend': { showAllLabel: 'Alle zeigen' } })`.
   */
  static words = 'helix-legend'

  /**
   * How the entries are read from the table: `series`, `categories`, or
   * `measures`.
   *
   * Absent is `series`, one entry per data column. `categories` reads one entry
   * per body row instead, for a donut, whose slices are the rows.
   *
   * **`measures` is `series` without the first column, and it is for a
   * scatter.** That chart reads its first numeric column as the measure
   * *across*, so its first plotted series is the table's second and everything
   * a legend beside it named was one color out: the across column wearing the
   * color of the first series drawn, and each real series wearing the next
   * one's. The across gets no entry rather than a shifted one, because it is an
   * axis and a scatter already writes its name at the end of the scale under
   * the plot.
   *
   * **`groups` reads one entry per group of `group-by`**, for a chart that
   * colors its marks by a column of text, as Spatial Treemap and Spatial
   * Scatter Chart do. The groups come in the order each one's first row comes,
   * which is the order those charts take their colors in.
   *
   * A legend cannot ask the chart which of these it is, `for` naming the table
   * they share and not each other, so the consumer says it. That is the same
   * shape `categories` already has.
   */
  @property({ reflect: true })
  entries?: 'categories' | 'groups' | 'measures' | 'series'

  /** The panel's heading where the legend has no `label` and its table no caption. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Legend'

  /** The field that narrows the panel `more` opens, and its placeholder. */
  @words
  @property({ attribute: 'find-label' })
  findLabel = 'Find'

  /**
   * The id of the table to take the names from, or of a chart that draws from
   * `data`, whose series it then names and hides.
   *
   * Names a table in the same tree, so a legend inside another component's
   * shadow root reads a table in that root rather than one in the document.
   *
   * **In React this arrives as a property and not as an attribute**, the way
   * `Tooltip.for` does, so it does not reflect and nothing styles on it.
   */
  @property()
  for = ''

  /**
   * The column of text whose values are the entries under `entries="groups"`,
   * by its heading: the same column the chart's own `group-by` names.
   */
  @property({ attribute: 'group-by' })
  groupBy = ''

  /**
   * The series hidden on the table, by name, separated by commas: what
   * `toggles` hides and shows.
   *
   * Set it to start with series hidden. Every chart reading the same table
   * draws without them. Commas only, because a column's heading may hold a
   * space. For a ring the names are the rows. An array of names set on the
   * property works too, as React sets `hiddenSeries={['Direct']}`; a toggle
   * writes the list back as a string.
   */
  @property({ attribute: 'hidden-series' })
  hiddenSeries: string | readonly string[] = ''

  /** The Hide All button's words, under `toggles`. */
  @words
  @property({ attribute: 'hide-all-label' })
  hideAllLabel = 'Hide All'

  /**
   * The name of the list, which a screen reader announces before its entries.
   *
   * Absent names the list after the table's caption, so a page with several
   * charts has a legend list for each that says which chart it keys.
   */
  @property()
  label = ''

  /** How many lines a legend with `overflow="more"` keeps to. One entry is a line in a legend beside a chart. */
  @property({ type: Number })
  lines = 1

  /** The "+N more" button's words, where `{count}` is how many entries it holds. */
  @words
  @property({ attribute: 'more-label' })
  moreLabel = '+{count} more'

  /** What the panel says where nothing matches its field. */
  @words
  @property({ attribute: 'none-label' })
  noneLabel = 'Nothing matches'

  /**
   * What the legend does with more entries than fit: `wrap` them onto as
   * many lines as they need, or keep to `lines` lines and put the rest
   * behind a "+N more" button with `more`. Absent is `wrap`.
   *
   * Reflected, because the styled tier keeps a `more` legend to its lines.
   */
  @property({ reflect: true })
  overflow?: 'more' | 'wrap'

  /**
   * How the panel "+N more" opens: `popover`, against the button, or
   * `sheet`, from the bottom of the window over a scrim. `auto` opens a sheet
   * where the window is narrower than 640 pixels with a coarse pointer.
   *
   * `sheet` and `auto` need `@fusion.dev/helix/legend/sheet` (or
   * `@fusion.dev/helix-headless/legend/sheet`) imported. Without that import
   * the panel opens as a popover, and a development build says so once.
   */
  @property()
  presentation: 'auto' | 'popover' | 'sheet' = 'popover'

  /** The Show All button's words, under `toggles`. */
  @words
  @property({ attribute: 'show-all-label' })
  showAllLabel = 'Show All'

  /** How many entries are shown, under `toggles`: `{shown}` of `{total}`. */
  @words
  @property({ attribute: 'shown-label' })
  shownLabel = '{shown} of {total} shown'

  /**
   * Makes each entry a button that hides or shows its series in every chart
   * reading the same table.
   *
   * Absent, the legend only displays, which is what it did before this
   * existed. Reflected, because the styled tier draws a button differently
   * from a plain entry.
   */
  @property({ reflect: true, type: Boolean })
  toggles = false

  /** How many entries fit in `lines` lines, measured, or `undefined` before the first measure or while they wrap. */
  @state()
  protected fits: number | undefined

  /** Whether the panel `more` opens is open. */
  @state()
  protected listOpen = false

  /**
   * The sheet `legend/sheet` gives this legend, which `presentation` turns
   * on. Declared and never initialized, so an initializer here does not
   * overwrite the one the entry's class initializer set.
   */
  declare private sheeter: SheetController | undefined

  /** Whether the panel opened as a sheet, which holds until it next opens. */
  private get sheeted(): boolean {
    return this.sheeter?.active ?? false
  }

  /** What the panel's field holds. */
  @state()
  protected query = ''

  /** The width the entries were last fitted at, so a change of height alone does not fit them again. */
  private fittedAt = -1

  /** The names the entries were last fitted for. */
  private fittedFor = ''

  /** Fits the entries again as the legend's width changes. */
  private resizer: ResizeObserver | undefined

  /** The panel `more` opens, in the top layer against the button. */
  protected readonly panel = new PopoverController(this, {
    anchor: () => this.partNamed('more'),
    boundary: () => [this.partNamed('more-panel'), this.partNamed('more')],
    flip: true,
    offset: 6,
    onDismiss: () => this.closeList(),
    open: () => this.listOpen,
    padding: 8,
    /* Not against the button while it is a sheet, which its stylesheet pins
       to the bottom edge. */
    place: () => !this.sheeted,
    placement: () => 'bottom-start',
    surface: () => this.partNamed('more-panel'),
  })

  /* One controller rather than the resolve-and-watch each chart would write
     out for itself, which drifts into two names for the same lookup. */
  protected readonly source = new SourceController(this, { charts: true })

  /** The name a series is kept by, whether the list gives its key or its heading. */
  protected readonly idOf = (name: string): string => this.source.idOf(name)

  /**
   * The toggles as one tab stop: the arrow keys, Home, End and typed letters
   * move among them, so a legend of twelve series is one tab stop, as a
   * toolbar of toggle buttons is. Both axes, the entries wrapping onto more
   * lines. Nothing without `toggles`, where there is nothing to press.
   */
  protected readonly keys = new ToolbarController(this, {
    arrows: () => 'both',
    /* Only the entries showing, and "+N more" where it shows: a hidden entry
       is in the panel, not on the line. */
    members: () =>
      this.toggles
        ? [...(this.partNamed('list')?.children ?? [])].filter(
            (child) => !(child as HTMLElement).hidden,
          )
        : [],
    own: true,
    watch: () => this.renderRoot,
    words: (button) => button.textContent?.trim() ?? '',
  })

  /** The table this legend last wrote its `hidden-series` to, so leaving undoes it. */
  private wroteTo: Element | null = null

  /** Whether this update writes `hidden-series` to the table, decided before the render. */
  private writes = false

  /**
   * Decides who holds the hidden series for this update: this legend, or the
   * table.
   *
   * **This legend, where its own `hidden-series` moved**, by a press, by the
   * page, or by its first value, and where it has a list the table it now
   * reads has not had from it yet. **The table otherwise**, which is a second
   * legend on the same table having hidden something: this one takes the
   * table's list for its own entries and writes nothing back.
   *
   * Writing back on every update is what hung a page with two legends whose
   * lists differed: each write asks every reader of the table to update,
   * which included the other legend, which wrote its own list back. Now the
   * last list written wins and the other legend shows it, as two switches on
   * one lamp do.
   */
  protected override willUpdate(changed: PropertyValues<this>): void {
    /* **An open panel that stops being drawn closes**, so a sheet does not
       hold the page still behind nothing: `overflow` changed while it was
       open leaves no "+N more" to close it from. */
    if (this.listOpen && this.overflow !== 'more') {
      this.closeList()
    }
    if (changed.has('for')) {
      this.source.watch()
    }
    const table = this.source.element
    const asked =
      changed.has('hiddenSeries') &&
      !(changed.get('hiddenSeries') === undefined && namesIn(this.hiddenSeries).length === 0)
    this.writes =
      asked || (table !== null && table !== this.wroteTo && namesIn(this.hiddenSeries).length > 0)
    if (!this.writes && table !== null) {
      this.follow()
    }
  }

  /**
   * Takes the table's hidden series as this legend's own, for its entries.
   *
   * A name hidden on the table that is not one of this legend's entries stays
   * out of its list: a legend of the rows and one of the columns share a
   * table, and each keeps a list of its own.
   */
  private follow(): void {
    const hidden = this.source.hidden
    const now = namesIn(this.hiddenSeries)
    const next = this.names().filter((name) => hidden.has(this.idOf(name)))
    const same =
      next.length === now.length &&
      next.every((name) => now.some((one) => this.idOf(one) === this.idOf(name)))
    if (!same) {
      this.hiddenSeries = next.join(', ')
    }
  }

  /**
   * Hands `hidden-series` to the table, where every chart reading it finds
   * it.
   *
   * After the update rather than before, because a server has no table and a
   * hydrating render must draw what the server drew: the charts follow a frame
   * after the legend, which is when they draw at all. Only this legend's own
   * entries are written, so a series another legend hid among other names
   * stays hidden.
   */
  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed)
    if (this.writes) {
      this.writes = false
      this.wroteTo = this.source.hide(namesIn(this.hiddenSeries), this.names()) ?? this.wroteTo
    }
    this.fit()
    /* Recorded here, from what `legend/sheet` decided as the panel opened. */
    this.toggleState('sheet', this.sheeted)
    this.toggleState('dragging', this.sheeter?.dragging ?? false)
    if (this.presentation !== 'popover' && !this.sheeter) {
      auditEntry(
        this,
        'presentation',
        'legend/sheet',
        'its panel opens as a popover',
        () => this.presentation !== 'popover' && !this.sheeter,
      )
    }
  }

  /**
   * Fits the entries to `lines` lines, where `overflow` is `more`, as the
   * width, the entries or the lines change.
   *
   * Measured after the render, which draws every entry the first time and
   * the last fitted count after; `fitEntries` leaves the line as it
   * decides, so the render it asks for changes nothing on the page.
   */
  private fit(): void {
    const list = this.partNamed('list')
    const more = this.partNamed('more-item')
    if (this.overflow !== 'more' || !list || !more || !this.isConnected) {
      if (this.fits !== undefined) {
        this.fits = undefined
      }
      this.fittedAt = -1
      return
    }
    const width = list.getBoundingClientRect().width
    const names = `${this.lines}\u0000${this.names().join('\u0000')}`
    if (width === this.fittedAt && names === this.fittedFor && this.fits !== undefined) {
      return
    }
    const entries = [...list.children].filter(
      (child): child is HTMLElement => child !== more && child instanceof HTMLElement,
    )
    const fits = fitEntries(entries, more, this.lines)
    this.fittedAt = width
    this.fittedFor = names
    if (fits !== this.fits) {
      this.fits = fits
    }
  }

  /** Opens the panel or closes it, from "+N more". */
  protected toggleList(): void {
    if (this.listOpen) {
      this.closeList()
      return
    }
    this.listOpen = true
    /* Into the field, where a reader of sixty entries starts. */
    void this.updateComplete.then(() =>
      this.partNamed('more-panel')
        ?.querySelector<HTMLInputElement>('input[type="search"]')
        ?.focus(),
    )
  }

  /** Closes the panel, emptying its field, and gives focus back to "+N more" where it was inside. */
  protected closeList(): void {
    if (!this.listOpen) {
      return
    }
    const inside = this.partNamed('more-panel')?.contains(this.shadowRoot?.activeElement ?? null)
    this.listOpen = false
    this.query = ''
    if (inside) {
      this.partNamed('more')?.focus()
    }
  }

  /**
   * How many rows each entry stands for, under `entries="groups"`, where a
   * group is that many rows of the table. Nothing for series or categories,
   * whose entries are columns and slices rather than counts.
   */
  protected counts(): Map<string, number> | undefined {
    if (this.entries !== 'groups' || !this.groupBy) {
      return undefined
    }
    const counts = new Map<string, number>()
    for (const row of this.source.rows) {
      const group = row.cells.find((cell) => cell.name === this.groupBy)?.text ?? ''
      counts.set(group, (counts.get(group) ?? 0) + 1)
    }
    return counts
  }

  /** Sets the hidden series from the panel, asking first, as a toggle does. */
  private hideFromList(hidden: readonly string[]): void {
    requestValue(this, hidden.join(', '), (value) => {
      this.hiddenSeries = value
    })
  }

  override connectedCallback(): void {
    super.connectedCallback()
    if (typeof ResizeObserver === 'function') {
      this.resizer = new ResizeObserver(() => this.fit())
      this.resizer.observe(this)
    }
  }

  override disconnectedCallback(): void {
    this.resizer?.disconnect()
    this.resizer = undefined
    /* A legend that leaves takes its hidden series with it, so a chart is not
       left drawing without a series nobody can show again. */
    if (this.wroteTo !== null) {
      this.source.hide([], this.names())
      this.wroteTo = null
    }
    super.disconnectedCallback()
  }

  /**
   * Hides the series of this name, or shows it again, asking first.
   *
   * `helix-before-change` carries the `hidden-series` the press would leave,
   * and a listener that refuses it keeps the chart as it is. `change` follows
   * once the series is hidden or shown.
   */
  protected toggle(name: string): void {
    requestValue(this, toggledNames(this.hiddenSeries, name, this.idOf), (value) => {
      this.hiddenSeries = value
    })
  }

  /**
   * The names, in the order the chart will draw them.
   *
   * `protected` rather than private because the styled tier has to match a
   * per-series treatment against them, the way `BarChart` matches `outlined` and
   * `subtle` against the headings its table gives. A legend keys a chart, so the
   * two answer the same question about the same series, and the tier that paints
   * cannot do that without knowing which entry is which.
   */
  protected names(): string[] {
    const series: Series[] = this.source.series
    if (this.entries === 'categories') {
      return series[0]?.points.map((point) => point.label) ?? []
    }
    if (this.entries === 'groups') {
      return this.groups()
    }
    /* `slice(1)` and not an offset on the index below, so the swatch colors
       stay one to one with the palette slots the scatter draws its points in:
       its first plotted series is this list's first entry either way. */
    return (this.entries === 'measures' ? series.slice(1) : series).map((one) => one.name)
  }

  /**
   * Each value of the `group-by` column, once, in the order its first row
   * comes: the order Spatial Treemap and Spatial Scatter Chart number their
   * groups in, and so the palette slot each is drawn in.
   */
  private groups(): string[] {
    if (!this.groupBy) {
      return []
    }
    const groups: string[] = []
    for (const row of this.source.rows) {
      const group = row.cells.find((cell) => cell.name === this.groupBy)?.text ?? ''
      if (!groups.includes(group)) {
        groups.push(group)
      }
    }
    return groups
  }

  protected override render(): TemplateResult {
    /* The index rather than the color, because a color is a token and the
       headless tier holds none. The styled tier maps one to the other.
     *
     * `seriesIndex`, which is the charts' own, rather than a wrap written out
     * here. The comment over it in `core` records what a second copy costs:
     * when the palette went from eight to twenty-four one of five copies was
     * missed, and a legend naming a ninth series beside a chart painting it in
     * the first color is the one failure this component exists to prevent. This
     * was the sixth copy. */
    const source = this.source.element
    const named =
      this.label ||
      (source && 'named' in source
        ? String(source.named)
        : source?.querySelector('caption')?.textContent?.trim())
    const names = this.names()
    /* **Toggles are a toolbar**, the role that says the arrows move among
       its buttons; a list of pressed buttons said nothing of the one tab
       stop. Its items then carry no role of their own. */
    const toolbar = this.toggles
    const more = this.overflow === 'more'
    const fits = more ? (this.fits ?? names.length) : names.length
    return html`<ul
        aria-label=${named || nothing}
        part="list"
        role=${toolbar ? 'toolbar' : 'list'}
      >
        ${names.map((name, index) => {
          const off = isHidden(this.hiddenSeries, name, this.idOf)
          return html`<li
            data-series=${seriesIndex(index)}
            part="entry${off ? ' entry-hidden' : ''}"
            style="--chart-series: var(--chart-series-${seriesIndex(index)})"
            role=${toolbar ? 'none' : 'listitem'}
            ?hidden=${index >= fits}
          >
            ${this.renderSwatch(name, index)}${toolbar ? this.renderToggle(name, off, index) : this.renderName(name, index)}
          </li>`
        })}${more ? this.renderMore(names, fits, named || this.fallbackLabel) : nothing}
      </ul>${more ? this.renderPanel(names, named || this.fallbackLabel) : nothing}`
  }

  /** "+N more", last on the line, holding the entries that did not fit. */
  protected renderMore(names: readonly string[], fits: number, _label: string): TemplateResult {
    const left = names.length - fits
    return html`<li part="more-item" role=${this.toggles ? 'none' : 'listitem'} ?hidden=${left <= 0}>
      <button
        part="more"
        type="button"
        aria-controls="more-panel"
        aria-expanded=${this.listOpen ? 'true' : 'false'}
        aria-haspopup="dialog"
        @click=${() => this.toggleList()}
      >
        ${formatWords(this, 'moreLabel', { count: left })}
      </button>
    </li>`
  }

  /** The panel "+N more" opens: every entry, a field, and under `toggles` a box for each. */
  protected renderPanel(names: readonly string[], label: string): TemplateResult {
    const counts = this.counts()
    const entries: ListedEntry[] = names.map((name, index) => ({
      count: counts?.get(name),
      hidden: isHidden(this.hiddenSeries, name, this.idOf),
      index: seriesIndex(index),
      name,
    }))
    const shown = entries.filter((entry) => !entry.hidden).length
    return html`${this.sheeter?.drawSheet('backdrop') ?? nothing}<div
      part="more-panel"
      id="more-panel"
      role="dialog"
      aria-label=${label}
      popover="manual"
      ?hidden=${!this.listOpen}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          this.closeList()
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
              this.closeList()
            }
          })
        }
      }}
    >
      ${this.sheeter?.drawSheet('grip') ?? nothing}${
        this.listOpen
          ? drawMoreList({
              button: this.tag('button'),
              checkbox: this.tag('checkbox'),
              counted: formatWords(this, 'shownLabel', { shown, total: entries.length }),
              entries,
              findLabel: this.findLabel,
              hideAllLabel: this.hideAllLabel,
              label,
              noneLabel: this.noneLabel,
              onFind: (query) => {
                this.query = query
              },
              onHide: (hidden) => this.hideFromList(hidden),
              query: this.query,
              showAllLabel: this.showAllLabel,
              swatch: (entry) =>
                html`<span
                  part="more-swatch"
                  aria-hidden="true"
                  style="--chart-series: var(--chart-series-${entry.index})"
                ></span>`,
              toggles: this.toggles,
            })
          : nothing
      }
    </div>`
  }

  /**
   * What an entry shows before its name, behind a seam a tier can fill.
   *
   * Nothing on this tier, which ships no CSS: the styled tier and a page draw
   * the swatch with `::part(entry)::before`, from the entry's `--chart-series`.
   * A tier that draws its swatch as an element, or a mark per series, returns
   * it here, and `index` says which palette slot the series takes.
   */
  protected renderSwatch(_name: string, _index: number): TemplateResult | typeof nothing {
    return nothing
  }

  /**
   * An entry's name, behind a seam a tier can move: a value beside the name,
   * or the name in other words. `index` is the series' place among the
   * entries. A toggle holds the same name inside its button.
   */
  protected renderName(name: string, _index: number): TemplateResult {
    return html`<span part="name">${name}</span>`
  }

  /**
   * The button around a name under `toggles`, behind a seam a tier can move.
   *
   * Pressed while its series is shown, which is the state a reader changes by
   * pressing it: a toggle button says whether its thing is on. Which toggle
   * holds the one tab stop is `keys`'s to say, so the button names none.
   */
  protected renderToggle(name: string, off: boolean, index = 0): TemplateResult {
    return html`<button
      aria-pressed=${off ? 'false' : 'true'}
      part="toggle"
      type="button"
      @click=${() => this.toggle(name)}
    >
      ${this.renderName(name, index)}
    </button>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-legend': HelixHeadlessLegend
  }
}
