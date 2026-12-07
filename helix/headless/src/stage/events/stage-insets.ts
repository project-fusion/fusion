import type { StageInsetsDetail } from './details.js'

/**
 * The space the stage's panels take changed: a panel arrived, left, opened,
 * or the stage was resized.
 *
 * Carries the space at each edge, from the stage's edge to the far side of
 * the panels there, in pixels, and `corners`, how far the controls in each
 * corner of the canvas move to clear the panels. Sent after the stage writes
 * the same figures as `--stage-inset-*` on its canvas, and only when one of
 * them moved by a pixel or more. **A map connected with `connectMap` pads its
 * camera by itself**, from the safe area the stage hands it, so do not add
 * these figures to its padding as well.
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
