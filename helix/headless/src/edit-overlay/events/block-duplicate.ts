import type { BlockDetail } from './details.js'

/**
 * Duplicate was pressed in a block's tools. Copy the block named by `value`
 * into the place after it.
 *
 * Not cancelable: the overlay copies nothing itself.
 */
export class HelixBlockDuplicateEvent extends CustomEvent<BlockDetail> {
  static readonly eventName = 'helix-block-duplicate'

  constructor(detail: BlockDetail) {
    super(HelixBlockDuplicateEvent.eventName, {
      bubbles: true,
      cancelable: false,
      composed: true,
      detail,
    })
  }
}
