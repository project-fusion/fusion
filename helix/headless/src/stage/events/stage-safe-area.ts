import type { StageSafeAreaDetail } from './details.js'

/**
 * The space one canvas keeps clear for the panels over it changed.
 *
 * **Sent to the canvas, and not to the page**: the stage sets `safeArea` on
 * each element in its default slot, measured against that element's own box
 * and held to half of each axis, and then sends this to it. `connectMap`
 * listens for it to pad the map's camera. Does not bubble.
 */
export class HelixStageSafeAreaEvent extends CustomEvent<StageSafeAreaDetail> {
  static readonly eventName = 'helix-stage-safe-area'

  constructor(detail: StageSafeAreaDetail) {
    super(HelixStageSafeAreaEvent.eventName, {
      bubbles: false,
      cancelable: false,
      composed: false,
      detail,
    })
  }
}
