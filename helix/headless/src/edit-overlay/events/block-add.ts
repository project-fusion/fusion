import type { BlockAddDetail } from './details.js'

/**
 * The add button on a block's lower edge was pressed. Open your block picker
 * and add the block at `index`, after the block named by `value`.
 *
 * Not cancelable: the overlay adds nothing itself.
 */
export class HelixBlockAddEvent extends CustomEvent<BlockAddDetail> {
  static readonly eventName = 'helix-block-add'

  constructor(detail: BlockAddDetail) {
    super(HelixBlockAddEvent.eventName, {
      bubbles: true,
      cancelable: false,
      composed: true,
      detail,
    })
  }
}
