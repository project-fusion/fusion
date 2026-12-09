/** Detail of the Edit Overlay's block events: the block a tool acts on. */
export interface BlockDetail {
  /** The `value` of the outline whose tool was pressed. */
  value: string
}

/** Detail of `helix-block-add`: where the new block goes. */
export interface BlockAddDetail extends BlockDetail {
  /**
   * The place the new block takes, counting from 0 among the overlay's
   * blocks: one after the block whose add button was pressed.
   */
  index: number
}
