import { customElement, HelixElement, SPOKEN_RULE, words } from '@fusion.dev/helix-core'
import { html, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import type { WordChange } from '../../code-block/changed-words.js'
import { textPieces } from '../pieces.js'

/**
 * @summary A sentence before and after an edit, as one run with the words that went and the words that came.
 *
 * @description
 * Set `from` to the text before and `to` to the text after. The words that
 * stayed are drawn as they are, the words that went are struck, and the words
 * that came are marked, as one sentence in reading order.
 *
 * **It compares by the word**, a price or a time counting as one. Chinese,
 * Japanese, Thai, Lao, Khmer, and Burmese have no spaces, so it compares them
 * by the character. Where little or nothing stays, the old text is
 * drawn whole with the new one under it, and so is a text of more than about
 * six hundred words. An empty `from` is all added, and an empty `to` all
 * removed.
 *
 * **It is read without its colors.** What went is in a `<del>` and what came in
 * an `<ins>`, and `removed-label` and `added-label` are read before each,
 * since most screen readers do not say either element.
 *
 * @since 0.320.0
 * @status experimental
 * @category typography
 * @aliases Changed words, Inline diff, Redline, Track changes
 * @use A field's value before and after an edit, for someone who approves the change or reads its history.
 * @instead code-block - Lines of code or a file, from a unified diff.
 * @anatomy text
 * @anatomy removed?
 * @anatomy added?
 * @practice Give it the words a person reads, such as "June 3" and "June 10". - It compares the text as written, so markup or a stored date shows as it is.
 * @practice {replaced} Name the field beside the change. - The words alone do not say what they are the value of.
 * @documentation https://fusion.dev/design/components/text-diff
 *
 * @csspart added - Words only the new text has, an `<ins>`.
 * @csspart removed - Words only the old text has, a `<del>`.
 * @csspart replaced - The text where the old was replaced whole. Set together with `text`.
 * @csspart text - The whole run.
 */
@customElement('helix-headless-text-diff')
export class HelixHeadlessTextDiff extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-text-diff': { addedLabel: 'Hinzugefügt:' } })`.
   */
  static words = 'helix-text-diff'

  protected static override markRules = [SPOKEN_RULE]

  /** What a screen reader hears before words that came. */
  @words
  @property({ attribute: 'added-label' })
  addedLabel = 'Added:'

  /** The text before the change. */
  @property()
  from = ''

  /** What a screen reader hears before words that went. */
  @words
  @property({ attribute: 'removed-label' })
  removedLabel = 'Removed:'

  /** The text after the change. */
  @property()
  to = ''

  /** The change as it is drawn, compared once for each pair of texts. */
  private pieces: WordChange[] | undefined

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    if (this.pieces === undefined || changed.has('from') || changed.has('to')) {
      this.pieces = textPieces(this.from ?? '', this.to ?? '')
    }
  }

  protected override render(): TemplateResult {
    /* No space between the tags: a sheet that keeps the text's own lines would
       draw it. */
    return this.pieces
      ? html`<div part="text">${this.pieces.map((piece) => this.renderPiece(piece))}</div>`
      : html`<div part="text replaced">${this.renderPiece({ kind: 'removed', text: this.from })}${this.renderPiece({ kind: 'added', text: this.to })}</div>`
  }

  private renderPiece({ kind, text }: WordChange): TemplateResult | string {
    if (kind === 'same') {
      return text
    }
    return kind === 'removed'
      ? html`<del part="removed"><span data-spoken>${this.removedLabel} </span>${text}</del>`
      : html`<ins part="added"><span data-spoken>${this.addedLabel} </span>${text}</ins>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-text-diff': HelixHeadlessTextDiff
  }
}
