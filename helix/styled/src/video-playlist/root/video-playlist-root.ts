import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessVideoPlaylist } from '@fusion.dev/helix-headless/video-playlist'
import type { CSSResultGroup } from 'lit'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './video-playlist-root.generated.css.js'

/**
 * @summary A list of video clips that play one after another in a single player.
 *
 * @description
 * Styles the layout of the two regions and the scroller that holds the entries.
 * The base class tracks which clip is current.
 *
 * @since 0.1.0
 * @status stable
 * @category media
 * @aliases Playlist, Queue, Up next
 * @use Episodes or lessons that play one after another in one player, listed beside it.
 * @instead video - One clip on its own.
 * @instead carousel - Slides that you move between, such as pictures or cards.
 * @anatomy player
 * @anatomy item
 * @anatomy thumbnail
 * @anatomy meta
 * @practice Put a `Video` in the `player` slot. - A plain video has no previous and next controls, so its moves are the entries, the menu, and your own buttons calling `previous()` and `next()`.
 * @practice Under `reorderable`, move the entries yourself, in the order the reorder event's keys hold. - The playlist moves no element of yours, and the next entry is the one after the current entry in the order you leave.
 * @documentation https://fusion.dev/design/components/video-playlist
 *
 * @cssproperty --video-playlist-empty-color - The color of the words shown while there are no entries.
 * @cssproperty --video-playlist-empty-padding - The space around the words shown while there are no entries.
 * @cssproperty --video-playlist-gap - The space between the player and the list.
 * @cssproperty --video-playlist-items-gap - The space between the entries.
 * @cssproperty --video-playlist-layout - The grid columns for the player and the list.
 * @cssproperty --video-playlist-size - The height the list reaches before it scrolls.
 */
@customElement('helix-video-playlist')
export class HelixVideoPlaylist extends HelixHeadlessVideoPlaylist {
  static override styles: CSSResultGroup = [liveStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-video-playlist': HelixVideoPlaylist
  }
}
