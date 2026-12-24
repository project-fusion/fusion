import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessAvatar } from '@fusion.dev/helix-headless/avatar'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './avatar-root.css.js'

/**
 * @summary A person or entity, shown as an image or as their initials.
 *
 * @description
 * The font size of the initials is a share of the avatar's own size, so the
 * initials scale with every size, including a size you set through
 * `--avatar-size`.
 *
 * @since 0.1.0
 * @status stable
 * @category media
 * @aliases Profile picture, Gravatar
 * @use A person or an account, shown by their photo or their initials, such as beside a comment.
 * @instead icon - A symbol for an action or a kind of thing.
 * @instead image - A photo that is part of the content.
 * @practice Set `fallback-delay` where photos load slowly. - Without it, the place stays empty until the photo arrives or fails.
 * @practice Set `loading="lazy"` in a long list of people. - Each photo is then fetched as it nears the screen.
 * @documentation https://fusion.dev/design/components/avatar
 *
 * @slot - Shown when there is no usable image, in place of the initials, for an icon. Hidden from assistive technology when the avatar has a `name`, which the host announces.
 *
 * @csspart image - The image, when one is loading or loaded.
 * @csspart initials - The initials shown when there is no usable image.
 *
 * @cssproperty --avatar-background-color - Fill behind the initials.
 * @cssproperty --avatar-color - The color of the initials.
 * @cssproperty --avatar-font-weight - The weight of the initials.
 * @cssproperty --avatar-size - Edge length of the avatar.
 */
@customElement('helix-avatar')
export class HelixAvatar extends HelixHeadlessAvatar {
  /**
   * Whether the avatar is a circle or a rounded square.
   *
   * `rounded` and not `square`, which is the sharp-cornered pole of the same
   * axis and what `QrCode` draws with it. This corner is `radii-md`, so the word
   * for it is the one the registry already has.
   */
  @property({ reflect: true })
  shape?: 'circle' | 'rounded'

  /**
   * Edge length of the avatar.
   */
  @property({ reflect: true })
  size?: 'sm' | 'md' | 'lg'

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-avatar': HelixAvatar
  }
}
