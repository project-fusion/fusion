import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessEditOverlay } from '@fusion.dev/helix-headless/edit-overlay'
import type { CSSResultGroup } from 'lit'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './edit-overlay-root.css.js'

/**
 * @summary The selection chrome an editor draws over content it does not own: outlines with name tags, block tools, a format bar, and moves.
 *
 * @description
 * A layer the size of the box it is placed in, `position: absolute` with
 * `inset: 0`, that takes no pointer events, so put it inside the positioned
 * box that holds the content or the frame. The selection color is the theme's
 * accent, and a proposal is drawn in its success green.
 *
 * The tools and the format bar are the one glass, as every floating surface
 * is. A line drawn across the gap marks where a moved block lands.
 *
 * @since 0.274.0
 * @status experimental
 * @category editors
 * @aliases Selection overlay, Canvas editor, Visual editor, Block outline
 * @use Editing content in place, such as a page in a site builder, where the editor does not own the markup it outlines.
 * @instead editor - Rich text that Helix draws and edits itself.
 * @instead canvas - A free board of cards placed anywhere and linked.
 * @instead tree - The page's blocks as a list in a sidebar, reordered by their grips.
 * @anatomy outline, tools, format-bar, insertion
 * @practice Write an outline for every block, with a `value`, and give a `status` to the ones you show. - The overlay finds where a dragged block lands among all of them.
 * @practice Lay the overlay over the frame at the frame's own size. - The boxes a frame measures are then the overlay's coordinates as they are.
 * @practice Set `inset-top` to the height of the site's fixed header. - Tags and tools then stay below the header the site draws over its content.
 * @documentation https://fusion.dev/design/components/edit-overlay
 *
 * @cssproperty --edit-overlay-color - The color of the outlines, tags, and the line a move draws. Defaults to the theme's accent.
 * @cssproperty --edit-overlay-drag-preview-border-width - The edge of the tag a pointer drags. Defaults to `--helix-border-floating`.
 * @cssproperty --edit-overlay-drag-preview-shadow - The shadow under the tag a pointer drags. Defaults to `--helix-shadow-floating`.
 * @cssproperty --edit-overlay-insertion-size - The thickness of the line that marks where a moved block lands. Defaults to 4 pixels.
 *
 * @layer floating
 */
@customElement('helix-edit-overlay')
export class HelixEditOverlay extends HelixHeadlessEditOverlay {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [liveStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-edit-overlay': HelixEditOverlay
  }
}
