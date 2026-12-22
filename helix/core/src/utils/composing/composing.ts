/** What a key press says about an input method. */
export interface ComposingPress {
  isComposing: boolean
  keyCode: number
}

/**
 * Whether a key press belongs to an input method rather than to the control,
 * as the Enter that accepts a Japanese, Chinese or Korean word does.
 *
 * **Both are read because Safari ends the composition first.** Its `keydown`
 * for that Enter has `isComposing` false and `keyCode` 229, the code every
 * browser gives a key an input method took. Reading `isComposing` alone sends
 * a half-written message there.
 */
export const composing = (press: ComposingPress): boolean =>
  press.isComposing || press.keyCode === 229
