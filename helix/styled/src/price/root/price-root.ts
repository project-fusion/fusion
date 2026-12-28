import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessPrice } from '@fusion.dev/helix-headless/price'
import type { CSSResultGroup } from 'lit'
import { styles } from './price-root.css.js'

/**
 * @summary An amount of money, with the price it was, and terms under it.
 *
 * @description
 * Set `amount` and `currency`, and the price is written as the reader's locale
 * writes it, such as "$1,450", "1.450 €", or "¥1,450". A whole amount shows no
 * decimals. To show them, as a column of totals does, set
 * `format-options='{"trailingZeroDisplay":"auto"}'`.
 *
 * **`compare-at` is the price it was**, struck through after the price it is.
 * It shows only while it is the higher of the two, so data that repeats the
 * price in both does not read as a sale. A screen reader hears `sale-label`
 * and `compare-label` before the two, since a line through a price says nothing
 * aloud.
 *
 * `description` is for the terms, such as "per person" or a deposit, on a line of
 * their own under the price.
 *
 * It takes the size of the text around it.
 *
 * With no `amount`, it draws the description alone.
 *
 * @since 0.319.0
 * @status experimental
 * @category typography
 * @aliases Amount, Cost, Money, Sale price
 * @use What something costs, on a card, a plan, or a receipt.
 * @instead stat - A figure and how it has changed, on a dashboard.
 * @anatomy amount
 * @anatomy compare?
 * @anatomy description?
 * @practice {sale} Set `compare-at` to what it sold for before. - The line through it tells a customer that they pay less than others did.
 * @practice {terms} Put what the amount covers in `description`. - A deposit or "per person" changes what a customer pays.
 * @documentation https://fusion.dev/design/components/price
 *
 * @slot description - The terms of the price, under it, such as "per person" or a deposit.
 *
 * @csspart amount - The price it is.
 * @csspart compare - The price it was, a `<del>`.
 * @csspart description - The slot the terms arrive through.
 * @csspart prices - The line that holds both.
 *
 * @cssproperty --price-compare-color - The color of the price it was. Defaults to `--helix-color-foreground-muted`.
 * @cssproperty --price-description-color - The color of the terms. Defaults to `--helix-color-foreground-muted`.
 * @cssproperty --price-font-family - The face the prices are set in. Defaults to the text around them.
 * @cssproperty --price-size - The size of the price it is. The price it was follows it, and stays smaller.
 */
@customElement('helix-price')
export class HelixPrice extends HelixHeadlessPrice {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-price': HelixPrice
  }
}
