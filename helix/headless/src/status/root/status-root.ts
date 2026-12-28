import { customElement, HelixElement } from '@fusion.dev/helix-core'
import { html, nothing, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'

/**
 * @summary A dot and a word that say what state something is in.
 *
 * @description
 * Put the word inside, such as "Published". The word is what says the state,
 * and the dot beside it is hidden from screen readers.
 *
 * `running` says that work is going on. The dot gains a `ring` part to move,
 * and the word still has to say so, as "Recording" does.
 *
 * **This is not a live region**, whatever its name suggests: it has no
 * `role="status"`, so a change of word is not announced.
 *
 * @since 0.320.0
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
 * @csspart mark - The box around the dot or the icon, one line tall. An image with a name under `label`.
 * @csspart ring - The ring that leaves the dot, rendered only while `running`.
 */
@customElement('helix-headless-status')
export class HelixHeadlessStatus extends HelixElement {
  /**
   * The name of a dot that has no word beside it, read by screen readers.
   *
   * Leave it out where there is a word. With both, a screen reader reads both.
   */
  @property()
  label = ''

  /**
   * Whether work is going on, such as a build that runs or a track that
   * records.
   *
   * Separate from `tone`, because work in any tone can be running.
   */
  @property({ reflect: true, type: Boolean })
  running = false

  /**
   * What the state means. Absent is `neutral`.
   */
  @property({ reflect: true })
  tone?: 'accent' | 'danger' | 'info' | 'neutral' | 'primary' | 'success' | 'warning'

  /** The mark: the slotted icon, or a dot where there is none, behind a seam a tier can move. */
  protected renderMark(): TemplateResult {
    return html`<slot name="icon"><span part="dot"></span></slot>`
  }

  protected override render(): TemplateResult {
    /* **`label` decides, and not whether a word is slotted**: a server cannot
       see the children, and Icon draws the same line. */
    const named = Boolean(this.label)
    return html`<span
        part="mark"
        role=${named ? 'img' : nothing}
        aria-label=${named ? this.label : nothing}
        aria-hidden=${named ? nothing : 'true'}
        >${this.running ? html`<span part="ring"></span>` : nothing}${this.renderMark()}</span
      ><span part="label"><slot></slot></span>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-status': HelixHeadlessStatus
  }
}
