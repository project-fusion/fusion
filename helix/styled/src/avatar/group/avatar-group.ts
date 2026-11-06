import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessAvatarGroup } from '@fusion.dev/helix-headless/avatar'
import type { CSSResultGroup } from 'lit'
import { styles } from './avatar-group.generated.css.js'

/**
 * @summary Overlapping avatars, with a count for the ones not shown.
 *
 * @description
 * Avatars overlap by one step of space, so they read as a stack and each face
 * stays visible. A gap is cut out of each avatar where the next one sits over
 * it, so the edge between them shows the surface the group is on: the page, a
 * header, a card, or a photograph. To fill the gap with a color, set
 * `--avatar-group-ring-color`.
 *
 * The cutout is a circle the size of the avatar beside it, so the avatars in
 * one group share a size.
 *
 * Each avatar is drawn over the one before it, in document order, with no
 * `z-index`. The group does not use `row-reverse` to put the first avatar on
 * top, because that also reverses the visual order: the person written first
 * would appear last.
 *
 * @since 0.1.0
 * @status stable
 * @aliases Avatar stack, Facepile
 * @documentation https://fusion.dev/design/components/avatar
 *
 * @cssproperty --avatar-group-overflow-background-color - The fill of the count of avatars past `max`.
 * @cssproperty --avatar-group-overflow-border-color - The edge of the count of avatars past `max`, which keeps it a circle on a surface the color of its fill.
 * @cssproperty --avatar-group-overflow-color - The color of the count of avatars past `max`.
 * @cssproperty --avatar-group-overflow-font-size - The type size of the count of avatars past `max`.
 * @cssproperty --avatar-group-overlap - How far each avatar sits over the one before it.
 * @cssproperty --avatar-group-ring-color - A color for the gap between one avatar and the next, which is otherwise cut out and shows the surface behind the group.
 */
@customElement('helix-avatar-group')
export class HelixAvatarGroup extends HelixHeadlessAvatarGroup {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-avatar-group': HelixAvatarGroup
  }
}
