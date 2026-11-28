import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessLoader } from '@fusion.dev/helix-headless/loader'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './loader-root.generated.css.js'

/**
 * @summary Shows that work of unknown length is in progress.
 *
 * @description
 * Sized from the loader size tokens, so a loader is the same size wherever it
 * is placed and follows the density region it sits in. Set `--loader-size:
 * 1em` to match the text beside it, as inside a button. The color is
 * `currentColor`, so it matches the text color around it, including inside a
 * primary button.
 *
 * While `delay` runs, the loader keeps its size and draws nothing, so the line
 * it sits in does not move when it appears.
 *
 * With something in the `content` slot, the loader takes the larger of the ring
 * and the content, and the ring centers over the content while the work runs.
 *
 * @since 0.1.0
 * @status stable
 * @category feedback
 * @aliases Spinner, Busy, Activity indicator
 * @use Work of unknown length, such as a request in flight, with no layout to hold.
 * @instead progress - Work whose share done is known, such as an upload.
 * @instead skeleton - Content that is loading, where its layout is known.
 * @instead shimmer-text - Work you name in words, such as an agent reading files.
 * @anatomy track
 * @anatomy indicator
 * @practice Set `delay` so a quick load does not flash a loader. - The loader stays hidden and silent for that many milliseconds, and appears only if the work is still going.
 * @practice Set `for` to the region being loaded. - A screen reader waits for a busy region to fill before reading it.
 * @documentation https://fusion.dev/design/components/loader
 *
 * @cssproperty --loader-color - Color of the moving arc.
 * @cssproperty --loader-duration - How long one turn of the arc takes, 0.8s by default. With motion reduced the arc turns once every four seconds, whatever this says.
 * @cssproperty --loader-size - Diameter. Defaults to the size token that `size` picks, which is 1.5rem at the default density.
 * @cssproperty --loader-track-color - Color of the circle behind the arc.
 * @cssproperty --loader-track-width - Width of the arc and the circle behind it, in units of a 24-unit drawing. Defaults to 2.
 */
@customElement('helix-loader')
export class HelixLoader extends HelixHeadlessLoader {
  /**
   * How the loader is drawn. Leave it unset for a spinning arc, or set `pulse`.
   *
   * Unset is the turning arc, which is what most waits want.
   *
   * `pulse` takes the arc away and lets the middle carry the motion on its own:
   * the ring stays as the quiet outline and swells, and whatever is slotted
   * swells with it, in step. It is the shape for a wait that has a mark to
   * show, a splash or a first paint behind a wordmark, where a rotating rim
   * around a logo reads as chrome bolted to the brand.
   */
  @property({ reflect: true })
  pattern?: 'pulse'

  /**
   * Diameter, from the loader size tokens.
   */
  @property({ reflect: true })
  size?: 'sm' | 'md' | 'lg'

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-loader': HelixLoader
  }
}
