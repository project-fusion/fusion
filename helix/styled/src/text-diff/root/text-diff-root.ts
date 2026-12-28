import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessTextDiff } from '@fusion.dev/helix-headless/text-diff'
import type { CSSResultGroup } from 'lit'
import { styles } from './text-diff-root.css.js'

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
 * It takes the size and the line height of the text around it.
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
 *
 * @cssproperty --text-diff-added-color - The color washed behind the words that came. Follows `--helix-color-success`.
 * @cssproperty --text-diff-removed-color - The color of the line through the words that went, and of the wash behind them. Follows `--helix-color-danger`.
 */
@customElement('helix-text-diff')
export class HelixTextDiff extends HelixHeadlessTextDiff {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-text-diff': HelixTextDiff
  }
}
