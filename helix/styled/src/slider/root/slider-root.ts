import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessSlider } from '@fusion.dev/helix-headless/slider'
import type { CSSResultGroup } from 'lit'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles } from './slider-root.css.js'

/**
 * @summary A value chosen from a range by dragging.
 *
 * @description
 * The track and the thumb are the browser's own, restyled through the range
 * pseudo-elements. The drag, the keys, and the hit area sized for a finger stay
 * native.
 *
 * The filled part of the track is a gradient driven by the fraction the
 * headless tier writes. A gradient lets one element show two colors that follow
 * the thumb while you drag it.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Range, Range input
 * @use A value picked from a range by eye, such as a volume.
 * @instead number-input - An exact number you type, such as a quantity.
 * @instead rating - A score of a few steps, such as stars on a review.
 * @instead carousel - Slides you move between, one at a time.
 * @anatomy label
 * @anatomy control
 * @anatomy output?
 * @anatomy hint?
 * @practice Read `valueAsNumber` for arithmetic. - The value is a string, like every other form control's.
 * @practice {markers} Set `step` for where the value can land, and `markers` for the marks drawn. - Marks are decoration, and the input holds to `step` whether or not marks are drawn.
 * @documentation https://fusion.dev/design/components/slider
 *
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --slider-fill-color - The color of the filled part of the track, behind the thumb.
 * @cssproperty --slider-length - The length of a vertical track. It defaults to nine rem and applies only when `orientation` is `vertical`. A horizontal track takes the width of its row.
 * @cssproperty --slider-marker-color - The color of the marks along the track.
 * @cssproperty --slider-thumb-color - The color of the thumb.
 * @cssproperty --slider-thumb-content-color - The color of content in the `thumb` and `thumb-end` slots, drawn on the thumb.
 * @cssproperty --slider-thumb-length - The thumb's size along the track. It follows `--slider-thumb-size` unless you set it, and setting one of the two makes the thumb an oval.
 * @cssproperty --slider-thumb-radius - The thumb's corner radius. It is fully round by default, so a thumb with two different dimensions is a capsule unless you change it.
 * @cssproperty --slider-thumb-ring-color - The color of the ring between the thumb and the track. Set it for a slider that sits on a surface other than the page background.
 * @cssproperty --slider-thumb-size - The thumb's size across the track. It equals the length by default, which makes the thumb round.
 * @cssproperty --slider-tooltip-background-color - The fill of the bubble each thumb shows its value in, under `tooltip`.
 * @cssproperty --slider-tooltip-color - The color of the value in a thumb's bubble, under `tooltip`.
 * @cssproperty --slider-track-color - The color of the unfilled part of the track.
 * @cssproperty --slider-track-image - An image for the whole track, such as a gradient for a slider whose value is a color.
 * @cssproperty --slider-track-size - The thickness of the track. It matches the progress bar's size by default.
 *
 * @replaces input[type=range]
 */
@customElement('helix-slider')
export class HelixSlider extends HelixHeadlessSlider {
  static override styles: CSSResultGroup = [fieldStyles, fieldStackedStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-slider': HelixSlider
  }
}
