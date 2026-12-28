import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessProductCard } from '@fusion.dev/helix-headless/product-card'
import type { CSSResultGroup } from 'lit'
import { styles } from './product-card-root.css.js'

/**
 * @summary A product's photo, name, price, and options, as one link.
 *
 * @description
 * Slot a photo into `media` and a `helix-price` into `price`, name the product
 * with `label`, and write its options as the card's content, such as "2 colors,
 * S to 2XL". Pressing anywhere on the card follows `href`.
 *
 * ```ts
 * import '@fusion.dev/helix/price'
 * import '@fusion.dev/helix/product-card'
 * ```
 *
 * **The photo fits its tile by its shape.** One that is taller than it is wide
 * fills the tile, and any other stays whole, so a front and a back side by side
 * are both seen. Set `fit` where a photo needs the other. The tile is white in
 * a dark theme too, since product photos are shot on white.
 *
 * **The link is the product's name**, so a list of links reads as a list of
 * products. Slot a heading into `label` where the cards are sections of a page.
 *
 * @since 0.319.0
 * @status experimental
 * @category layout
 * @aliases Item card, Shop card, Store card
 * @use A product in a store's grid or in a row of suggestions.
 * @instead card - Content with controls of its own.
 * @anatomy tile
 * @anatomy label
 * @anatomy price?
 * @anatomy details?
 * @practice Leave the alternative text of the photo empty, as `alt=""`. - The name beside it says the same, and a customer hears it once.
 * @practice {fit} Set `fit="contain"` on a tall photo that a crop would spoil. - A towel or a poster loses its ends.
 * @documentation https://fusion.dev/design/components/product-card
 *
 * @slot - The product's options, in a few words.
 * @slot label - The product's name, in place of the `label` property, such as a heading.
 * @slot media - The photo: an `<img>` or a `helix-image`.
 * @slot price - What it costs, a `helix-price`.
 *
 * @csspart details - The box around the options.
 * @csspart label - The product's name.
 * @csspart link - The link, which holds the name and reaches over the card.
 * @csspart tile - The box the photo fits in.
 *
 * @cssproperty --product-card-aspect-ratio - Shape of the photo's tile. Square by default.
 * @cssproperty --product-card-gap - Space between the lines under the photo.
 * @cssproperty --product-card-radius - Corner radius of the photo's tile.
 * @cssproperty --product-card-tile-background-color - Color behind the photo. White by default, in a dark theme too.
 *
 * @cssstate fills - The photo fills its tile and may be cropped.
 */
@customElement('helix-product-card')
export class HelixProductCard extends HelixHeadlessProductCard {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-product-card': HelixProductCard
  }
}
