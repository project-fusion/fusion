import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessQuote } from '@fusion.dev/helix-headless/quote'
import type { CSSResultGroup } from 'lit'
import { styles } from './quote-root.generated.css.js'

/**
 * @summary A short quotation, set inline with the text around it.
 *
 * @description
 * Inherits the surrounding type, because an inline quotation is part of its
 * paragraph.
 *
 * @since 0.1.0
 * @status stable
 * @category typography
 * @aliases Q, InlineQuote
 * @use A quotation inside a sentence.
 * @instead blockquote - A passage set apart, including a pull quote.
 * @anatomy quote
 * @practice Leave quotation marks out of the text. - The browser draws the marks for the language, so a typed one shows twice.
 * @practice {languages} Write the language on a quotation in another language, such as `lang="fr"`. - Its marks follow it, so `lang="fr"` sets «…» inside an English page.
 * @documentation https://fusion.dev/design/components/quote
 *
 * @cssproperty --quote-color - Color of the quoted text.
 * @cssproperty --quote-font-family - The typeface of the quoted text, the paragraph's own by default.
 * @cssproperty --quote-font-style - The slant of the quoted text, `italic` by default. Set `normal` for a face whose italic is too loud, or `oblique` for one with no italic of its own.
 * @cssproperty --quote-font-weight - The weight of the quoted text, the paragraph's own by default.
 *
 * @replaces q
 */
@customElement('helix-quote')
export class HelixQuote extends HelixHeadlessQuote {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-quote': HelixQuote
  }
}
