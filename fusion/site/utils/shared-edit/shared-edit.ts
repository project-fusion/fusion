/*
 * Whose work a tool is showing, where its link can carry some.
 *
 * The code in a link is ours when it matches the example the link names, and
 * the visitor's own when this tab wrote it. Anything else came from whoever
 * made the link, so it waits for a press on Run and runs in the restricted
 * frame. Nothing in the link is asked which it is: a link can say anything.
 */

/** The code in the editor, or the code an example ships. */
export interface SandboxCode {
  css: string
  markup: string
}

/** Whether a link's code differs from the example it names. */
export const differs = (
  carried: { css: string | null; markup: string | null },
  original: SandboxCode,
): boolean =>
  (carried.markup !== null && carried.markup !== original.markup) ||
  (carried.css !== null && carried.css !== original.css)

/**
 * The history entry's state for an address this tab wrote, or none.
 *
 * It lasts through a reload and goes with the tab, so a reader who reloads
 * their own edit is not asked about it. Only a script of this site can set it:
 * an address opened from a link arrives with none.
 */
export const ownState = (own: boolean): { fusionOwn: true } | null =>
  own ? { fusionOwn: true } : null

/** Whether this tab wrote the address it is showing. */
export const isOwn = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && 'fusionOwn' in state && state.fusionOwn === true
