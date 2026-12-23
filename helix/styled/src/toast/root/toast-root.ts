import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessToast } from '@fusion.dev/helix-headless/toast'
import type { CSSResultGroup } from 'lit'
import '../../button/index.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './toast-root.generated.css.js'

/**
 * @summary The region that holds toast messages, and the only element that announces them.
 *
 * @description
 * Fixed to the window, in the top layer. The region spans a whole edge, so it
 * ignores the pointer and only the messages receive clicks. Content beside a
 * message stays clickable.
 *
 * Because the stack is in the top layer, an ancestor with `transform`,
 * `filter`, `contain`, or `overflow: hidden` does not move or clip it, and a
 * message that arrives while a modal dialog is open shows above the dialog.
 * Its actions cannot be pressed until the dialog closes, so for a message with
 * an action, render a second region inside the dialog. Below a window of 30rem,
 * each message takes the whole width of the stack.
 *
 * At most 3 messages show at once, the newest always among them, and
 * `max-visible` sets another number. An older message with a `duration` leaves
 * early to make room. An error, a message with no `duration`, and a message
 * with an action wait behind with their time stopped, and come back. The stack
 * says how many are waiting, such as "2 more".
 *
 * @since 0.1.0
 * @status stable
 * @category overlays
 * @aliases Toaster, Snackbar
 * @use A confirmation of something you just did, such as saving a change.
 * @instead callout - A message that must stay until it is read.
 * @instead announcement - News for the whole site.
 * @anatomy region
 * @anatomy item
 * @practice {undo} Do an action that can be undone, then call `undoable()`. - The message holds an Undo button and shows for 8 seconds, which replaces a confirmation dialog.
 * @practice Say one message for one action, however many things it changed. - "12 pages published" is read at a glance, and twelve messages push each other out of a stack that shows 3.
 * @practice Call `add()` from a page with no framework state, with an `id` for a message that a later one replaces. - "Uploading" becomes "Uploaded" in its place. A message is removed once it is dismissed, and the messages you render stay yours.
 * @documentation https://fusion.dev/design/components/toast
 *
 * @cssproperty --toast-gap - Space between one message and the next.
 * @cssproperty --toast-inline-size - Width of a message, 22rem unless set, and the whole width of the stack below a window of 30rem.
 * @cssproperty --toast-inset - Distance from the edges of the window.
 */
@customElement('helix-toast')
export class HelixToast extends HelixHeadlessToast {
  /* So `add()` appends `helix-toast-item`, which this tier draws, and not the
     headless message. */
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [liveStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-toast': HelixToast
  }
}
