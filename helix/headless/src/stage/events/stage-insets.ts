import type { StageInsetsDetail } from './details.js'

/**
 * The space the stage's panels take at its edges changed: a panel arrived,
 * left, opened, or the stage was resized.
 *
 * **For a map or a graph to frame its places clear of the panels**, by padding
 * its camera or a fit by these figures. Each runs from the stage's edge to the
 * far side of the panels there, in pixels, so add your own margin to it. Sent
 * after the stage writes the same figures as `--stage-inset-*` on its canvas,
 * and only when one of them moved by a pixel or more.
 */
export class HelixStageInsetsEvent extends CustomEvent<StageInsetsDetail> {
  static readonly eventName = 'helix-stage-insets'

  constructor(detail: StageInsetsDetail) {
    super(HelixStageInsetsEvent.eventName, {
      bubbles: true,
      cancelable: false,
      composed: false,
      detail,
    })
  }
}
