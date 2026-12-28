import type { CellSelectDetail } from './details.js'

/**
 * The selected range of cells changed, under `selectable-cells`.
 *
 * Nothing asks first: a range changes no data, and a page that wants none
 * leaves the setting off.
 */
export class HelixCellSelectEvent extends CustomEvent<CellSelectDetail> {
  static readonly eventName = 'helix-cell-select'

  constructor(detail: CellSelectDetail) {
    super(HelixCellSelectEvent.eventName, {
      bubbles: true,
      cancelable: false,
      composed: true,
      detail,
    })
  }
}
