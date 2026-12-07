/*
 * What the stage events carry: the shape of each one's `detail`.
 *
 * Types only, so this module is empty at runtime.
 */

import type { StageCornerInsets, StageInsets, StageSafeArea } from '../insets.js'

/** The space the panels take at each edge, and how far each corner's controls move. */
export interface StageInsetsDetail extends StageInsets {
  /** How far the controls in each corner of the canvas move to clear the panels, from where they rest. */
  corners: StageCornerInsets
}

/** The space one canvas keeps clear for the panels over it, at each physical edge. */
export type StageSafeAreaDetail = StageSafeArea
