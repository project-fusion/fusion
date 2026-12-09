import type { BlockDetail } from './details.js'

/**
 * Hide was pressed in a block's tools. Hide the block named by `value` on the
 * published page, or show it again where it is hidden.
 *
 * Not cancelable: the overlay hides nothing itself.
 */
export class HelixBlockHideEvent extends CustomEvent<BlockDetail> {
  static readonly eventName = 'helix-block-hide'

  constructor(detail: BlockDetail) {
    super(HelixBlockHideEvent.eventName, {
      bubbles: true,
      cancelable: false,
      composed: true,
      detail,
    })
  }
}
