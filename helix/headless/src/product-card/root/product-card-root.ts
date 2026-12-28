import { auditChildren, customElement, HelixElement } from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'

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
 * @since 0.320.0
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
 * @cssstate fills - The photo fills its tile and may be cropped.
 */
@customElement('helix-headless-product-card')
export class HelixHeadlessProductCard extends HelixElement {
  /**
   * How the photo fits its tile: `cover` fills it and crops, and `contain`
   * keeps the photo whole. By the photo's own shape where unset.
   */
  @property()
  fit?: 'contain' | 'cover'

  /** Where the card goes. With none, the name is plain text. */
  @property()
  href = ''

  /** The product's name. */
  @property()
  label = ''

  /** The `rel` of the card's link. You set it yourself, as on an anchor. */
  @property()
  rel = ''

  /** Where the link opens, such as `_blank`. */
  @property()
  target = ''

  /** Whether the photo is taller than it is wide, once it has arrived. */
  @state()
  private tall = false

  override connectedCallback(): void {
    super.connectedCallback()
    /* `load` does not bubble, and it is heard on its way down. */
    this.addEventListener('load', this.handleLoad, true)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('load', this.handleLoad, true)
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    auditChildren(this, 'price', 'price', 'it shows no price')
    /* A hydrated slot was filled before any listener was bound. */
    this.readMedia()
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('fills', this.fit ? this.fit === 'cover' : this.tall)
  }

  /** The elements in the `media` slot. */
  private get media(): Element[] {
    return [...this.children].filter((child) => child.slot === 'media')
  }

  /** Another image in the card, such as a color among the options, says nothing of the photo. */
  private readonly handleLoad = (event: Event): void => {
    const photo = event.target as Node
    if (this.media.some((media) => media.contains(photo))) {
      this.measure(photo)
    }
  }

  /** A photo in the browser's cache may have loaded before the card did. */
  private readonly readMedia = (): void => {
    const { media } = this
    if (media.length === 0) {
      this.tall = false
    }
    for (const photo of media) {
      this.measure(photo.querySelector('img') ?? photo)
    }
  }

  /** Reads a photo's shape, from an `<img>` or anything that says its size the same way. */
  private measure(photo: EventTarget | null): void {
    const { naturalHeight = 0, naturalWidth = 0 } = (photo ?? {}) as Partial<HTMLImageElement>
    if (naturalWidth > 0) {
      this.tall = naturalHeight > naturalWidth
    }
  }

  protected override render(): TemplateResult {
    const name = html`<slot name="label">${this.label}</slot>`
    return html`<div part="tile"><slot name="media" @slotchange=${this.readMedia}></slot></div>
      <div part="label">${this.href ? html`<a part="link" href=${this.href} rel=${this.rel || nothing} target=${this.target || nothing}>${name}</a>` : name}</div>
      <slot name="price"></slot>
      <div part="details"><slot></slot></div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-product-card': HelixHeadlessProductCard
  }
}
