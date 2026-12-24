import { customElement, motionPaused, onMotionChange } from '@fusion.dev/helix-core'
import { HelixHeadlessStatus } from '@fusion.dev/helix-headless/status'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './status-root.css.js'

/**
 * @summary A dot and a word that say what state something is in.
 *
 * @description
 * Put the word inside, such as "Published". The dot takes its color from
 * `tone`, and the word takes the ink and the size of the text around it.
 *
 * The dot is centered on the first line of a word that wraps.
 *
 * **While it is `running`, a ring leaves the dot and fades.** The dot itself
 * never fades, so it can always be seen. The ring is gone for a reader who
 * asked for less motion, and while the page's motion is paused.
 *
 * @since 0.317.0
 * @status experimental
 * @category markers
 * @aliases Status dot, State, Health
 * @use The state of one thing, such as published, connected, or failed.
 * @instead badge - A count, or a dot pinned to another element.
 * @instead tag - A word that sorts or filters content, or that people can remove.
 * @instead orb - What an agent is doing, drawn large.
 * @anatomy dot, label
 * @practice Write the state in words. - Color and movement say nothing to a screen reader, or to a person who cannot tell the tones apart.
 * @practice {dot} Give a dot with no word beside it a `label`. - It is the only thing that says what the dot means.
 * @practice Put a status in a live region where its change matters at once. - The element does not announce a change, because a list of statuses would never be quiet.
 * @documentation https://fusion.dev/design/components/status
 *
 * @slot - The word for the state.
 * @slot icon - An icon in place of the dot, in the tone's color. Hidden from screen readers.
 *
 * @csspart dot - The dot, drawn where no icon is slotted.
 * @csspart label - The box around the word.
 * @csspart mark - The box around the dot or the icon, one line tall.
 * @csspart ring - The ring that leaves the dot, rendered only while `running`.
 *
 * @cssproperty --status-color - The ink of the word. Inherited by default.
 * @cssproperty --status-gap - The space between the dot and the word.
 * @cssproperty --status-icon-size - The size of an icon in the `icon` slot. The word's own size by default.
 * @cssproperty --status-mark-color - The color of the dot or the icon.
 * @cssproperty --status-mark-size - The size of the dot. `--helix-space-xs` by default.
 * @cssproperty --status-running-duration - How long the ring takes to leave the dot. Twice `--helix-duration-turn` by default.
 *
 * @cssstate paused - The page's motion is paused, so no ring is drawn.
 */
@customElement('helix-status')
export class HelixStatus extends HelixHeadlessStatus {
  /**
   * How the dot is drawn: `solid`, or `outlined` as a ring.
   *
   * Absent is `solid`. `outlined` is for a state that is set and has not begun,
   * such as a page that is scheduled.
   */
  @property({ reflect: true })
  emphasis?: 'outlined' | 'solid'

  /**
   * Which ink the word takes. `tone` sets it in the tone's own.
   *
   * Absent is the ink of the text around it, which leaves the dot as the one
   * mark of color in a list.
   */
  @property({ reflect: true })
  ink?: 'tone'

  static override styles: CSSResultGroup = styles

  /** What stops hearing the page's pause, while connected. */
  private stopHearing: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.toggleState('paused', motionPaused())
    this.stopHearing ??= onMotionChange((paused) => this.toggleState('paused', paused))
  }

  override disconnectedCallback(): void {
    this.stopHearing?.()
    this.stopHearing = undefined
    super.disconnectedCallback()
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-status': HelixStatus
  }
}
