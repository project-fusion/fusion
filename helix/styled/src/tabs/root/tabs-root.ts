import { customElement, isRtl } from '@fusion.dev/helix-core'
import { HelixHeadlessTabs } from '@fusion.dev/helix-headless/tabs'
import type { CSSResultGroup, PropertyValues } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as focusRingStyles } from '../../shared/focus-ring/focus-ring.css.js'
import { styles } from './tabs-root.css.js'

/**
 * @summary A row of tabs and the panel each one shows.
 *
 * @description
 * One mark moves between the tabs to show the current one. A moving mark is a
 * single object that is easy to follow, and it shows where the selection came
 * from. A fill that switches from tab to tab changes two things at once and
 * looks like a flicker. `Navigation` marks its destinations the same way.
 *
 * The mark depends on `marker`:
 *
 * - Unset, it is a sunken pill on the selected tab, with nothing behind the
 *   row, as `Navigation` marks its current destination.
 * - `underlined` makes it a bar along the bottom of the strip, on a rule.
 * - `segmented` makes it the size of the tab's box, inside a sunken track.
 *
 * `emphasis="subtle"` makes the mark quieter, for tabs inside other chrome
 * such as a pane's header: the unset pill and the `segmented` thumb become
 * the selected wash, with no edge or shadow, and the `underlined` bar takes
 * the foreground's ink.
 *
 * **Tabs with no panels are a strip.** Where what each tab stands for lives
 * outside the set, such as a pane's pages or shells, leave the panels out: the
 * tabs keep their keys and their selection, `active` and `helix-activate` say
 * which is current, and the page shows the rest. With `dismissible` tabs, `dismiss-marks="hover"` keeps each close
 * mark out of sight until the tab is current, under the pointer, or holds
 * focus, as a browser's tabs do.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @use Panels of one page that you switch between, such as Overview and Activity.
 * @instead toggle - A choice that changes how one view looks, such as list or grid.
 * @instead accordion - Sections stacked on the page, opened one or more at a time.
 * @instead navigation - Links to other pages, with the current one marked.
 * @anatomy tab
 * @anatomy indicator
 * @anatomy panel
 * @practice {manual} Set `manual` where showing a panel is expensive. - Under `manual`, the arrow keys move focus without selecting.
 * @practice Put a control that adds a tab, such as a plus, beside the set. - The tab list then holds tabs alone.
 * @practice Set `bleed` on a `marker="segmented"` strip that starts a line on the content keyline. - The thumb then hangs 12px before the keyline as a selected row's fill does, and the first label lands on it.
 * @documentation https://fusion.dev/design/components/tabs
 *
 * @slot - The tabs, as direct children of this element.
 * @slot indicator - A mark of your own, drawn inside the `indicator` part, where the selected tab's place and size reach it.
 * @slot panels - The panels, as direct children of this element. Panels inside a wrapper are not paired with tabs, because pairing reads only the direct children.
 * @slot scroll-end-icon - Replaces the glyph on the button that scrolls the strip toward its end.
 * @slot scroll-start-icon - Replaces the glyph on the button that scrolls the strip toward its start.
 *
 * @csspart indicator - The mark that moves to the selected tab. It carries the selected tab's place and size as `--indicator-x`, `--indicator-y`, `--indicator-inline-size` and `--indicator-block-size`.
 * @csspart panels - The panel container.
 * @csspart scroll-end - The button that scrolls the strip toward its end, shown under `scroll-controls` while there is more that way. It holds to the end of the strip.
 * @csspart scroll-end-mark - The glyph on that button, where none is slotted.
 * @csspart scroll-start - The button that scrolls the strip toward its start, shown under `scroll-controls` while there is more that way. It holds to the start of the strip.
 * @csspart scroll-start-mark - The glyph on that button, where none is slotted.
 * @csspart tabs - The tab list.
 *
 * @cssproperty --tabs-gap - The space between tabs.
 * @cssproperty --tabs-indicator-color - The fill of the mark on the current tab: the bar under `underlined`, the thumb under `segmented`, and the wash otherwise.
 * @cssproperty --tabs-indicator-radius - The corners of the mark.
 * @cssproperty --tabs-indicator-shadow - The shadow under the mark, which `segmented` draws.
 * @cssproperty --tabs-indicator-thickness - The height of the bar under `underlined`.
 * @cssproperty --tabs-rule-color - The color of the rule under the row in `underlined`.
 * @cssproperty --tabs-scroll-background-color - The fill behind the scroll buttons, over the tabs that pass under them.
 */
@customElement('helix-tabs')
export class HelixTabs extends HelixHeadlessTabs {
  static override styles: CSSResultGroup = [focusRingStyles, styles]

  /**
   * Sets the first tab's words on the strip's own edge, with the thumb hanging
   * past it, under `marker="segmented"`.
   *
   * The thumb, which is the state fill, starts `--helix-space-fill-outdent`,
   * 12px, before the strip's edge, and each tab's inset is the outdent, so the
   * first label lands on the keyline the content around it starts on. The
   * track keeps its padding and its edge, drawn clear, and starts that much
   * further out, and its corner is the thumb's plus that inset, so the two
   * nest. Toggle Group and Navigation take the same `bleed`.
   *
   * **Off by default**, because only you know that the strip starts a line on
   * the keyline. The parent leaves the room.
   */
  @property({ reflect: true, type: Boolean })
  bleed = false

  /**
   * When the close mark of each `dismissible` tab shows.
   *
   * Unset, or `always`, every mark shows. `hover` shows a tab's mark while it
   * is current, under the pointer, or holds focus, and keeps its room on every
   * tab, so the labels do not move as the marks come and go. For a strip of
   * many dismissible tabs, where a mark on each reads as a row of crosses. A
   * keyboard closes a tab with Delete whether its mark shows or not.
   */
  @property({ attribute: 'dismiss-marks', reflect: true })
  dismissMarks?: 'always' | 'hover'

  /**
   * How loud the mark on the current tab is.
   *
   * Unset is the mark `marker` draws at rest. `subtle` is a tint with no
   * edge or shadow: the `segmented` track's raised thumb becomes the selected
   * wash, and the `underlined` bar takes the foreground's ink in place of the
   * primary color, and the unset pill becomes the selected wash. For tabs
   * inside other chrome, where a raised mark reads as a
   * control laid on top of it.
   *
   * Independent of `marker`, since each of its marks has a quiet form: the two
   * answer different questions, which is the test the axis registry applies.
   */
  @property({ reflect: true })
  emphasis?: 'subtle'

  /**
   * How much of the row the tabs take.
   *
   * - `auto` is the default: the strip is as wide as its tabs.
   * - `full` fills the row, and the tabs share it evenly. Use it for a
   *   segmented control across a phone, where each tab is a target before it
   *   is a label.
   *
   * It applies to a row of tabs. A column of tabs fills its column whatever
   * `width` says. The same word and values as `width` on Button.
   */
  @property({ reflect: true })
  width?: 'auto' | 'full'

  /** Hears the strip and its tabs change size, which changes the room after the last one. */
  private rooms: ResizeObserver | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.hasUpdated) {
      this.watchRoom()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.rooms?.disconnect()
    this.rooms = undefined
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.renderRoot.addEventListener('slotchange', this.watchRoom)
    this.watchRoom()
  }

  /**
   * Watches the strip and the tabs it holds now, and reads the room after the
   * last one. Every tab, because a tab renamed before the last one moves it
   * and changes neither its size nor the strip's.
   */
  private readonly watchRoom = (): void => {
    const strip = this.partNamed('tabs')
    if (!strip || typeof ResizeObserver === 'undefined') {
      return
    }
    this.rooms ??= new ResizeObserver(this.readRoom)
    this.rooms.disconnect()
    for (const one of [strip, ...this.querySelectorAll(':scope > helix-tab')]) {
      this.rooms.observe(one)
    }
    this.readRoom()
  }

  /**
   * Tells the last tab how far its press boxes may pass its end, which is to
   * the end of the strip, so a strip whose tabs fit does not scroll. Only boxes
   * that take a press change, so no size heard here does. A column has room of
   * its own, which its style says.
   */
  private readonly readRoom = (): void => {
    const strip = this.partNamed('tabs')
    const last = this.querySelector(':scope > helix-tab:last-of-type')
    if (!strip || !last) {
      return
    }
    if (this.orientation === 'vertical') {
      strip.style.removeProperty('--_tabs-last-room')
      return
    }
    /* The boxes are as drawn and the strip's own sizes as laid out, which are two
       units inside a scaled box, such as a zoomed preview. A strip that is not
       drawn has no width, and counts as unscaled. */
    const row = strip.getBoundingClientRect()
    const tab = last.getBoundingClientRect()
    const scale = row.width / strip.offsetWidth || 1
    const start = row.left + strip.clientLeft * scale
    const end = start + strip.clientWidth * scale
    const room = (isRtl(this) ? tab.left - start : end - tab.right) / scale
    /* The hundredth keeps a whole number whole after the division. */
    strip.style.setProperty('--_tabs-last-room', `${Math.max(0, Math.floor(room + 0.01))}px`)
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-tabs': HelixTabs
  }
}
