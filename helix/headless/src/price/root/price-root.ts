import {
  customElement,
  formatNumber,
  HelixElement,
  numberConverter,
  SPOKEN_RULE,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { html, nothing, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'

/** A currency's code, which `Intl` throws on in any other shape. */
const CODE = /^[a-z]{3}$/i

/** An amount there is. `null` from data and `NaN` from a sum are none, and never a price of 0. */
const known = (amount: number | null | undefined): number | undefined =>
  typeof amount === 'number' && Number.isFinite(amount) ? amount : undefined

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
 */
@customElement('helix-headless-price')
export class HelixHeadlessPrice extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-price': { compareLabel: 'Vorher:' } })`.
   */
  static words = 'helix-price'

  protected static override markRules = [SPOKEN_RULE]

  /** The price, in the currency's whole unit, so $35 is 35. */
  @property({ converter: numberConverter('amount', undefined) })
  amount?: number

  /** What the price was, shown struck through while it is more than `amount`. */
  @property({ attribute: 'compare-at', converter: numberConverter('compare-at', undefined) })
  compareAt?: number

  /** What a screen reader hears before the price it was. */
  @words
  @property({ attribute: 'compare-label' })
  compareLabel = 'Regular price:'

  /** The currency's three-letter code, such as `USD`. With none, the amount is a plain number. */
  @property()
  currency = ''

  /**
   * More `Intl.NumberFormat` options, written as JSON in the attribute, such as
   * `{"currencyDisplay":"code"}` for "USD 35".
   */
  @property({ attribute: 'format-options', type: Object })
  formatOptions?: Intl.NumberFormatOptions

  /** The locale the price is written in. The page's `lang` where unset. */
  @property()
  locale = ''

  /** What a screen reader hears before the price it is, while `compare-at` shows. */
  @words
  @property({ attribute: 'sale-label' })
  saleLabel = 'Sale price:'

  /** An amount as the locale writes it. */
  private write(amount: number): string {
    const currency = this.currency?.trim() ?? ''
    return formatNumber(amount, wordsLocale(this), {
      ...(CODE.test(currency) ? { currency, style: 'currency' } : {}),
      trailingZeroDisplay: 'stripIfInteger',
      ...this.formatOptions,
    } as Intl.NumberFormatOptions)
  }

  protected override render(): TemplateResult {
    const amount = known(this.amount)
    const compareAt = known(this.compareAt)
    const now = amount === undefined ? '' : this.write(amount)
    const before = compareAt === undefined ? '' : this.write(compareAt)
    /* Two amounts that round to the same price are no sale. */
    const was =
      amount !== undefined && compareAt !== undefined && compareAt > amount && before !== now
    return html`${
      amount === undefined
        ? nothing
        : html`<div part="prices"><span part="amount">${
            was ? html`<span data-spoken>${this.saleLabel} </span>` : nothing
          }${now}</span>${
            was
              ? html` <del part="compare"><span data-spoken>${this.compareLabel} </span>${before}</del>`
              : nothing
          }</div>`
    }<slot name="description" part="description"></slot>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-price': HelixHeadlessPrice
  }
}
