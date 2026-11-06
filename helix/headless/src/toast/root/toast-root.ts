import {
  animationsFinished,
  animationsSettled,
  ariaChord,
  chordParts,
  customElement,
  DelayController,
  deepActiveElement,
  deepContains,
  FocusScopeController,
  focusableElements,
  formatWords,
  HelixElement,
  hostAria,
  internalsOf,
  keepAbove,
  keyClaimed,
  keyNames,
  matchesChord,
  numberConverter,
  onApple,
  onModalOpen,
  type Raised,
  registerShortcut,
  scrollHolders,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import '../../button/index.js'
import { joinSaid, messageWords } from '../words.js'
import { type Lent, lend, topModal } from './toast-lend.js'

/** How many messages show at once where a page does not say. */
const MOST = 3

/** The least time between two polite announcements, in milliseconds, and how long one stays. */
const BREATH = 1000

/**
 * @summary The region that holds toast messages, and the only element that announces them.
 *
 * @description
 * The region and its items are one family because a live region must be in the
 * document before a message is added to it. Assistive technology often does not
 * announce a region that arrives already holding its message. `Radio.Group` is
 * part of its family for the same reason.
 *
 * **The region is a landmark named by `label`, and it says each message once
 * as it arrives**: a `danger` message assertively, and every other one
 * politely. It says the word for the tone, the heading, the description and
 * the text, and not the actions, through two live regions of its own, the
 * `live` parts, which it empties again a moment later. The stack itself is not
 * a live region, so a message is never said twice, and changing the words of a
 * message already showing says nothing. Each message is an `alertdialog` named
 * by its words, so a reader who moves into the stack hears which message they
 * are on.
 *
 * **`hotkey` takes focus to the stack and back**, F8 unless you set it, and
 * `label` says which key: `{hotkey}` in it is filled in, so the default name
 * is "Notifications (F8)". Pressed while focus is in the stack, it gives focus
 * back to where it was.
 *
 * **The region never creates or removes items.** You render items and remove
 * them. An item requests closing with a cancelable `helix-dismiss` event. A
 * dismissed item hides itself and stays in the DOM, so your framework's state
 * and the DOM stay in sync. It hides on its own unless you set `open`, which
 * makes the state yours.
 *
 * The message `add()` appends is of the region's own tier, and is removed once
 * it has finished leaving. A touch
 * or a pen swipes a message away toward the edge the stack sits at, the end
 * of the line unless `placement` puts it at the start, or toward the edge
 * `swipe-direction` names.
 *
 * Command+Z (Control+Z elsewhere) undoes an `undoable()` action while its
 * message shows, and a screen reader hears which keys do. Keep a confirmation
 * for an action that cannot be taken back or that reaches someone else, such
 * as sending or paying.
 *
 * **Every message's timer waits while a pointer or focus is in the stack**, as
 * React Aria's and Radix's regions do, so a reader moving from one message to
 * the next does not lose the one behind them.
 *
 * **The stack is in the top layer.** The `region` part is a `popover="manual"`
 * shown while a message is showing, and shown again above a modal dialog that
 * opened after it, and above a modal `Dialog`, `Drawer` or `Lightbox` that
 * opened while it showed. Position the `region` part, which is the box in the
 * top layer. While a modal is open, the browser makes everything outside it
 * inert, the stack included, so a press on a message reaches nothing under it.
 * Render a second region inside the modal for a message with an action.
 * The stack moves off the modal's surface, above, below or beside it by its own inset,
 * and is hidden while the window has no room outside the surface. Where the
 * browser has `ariaNotify`, a message that arrives then is announced through
 * it.
 *
 * When a message with focus inside it is dismissed, focus moves to the next
 * message, then the one before it, then back to where it was before it entered
 * the stack.
 *
 * **At most `max-visible` messages show at once, 3 unless you set it, and the
 * newest is always one of them.** An older one makes way: first a message with
 * a `duration`, which leaves as it would when its time ran out; then an error
 * or a message with no `duration`; and last a message with an action. An error,
 * a message with no `duration` and one with an action are never lost: each
 * waits behind with its timer stopped, has `:state(waiting)`, and comes back
 * once there is room. The `more` part says how many are waiting. A message a
 * pointer or focus is on stays, and where every place is held that way, the
 * new message waits.
 *
 * **A burst is not read out as a backlog.** An error is said at once. Every
 * other message is said at most once a second, with the ones that arrived
 * since, and one that has already left is not said.
 *
 * **Keyboard.**
 *
 * | Key | What it does |
 * |---|---|
 * | Command+Z, or Control+Z elsewhere, or your `undo-keys` | Undoes the newest message `undoable()` made, while it shows, while focus is not in a text field, and where the app has not handled the key. |
 * | F8, or your `hotkey` | Moves focus to the first control in the stack, and back to where it was when pressed in the stack. |
 * | Tab, Shift+Tab | Moves between the controls of the messages. |
 * | Escape | Dismisses the message holding focus. Focus moves to the next message, then the one before it, then back to where it was. |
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
 * @slot - The messages.
 *
 * @event {HelixDismissEvent} helix-dismiss - A message is being dismissed, by its control or by its timer. The message sends it, and you can listen for it on the region. Cancelable: canceling it keeps the message.
 *
 * @csspart live - The two regions that say each message as it arrives, a polite `status` and an assertive `alert`, inside the stack. Empty at rest, and hide them with the standard clip, never `display: none`.
 * @csspart more - The count of the messages waiting behind, at the far end of the stack. It is there only while one waits.
 * @csspart region - The stack the messages are in. It is in the top layer while a message shows, and takes focus from `hotkey` where no message holds a control.
 */
@customElement('helix-headless-toast')
export class HelixHeadlessToast extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-toast': { fallbackLabel: 'Benachrichtigungen ({hotkey})' } })`.
   * A message's own words are under `helix-toast-item`.
   */
  static words = 'helix-toast'

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Notifications ({hotkey})'

  /**
   * The key that takes focus to the stack and back, such as `F8` or `Alt+T`:
   * keys joined by `+`, the last one the key, as `Announcement`'s `hotkey`
   * reads them: `mod` is Command on Apple devices and Control elsewhere.
   * Empty turns it off.
   */
  @property()
  hotkey = 'F8'

  /** What the hotkey does, as a list of the page's shortcuts says it. */
  @words
  @property({ attribute: 'hotkey-label' })
  hotkeyLabel = 'Go to notifications'

  /**
   * Accessible name for the region, with `{hotkey}` filled in. Translate it with
   * the rest of your interface.
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /**
   * How many messages show at once, at least 1. The newest always shows. Past
   * that many, an older message with a `duration` leaves early, and an error,
   * a message with no `duration` or one with an action waits behind until
   * there is room.
   */
  @property({ attribute: 'max-visible', converter: numberConverter('max-visible', MOST) })
  maxVisible: number = MOST

  /** What the count of waiting messages says, where `{count}` is how many there are. */
  @words
  @property({ attribute: 'more-label' })
  moreLabel = '{count} more'

  /**
   * Which corner or edge the stack sits at.
   *
   * Named here rather than on each message, because where a page puts its
   * toasts is a fact about the page: a stack whose members disagreed about
   * where they were would not be a stack.
   *
   * **Six corners in one word, where `Carousel` splits the same question in
   * two.** That family takes a placement and an alignment, and argues at its own
   * declaration that one attribute naming both facts multiplies rather than
   * composing. It is right there and wrong here, and the difference is the
   * shape of the product. A carousel's is ragged: its `overlay` belongs to no
   * edge at all, and its two groups of chrome move independently, shipping
   * different defaults so they do not land on each other, which is what makes
   * rewriting one to move the other a real cost. A stack's is two edges by
   * three alignments, every pair real and every pair named this way by every
   * toast a reader has already met. Fusing spells the domain out and loses
   * nothing; a stack has one position and takes it once.
   *
   * **Optional, and bottom-end is the absence of it.** Reflecting *and*
   * defaulting is the pair that writes onto a host: every toast region anybody
   * rendered would gain a `placement="bottom-end"` nobody typed, which a React
   * consumer's server markup does not have. A sheet carries the resting
   * arrangement in its own `:host` rule and the selectors describe only the
   * departures, which is what `orientation` does.
   */
  @property({ reflect: true })
  placement?:
    | 'bottom-center'
    | 'bottom-end'
    | 'bottom-start'
    | 'top-center'
    | 'top-end'
    | 'top-start'

  /**
   * The edge a touch or a pen swipes a message toward to dismiss it: `end`,
   * the end of the line, or `start`, `top`, or `bottom`. Unset is the inline
   * edge the stack sits at: `start` for a `placement` ending in `start`, and
   * `end` for every other.
   */
  @property({ attribute: 'swipe-direction' })
  swipeDirection?: 'bottom' | 'end' | 'start' | 'top'

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* On the host through internals, so the region is a landmark to anything
       walking the light DOM as well as to a screen reader, and so nothing is
       written onto the host as an attribute a server's markup never had. */
    /* A landmark, so a reader finds the stack among the page's regions, and a
       live region as well, which a region may be. */
    /* **A landmark and not a live region.** The stack was a polite one and a
       `danger` message an assertive one inside it, so a danger message was
       news to both and could be said twice. The two `live` parts say each
       arrival once instead, in the voice its tone asks for. */
    hostAria(internalsOf(this), {
      label: formatWords(this, this.label ? 'label' : 'fallbackLabel', { hotkey: this.hotkey }),
      role: 'region',
    })
  }

  /** What the polite region is saying. */
  @state()
  private said = ''

  /** What the assertive region is saying. */
  @state()
  private urgent = ''

  /* The regions are emptied a moment after they speak, so a reader moving
     through the stack meets each message once, in the message. */
  private readonly hush = new DelayController(this, { renders: false })

  /** The messages a screen reader has heard, or that arrived while none could. */
  private readonly told = new WeakSet<Element>()

  /** The messages to say, in the order they arrived. */
  private readonly untold = new Set<HTMLElement>()

  /** Whether a frame is already coming to say them. */
  private filling = false

  /** When the last polite message was said. */
  private spokeAt = Number.NEGATIVE_INFINITY

  /* Runs until a polite message may be said again. */
  private readonly breath = new DelayController(this, { renders: false })

  /**
   * Says messages that have just arrived, each once: `danger` ones assertively
   * and at once, and the others politely, no more than once every `BREATH`.
   * The ones that arrive in between are said together at the end of it, so a
   * burst is a sentence or two and not a list read long after it matters.
   *
   * Kept as messages and turned into words only as they are said, because by
   * then some have left, and because the accessibility tree is built once a
   * frame: two messages that arrive in separate tasks of one frame would each
   * overwrite the region, and only the second would be heard.
   */
  private tell(arrived: readonly Node[]): void {
    const showing = this.showing
    for (const one of arrived) {
      /* An error is news even from behind the stack. */
      if (
        one instanceof HTMLElement &&
        one.parentElement === this &&
        !this.told.has(one) &&
        (showing.includes(one) || (isDanger(one) && isOpen(one)))
      ) {
        this.untold.add(one)
      }
    }
    this.speak()
  }

  /** Brings the next frame that says something, now or once a breath has passed. */
  private speak(): void {
    if (this.filling || this.untold.size === 0) {
      return
    }
    const rest = this.spokeAt + BREATH - Date.now()
    if (rest > 0 && ![...this.untold].some(isDanger)) {
      if (!this.breath.pending) {
        this.breath.start(rest, () => this.speak())
      }
      return
    }
    this.filling = true
    /* Emptied first and filled a frame later, so a message with the same words
       as the one before is still a change, and so a region the stack has just
       shown is in the accessibility tree before its words land. */
    this.said = ''
    this.urgent = ''
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => this.fill())
    } else {
      this.fill()
    }
  }

  /** Puts the words in the regions, or through `ariaNotify` where a modal has made them inert. */
  private fill(): void {
    this.filling = false
    const due = Date.now() - this.spokeAt >= BREATH
    const said: string[] = []
    const urgent: string[] = []
    for (const one of [...this.untold]) {
      const danger = isDanger(one)
      if (!danger && !due) {
        continue
      }
      this.untold.delete(one)
      /* Gone already, or gone behind, and then it is said when it is back. */
      if (one.parentElement !== this || !isOpen(one) || (!danger && this.held.has(one))) {
        continue
      }
      this.told.add(one)
      const words = this.wordsOf(one)
      if (words !== '') {
        ;(danger ? urgent : said).push(words)
      }
    }
    if (said.length > 0) {
      this.spokeAt = Date.now()
    }
    if (this.blocked()) {
      this.notify(urgent, 'high')
      this.notify(said, 'normal')
    } else if (said.length > 0 || urgent.length > 0) {
      this.said = joinSaid(said)
      this.urgent = joinSaid(urgent)
      this.hush.start(BREATH, () => {
        this.said = ''
        this.urgent = ''
      })
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(fill)
    } else {
      fill()
    }
  }

  /**
   * Says the messages that have just arrived: through the regions, or through
   * `ariaNotify` where a modal dialog has made them inert.
   */
  private tell(added: readonly Node[]): void {
    const showing = this.showing
    const arrived = added.filter(
      (one): one is HTMLElement => one instanceof HTMLElement && showing.includes(one),
    )
    if (arrived.length === 0) {
      return
    }
    if (this.lent === undefined && this.blocked()) {
      this.notify(arrived)
    } else {
      this.announce(arrived)
    }
  }

  /** The element focus came from when it entered the stack. */
  private focusOrigin: HTMLElement | undefined

  /* Where the hotkey takes focus: the first control in a showing message, or
     the stack itself. */
  private readonly scope = new FocusScopeController(this, {
    /* Each message's own way in, its dismiss control or the first thing in it
       that takes focus, since a message's control is in its shadow root. */
    contents: () =>
      this.showing.flatMap((one) => {
        const target = focusTarget(one)
        return target ? [target] : []
      }),
    surface: () => this.region,
  })

  /** Takes focus to the stack and back, on `hotkey`. */
  private readonly handleHotkey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || !matchesChord(event, this.hotkey, onApple())) {
      return
    }
    if (this.scope.holdsFocus) {
      event.preventDefault()
      this.scope.leave()
      return
    }
    if (this.showing.length > 0) {
      event.preventDefault()
      this.scope.enter()
    }
  }

  /**
   * What a message `undoable()` made says after its own words, with `{keys}`
   * for the chord that undoes it, spoken as words.
   */
  @words
  @property({ attribute: 'undo-hint' })
  undoHint = 'Press {keys} to undo.'

  /**
   * The keys that undo the newest message `undoable()` made, as `hotkey`
   * reads them. Empty turns them off, for an app whose own undo holds them,
   * and leaves the Undo button. A key the app already handled, by calling
   * `preventDefault()`, is left to it.
   */
  @property({ attribute: 'undo-keys' })
  undoKeys = 'mod+z'

  /** The words on the Undo button of a message `undoable()` made. */
  @words
  @property({ attribute: 'undo-label' })
  undoLabel = 'Undo'

  /** The words said after each message `undoable()` made: the key that undoes it. */
  private readonly hints = new WeakMap<Element, string>()

  /** The undoable messages not yet settled, oldest first, each with what undoes it and what keeps it. */
  private readonly undoables: Array<{ item: Element; keep: () => void; undo: () => void }> = []

  /**
   * Shows that an action happened and offers to undo it, which is the pattern
   * that replaces a confirmation dialog for an action that can be taken back.
   *
   * Do the action first, then call this. The message holds an Undo button,
   * shows for `duration` (8 seconds by default, and paused while a pointer or
   * focus is in the stack), and `undo-keys`, Command+Z or Control+Z by
   * default, does what the button does while it shows, unless a text field
   * has focus. A screen reader hears the message and then which keys undo it.
   *
   * `undo` runs if the reader undoes, and `commit` runs if the message closes
   * any other way, for an app that holds the real deletion back until then.
   * The promise settles to `undone` or `kept` accordingly.
   *
   * **It is the last message to make way in a full stack**, and it waits behind
   * with its time stopped, so it always shows for all of it and is never kept
   * early.
   *
   * **A message that is never closed is kept.** `commit` runs as the region
   * leaves the page, as on a route change, and as the page itself is hidden
   * to be closed or reloaded. A browser can end a page without either, so a
   * server holding a deletion back finishes it on a timeout of its own too.
   */
  undoable(
    message: string,
    options: {
      commit?: () => void
      duration?: number
      heading?: string
      tone?: 'danger' | 'info' | 'success' | 'warning'
      undo: () => void
    },
  ): Promise<'kept' | 'undone'> {
    const tier = (this.constructor as typeof HelixElement).tier
    const apple = onApple()
    const keys = this.undoKeys
    const button = document.createElement(`${tier}button`)
    button.textContent = this.undoLabel
    if (keys !== '') {
      button.setAttribute('aria-keyshortcuts', ariaChord(keys, apple))
    }
    const item = this.add(message, {
      action: button,
      duration: options.duration ?? 8000,
      ...(options.heading === undefined ? {} : { heading: options.heading }),
      ...(options.tone === undefined ? {} : { tone: options.tone }),
    })
    if (keys !== '') {
      const names = keyNames(chordParts(keys), apple)
      this.hints.set(
        item,
        formatWords(this, 'undoHint', { keys: names.spoken || names.keys.join(names.separator) }),
      )
    }
    return new Promise((resolve) => {
      let settled = false
      const unregister =
        keys === ''
          ? () => {}
          : registerShortcut({
              keys: () => keys,
              label: () => this.undoLabel,
              owner: item,
            })
      const finish = (how: 'kept' | 'undone'): void => {
        unregister()
        button.removeEventListener('click', undo)
        item.removeEventListener('helix-dismiss', closed)
        const at = this.undoables.findIndex((one) => one.item === item)
        if (at >= 0) {
          this.undoables.splice(at, 1)
        }
        resolve(how)
      }
      const undo = (): void => {
        if (settled) {
          return
        }
        /* Before it runs, since what it runs can take the region off the page,
           which keeps every message not yet settled. One that throws undid
           nothing, so the reader can try again, unless the message has gone
           with the region. That one settles, and never commits what the reader
           asked to undo. */
        settled = true
        try {
          options.undo()
        } catch (error) {
          if (item.isConnected) {
            settled = false
          } else {
            finish('undone')
          }
          throw error
        }
        finish('undone')
        ;(item as Element & { dismiss?: () => boolean }).dismiss?.()
      }
      /* Closed by its timer, its own dismiss control, a swipe or Escape: what
         was done stands. A canceled dismissal leaves the message showing. */
      const keep = (): void => {
        if (!settled) {
          settled = true
          try {
            options.commit?.()
          } finally {
            finish('kept')
          }
        }
      }
      const closed = (event: Event): void => {
        if (event.defaultPrevented) {
          return
        }
        queueMicrotask(() => {
          if (!event.defaultPrevented) {
            keep()
          }
        })
      }
      button.addEventListener('click', undo)
      item.addEventListener('helix-dismiss', closed)
      this.undoables.push({ item, keep, undo })
    })
  }

  /** Keeps every undoable message, showing or waiting behind, as the region or the page goes. */
  private keepAll(): void {
    for (const one of [...this.undoables]) {
      try {
        one.keep()
      } catch (error) {
        /* The others are still to be kept, and the page is going. */
        reportError(error)
      }
    }
  }

  private readonly handlePageHide = (): void => {
    this.keepAll()
  }

  /**
   * Undoes the newest undoable message showing on `undo-keys`, unless a field
   * or the app has the keystroke. One waiting behind is out of sight, so the
   * keys leave it until it is back.
   */
  private readonly handleUndo = (event: KeyboardEvent): void => {
    const newest = this.undoables.filter((one) => !this.held.has(one.item)).at(-1)
    if (
      !newest ||
      this.undoKeys === '' ||
      event.defaultPrevented ||
      keyClaimed(event) ||
      !matchesChord(event, this.undoKeys, onApple())
    ) {
      return
    }
    event.preventDefault()
    newest.undo()
  }

  /** What a message says as it arrives, with the key that undoes it where it has one. */
  private wordsOf(item: Element): string {
    const hint = this.hints.get(item)
    return hint ? joinSaid([messageWords(item), hint]) : messageWords(item)
  }

  /**
   * Messages `add()` made, which are the region's to remove, each with what a
   * later one has to match to take its place.
   */
  private readonly made = new WeakMap<Element, string | undefined>()

  /** Messages `add()` has just given new words, which arrive again. */
  private readonly renewed = new Set<HTMLElement>()

  /**
   * Shows a message from script, and returns the element.
   *
   * The message is the region's own tier of `Toast.Item`, appended to the
   * stack, holding `message` as its text. The region removes it once it has
   * been dismissed and has finished leaving, which is the one case where it
   * removes anything: a message you render stays yours.
   *
   * `heading` gives the message a title, which names it, and `message` becomes
   * the line of detail under it. `action` is an element for the message's
   * `actions` slot, such as an Undo button you have wired up.
   *
   * **`id` names the message, so a later one takes its place**: "Uploading"
   * and then "Uploaded" with one `id` are one message, whose words, tone,
   * action and time are the later one's. The `id` is the region's own and is
   * not written on the element. Without one, a message with the same words,
   * heading and tone as one still there updates it in the same way, unless it
   * has an action, since two actions are two things to do. A message updated
   * returns the element it already had, counts as the newest, and is said
   * again.
   */
  add(
    message: string,
    options: {
      action?: Element
      dismissible?: boolean
      duration?: number
      heading?: string
      id?: string
      tone?: 'danger' | 'info' | 'success' | 'warning'
    } = {},
  ): HTMLElement {
    /* First, so an action that is not an element throws before anything has changed. */
    options.action?.setAttribute('slot', 'actions')
    const tier = (this.constructor as typeof HelixElement).tier
    const match =
      options.id === undefined
        ? options.action
          ? undefined
          : JSON.stringify([message, options.heading, options.tone])
        : `#${options.id}`
    const there =
      match === undefined
        ? undefined
        : [...this.children].find(
            (one) => isOpen(one) && !isLeaving(one) && this.made.get(one) === match,
          )
    const item = (there ?? document.createElement(`${tier}toast-item`)) as HTMLElement
    /* Focus first, onto the stack itself: a browser does not say that a focused
       element was removed the same way as another, and the stack would let go
       of its timers, or fit itself, halfway through this change. */
    const refocus = there !== undefined && this.holdFocus(item, options.dismissible ?? true)
    item.replaceChildren()
    if (options.heading === undefined) {
      item.textContent = message
    } else {
      item.append(slotted('heading', options.heading), slotted('description', message))
    }
    if (options.action) {
      item.append(options.action)
    }
    write(item, 'tone', options.tone)
    write(item, 'duration', options.duration?.toString())
    item.toggleAttribute('dismissible', options.dismissible ?? true)
    this.made.set(item, match)
    if (there === undefined) {
      this.append(item)
      return item
    }
    ;(item as HTMLElement & { renew?: () => void }).renew?.()
    /* The newest again, and news again. The words that changed bring the
       watcher, which finds it here. */
    this.arrivals.delete(item)
    this.asked.delete(item)
    this.told.delete(item)
    this.renewed.add(item)
    if (refocus) {
      void this.returnFocus(item, options.action)
    }
    return item
  }

  /**
   * Moves focus from what a message is about to lose onto the stack, and
   * returns whether it did.
   */
  private holdFocus(item: HTMLElement, dismissible: boolean): boolean {
    const active = deepActiveElement()
    const going =
      [...item.children].some((one) => deepContains(one, active)) ||
      (!dismissible && deepContains(item, active))
    if (going) {
      this.region?.focus({ preventScroll: true })
    }
    return going
  }

  /**
   * Gives focus to what a changed message has now: its new action, or else its
   * dismiss control. With neither, focus goes back to where it was before the
   * stack.
   */
  private async returnFocus(item: HTMLElement, action: Element | undefined): Promise<void> {
    await (item as Partial<{ updateComplete: Promise<unknown> }>).updateComplete
    /* The reader has moved it since. */
    const active = deepActiveElement()
    if (active !== null && active !== document.body && active !== this.region) {
      return
    }
    const target = action ? focusableElements(item)[0] : undefined
    const next = target ?? focusTarget(item) ?? this.focusOrigin
    if (next?.isConnected) {
      next.focus()
    } else {
      this.region?.blur()
    }
  }

  /** Removes a message `add()` made, once it has hidden and finished leaving. */
  private sweep(): void {
    for (const one of [...this.children]) {
      /* Closed, and not merely waiting under `max-visible`. */
      if (!(one instanceof HTMLElement) || isOpen(one) || !one.hidden || !this.made.has(one)) {
        continue
      }
      this.made.delete(one)
      void animationsFinished(one).then(() => one.remove())
    }
  }

  /** Watches the messages arrive and hide, to raise or lower the stack. */
  private watcher: MutationObserver | undefined

  /** The messages that are showing, in order. */
  private get showing(): HTMLElement[] {
    return [...this.children].filter(
      (one): one is HTMLElement => one instanceof HTMLElement && !one.hidden && !this.held.has(one),
    )
  }

  /** Whether a pointer is over the stack. */
  private pointerIn = false

  /** Whether focus is in the stack. */
  private focusIn = false

  /**
   * Tells every message whether the stack holds its timer and which way it
   * swipes, which only the region knows.
   */
  private inform(): void {
    const held = this.pointerIn || this.focusIn
    for (const one of this.children) {
      const item = one as HTMLElement & { regionHeld?: boolean; swipeToward?: string }
      if (!('regionHeld' in item)) {
        continue
      }
      if (item.regionHeld !== held) {
        item.regionHeld = held
      }
      const toward = this.swipeDirection ?? (this.placement?.endsWith('start') ? 'start' : 'end')
      if (item.swipeToward !== toward) {
        item.swipeToward = toward
      }
    }
  }

  private readonly handlePointerEnter = (): void => {
    this.pointerIn = true
    this.inform()
  }

  private readonly handlePointerLeave = (): void => {
    this.pointerIn = false
    this.pointed = undefined
    this.inform()
    this.restack()
  }

  /** The message a pointer is on, which stays where it is. */
  private pointed: Element | undefined

  private readonly handlePointerOver = (event: PointerEvent): void => {
    this.pointed = event
      .composedPath()
      .find((one): one is Element => one instanceof Element && one.parentElement === this)
  }

  /** Focus leaving the stack, and not moving between its messages. */
  private readonly handleFocusOut = (event: FocusEvent): void => {
    const next = event.relatedTarget
    if (next instanceof Node && deepContains(this, next)) {
      return
    }
    this.focusIn = false
    this.inform()
    this.restack()
  }

  /** The messages `max-visible` holds back. */
  private readonly held = new WeakSet<Element>()

  /** How many messages are held back, which the `more` part says. */
  @state()
  private behind = 0

  /**
   * The order the messages arrived in. The page decides where in the stack a
   * message goes, so its place there does not say which is the newest.
   */
  private readonly arrivals = new WeakMap<Element, number>()

  /** How many messages have arrived. */
  private arrived = 0

  /** Messages asked to leave early that a page kept, which are not asked again. */
  private readonly asked = new WeakSet<Element>()

  /** Whether a message would leave by itself, with nothing in it a reader must see or do. */
  private passing(one: HTMLElement): boolean {
    return (
      ((one as { duration?: number }).duration ?? 0) > 0 &&
      !isDanger(one) &&
      !hasAction(one) &&
      !this.asked.has(one)
    )
  }

  /**
   * Fits the stack to `max-visible`, and returns the messages with room again.
   *
   * The messages a reader is on keep their places, then the newest takes one,
   * and then the ones with an action, the ones that must be read and the ones
   * that would leave by themselves, the newer first in each. Of those without a
   * place, the last kind leaves and the others wait. A message that has been
   * dismissed takes no place.
   */
  private queue(): HTMLElement[] {
    const line = [...this.children].filter(
      (one): one is HTMLElement & { dismiss?: () => boolean; waiting?: boolean } =>
        one instanceof HTMLElement && isOpen(one),
    )
    for (const one of line) {
      if (!this.arrivals.has(one)) {
        this.arrived += 1
        this.arrivals.set(one, this.arrived)
      }
    }
    const age = (one: Element): number => this.arrivals.get(one) ?? 0
    /* The last to arrive, while it is still here. Once it has gone, none of the
       others is news, and the one with an action is the first back. */
    const newest = line.find((one) => age(one) === this.arrived)
    /* Read from the document: a window that loses its focus says `focusout`, and
       the message still has the focus its reader comes back to. */
    const active = deepActiveElement()
    const rank = (one: HTMLElement): number => {
      if (!this.held.has(one) && (one === this.pointed || deepContains(one, active))) {
        return 0
      }
      if (one === newest) {
        return 1
      }
      return hasAction(one) ? 2 : this.passing(one) ? 4 : 3
    }
    const places = Math.max(Number.isNaN(Number(this.maxVisible)) ? MOST : this.maxVisible, 1)
    const placed = new Set(
      line
        .map((one) => ({ age: age(one), one, rank: rank(one) }))
        .sort((a, b) => a.rank - b.rank || b.age - a.age)
        .slice(0, places)
        .map(({ one }) => one),
    )
    const released: HTMLElement[] = []
    let behind = 0
    for (const one of line) {
      let wait = !placed.has(one)
      if (wait && one !== newest && one.dismiss && this.passing(one)) {
        this.asked.add(one)
        one.dismiss()
        wait = isOpen(one)
      }
      if (wait) {
        behind += 1
        this.held.add(one)
      } else if (this.held.delete(one) && isOpen(one)) {
        released.push(one)
      }
      if ((one.waiting ?? false) !== wait) {
        one.waiting = wait
      }
    }
    this.behind = behind
    return released
  }

  /**
   * Lets go of the messages past `max-visible` that now have room, raises the
   * stack and says them, once each has shown.
   */
  private restack(): void {
    const released = this.queue()
    if (released.length === 0) {
      return
    }
    void Promise.all(
      released.map((one) => (one as Partial<{ updateComplete: Promise<unknown> }>).updateComplete),
    ).then(() => {
      this.place(released)
      this.tell(released)
    })
  }

  private get region(): HTMLElement | null {
    return this.partNamed('region')
  }

  /**
   * Puts the stack in the top layer while a message shows, and on top of it.
   *
   * Shown again once the region has moved into a modal, because the top
   * layer is ordered by when each element entered it, and when a message
   * arrives under a modal it could not move into. Only then, because showing
   * it again starts every message's entrance over.
   */
  private place(added: readonly Node[] = []): void {
    const showing = this.showing
    const raised = this.follow(showing.length > 0) && this.lent !== undefined
    const region = this.region
    if (!this.isConnected || !region || typeof region.showPopover !== 'function') {
      return
    }
    const open = popoverOpen(region)
    if (showing.length === 0) {
      if (open) {
        this.lowerWhenStill(region)
      }
      return
    }
    const arrived = added.filter(
      (one): one is HTMLElement => one instanceof HTMLElement && showing.includes(one),
    )
    const blocked = raised || (arrived.length > 0 && this.lent === undefined && this.blocked())
    if (open && blocked) {
      region.hidePopover()
    }
    if (!open || blocked) {
      region.showPopover()
    }
    this.clear()
  }

  /**
   * Moves the stack off a modal surface it would cover, or hides it where the
   * window has no room outside the surface.
   *
   * **The stack is inert under a modal**, so a press on a message passes
   * through it to what the modal holds. Measured at 390 by 844, two messages
   * stood over a bottom sheet's Delete at 288,779, and a tap on the message
   * fired Delete. The move that fits and is shortest wins: up or down past the
   * surface's edge, or sideways past it, keeping the stack's own inset from
   * the window's edge as its gap from the surface.
   */
  private clear(): void {
    const region = this.region
    if (!region) {
      return
    }
    const style = region.style
    const surfaces = this.showing.length > 0 && popoverOpen(region) ? this.modalSurfaces() : []
    if (surfaces.length === 0) {
      style.removeProperty('translate')
      style.removeProperty('visibility')
      return
    }
    /* Where the stack rests, read through any move still transitioning. */
    const [movedX = 0, movedY = 0] = getComputedStyle(region)
      .translate.split(' ')
      .map((one) => Number.parseFloat(one) || 0)
    const frame = region.getBoundingClientRect()
    const messages = this.showing.map((one) => one.getBoundingClientRect())
    const rest = {
      bottom: frame.bottom - movedY,
      left: Math.min(...messages.map((one) => one.left)) - movedX,
      right: Math.max(...messages.map((one) => one.right)) - movedX,
      top: frame.top - movedY,
    }
    const width = window.innerWidth
    const height = window.innerHeight
    const inlineGap = frame.left - movedX
    const blockGap = this.placement?.startsWith('top') ? rest.top : height - rest.bottom
    const meets = (box: Box, other: Box): boolean =>
      box.left < other.right &&
      box.right > other.left &&
      box.top < other.bottom &&
      box.bottom > other.top
    const moved = (x: number, y: number): Box => ({
      bottom: rest.bottom + y,
      left: rest.left + x,
      right: rest.right + x,
      top: rest.top + y,
    })
    if (!surfaces.some((one) => meets(rest, one))) {
      style.removeProperty('translate')
      style.removeProperty('visibility')
      return
    }
    const moves = surfaces.flatMap((one): [number, number][] => [
      [0, one.top - blockGap - rest.bottom],
      [0, one.bottom + blockGap - rest.top],
      [one.left - inlineGap - rest.right, 0],
      [one.right + inlineGap - rest.left, 0],
    ])
    const fits = moves
      .filter(([x, y]) => {
        const box = moved(x, y)
        return (
          box.top >= blockGap &&
          box.bottom <= height - blockGap &&
          box.left >= inlineGap &&
          box.right <= width - inlineGap &&
          !surfaces.some((one) => meets(box, one))
        )
      })
      .sort((one, other) => Math.abs(one[0] + one[1]) - Math.abs(other[0] + other[1]))
    const [move] = fits
    if (move) {
      /* Whole pixels, so the messages stay on the pixel grid they rest on. */
      style.setProperty('translate', `${Math.round(move[0])}px ${Math.round(move[1])}px`)
      style.removeProperty('visibility')
    } else {
      style.removeProperty('translate')
      style.setProperty('visibility', 'hidden')
    }
  }

  /**
   * The boxes of the open modal surfaces this stack is not inside: the
   * `<dialog>` of each `Dialog`, `Drawer` and `Lightbox` holding the page, and
   * an open modal `<dialog>` in the document.
   */
  private modalSurfaces(): Box[] {
    const surfaces: Element[] = []
    for (const holder of scrollHolders()) {
      const surface =
        holder instanceof HTMLDialogElement ? holder : holder.shadowRoot?.querySelector('dialog')
      if (surface && !deepContains(holder, this)) {
        surfaces.push(surface)
      }
    }
    try {
      const native = document.querySelector('dialog:modal')
      if (native && !deepContains(native, this)) {
        surfaces.push(native)
      }
    } catch {
      // A document that cannot parse `:modal` has no modal dialog to find.
    }
    return surfaces
      .map((one) => one.getBoundingClientRect())
      .filter((one) => one.width > 0 && one.height > 0)
  }

  /**
   * Keeps a press on a message from reaching what a modal holds under it.
   *
   * A message under a modal is inert, so the browser hands the press to the
   * element beneath. Taken in the capture phase on the window, before anything
   * on the page sees it. Read only while a modal makes the stack inert.
   */
  private readonly handleCoveredPress = (event: Event): void => {
    const point = 'changedTouches' in event ? (event as TouchEvent).changedTouches[0] : event
    if (!point || !('clientX' in point)) {
      return
    }
    const target = event.composedPath()[0]
    if (target instanceof Node && deepContains(this, target)) {
      return
    }
    if (!this.raised.covers(point.clientX, point.clientY) || !this.blocked()) {
      return
    }
    event.stopImmediatePropagation()
    if (event.cancelable) {
      event.preventDefault()
    }
  }

  /** Measures the stack again against a window that has changed size. */
  private readonly handleResize = (): void => {
    this.clear()
  }

  /**
   * Measures the stack against the modal surfaces once they have come to
   * rest. A bottom sheet rises into place, and measured while it moved, the
   * sheet's top was lower than where it stops.
   */
  private clearWhenStill(): void {
    this.clear()
    const surfaces = scrollHolders().map((holder) => holder.shadowRoot?.querySelector('dialog'))
    void Promise.all(surfaces.map((one) => animationsSettled(one))).then(() => this.clear())
  }

  /** The modal the region has moved into, and how it goes back. */
  private lent: { readonly into: HTMLDialogElement; readonly lent: Lent } | undefined

  /** Whether the region is moving, which its own leaving and arriving pass over. */
  private moving = false

  /**
   * Moves the region into the modal that opened last, while a message shows,
   * and back out once that modal closes. Returns whether it moved.
   */
  private follow(showing: boolean): boolean {
    const modal =
      showing || this.lent !== undefined ? topModal(this.lent?.lent.home ?? this) : undefined
    if (modal === this.lent?.into) {
      return false
    }
    this.moving = true
    try {
      this.lent?.into.removeEventListener('close', this.handleModalClose)
      this.lent?.lent.back()
      this.lent = undefined
      this.style.removeProperty('color-scheme')
      /* **Inverted where it goes**, as the page's stylesheet inverts it where
         it stands: that rule names `helix-toast` and does not reach inside
         the modal's shadow root, so the scheme it computes here goes along. */
      const scheme = this.hasAttribute('data-color-mode')
        ? ''
        : getComputedStyle(this).getPropertyValue('color-scheme')
      const lent = modal && lend(this, modal)
      if (modal && lent) {
        this.lent = { into: modal, lent }
        if (scheme !== '' && scheme !== 'normal') {
          this.style.setProperty('color-scheme', scheme)
        }
        modal.addEventListener('close', this.handleModalClose)
      }
    } finally {
      this.moving = false
    }
    return true
  }

  private readonly handleModalOpen = (): void => {
    this.place()
  }

  private readonly handleModalClose = (): void => {
    this.place()
  }

  /**
   * Takes the stack out of the top layer once the last message has finished
   * leaving. Hidden at once, the stack would cut the exit short.
   */
  private lowerWhenStill(region: HTMLElement): void {
    void animationsFinished(this).then(() => {
      if (this.showing.length === 0 && popoverOpen(region)) {
        region.hidePopover()
      }
    })
  }

  /**
   * Whether a modal dialog this stack is not inside is open, which makes the
   * stack inert.
   *
   * Two places to look: the modal `Dialog` and `Drawer` the scroll lock
   * records, whose `<dialog>` is in a shadow root, and an open modal `<dialog>`
   * in the document itself.
   */
  private blocked(): boolean {
    const holders = scrollHolders()
    try {
      const native = document.querySelector('dialog:modal')
      if (native) {
        holders.push(native)
      }
    } catch {
      // A document that cannot parse `:modal` has no modal dialog to find.
    }
    return holders.some((holder) => !deepContains(holder, this))
  }

  /**
   * Announces messages that arrived while the live region is inert.
   *
   * `ariaNotify` speaks without a live region in the accessibility tree, which
   * is the one channel left under a modal. A browser without it says nothing,
   * as it did before.
   */
  private notify(messages: readonly string[], priority: 'high' | 'normal'): void {
    const speaker = document as Document & {
      ariaNotify?: (announcement: string, options?: { priority?: 'high' | 'normal' }) => void
    }
    for (const one of messages) {
      speaker.ariaNotify?.(one, { priority })
    }
  }

  /** Remembers where focus came from when it enters the stack. */
  private readonly handleFocusIn = (event: FocusEvent): void => {
    const from = event.relatedTarget
    if (from instanceof HTMLElement && !deepContains(this, from)) {
      this.focusOrigin = from
    }
    if (!this.focusIn) {
      this.focusIn = true
      this.inform()
    }
  }

  /**
   * Keeps focus on the stack when the message holding it goes.
   *
   * Read after the item's update, because the dismissal is a request a
   * listener after this one can still refuse. A refused one leaves the
   * message, and focus with it. The stack is fitted first, so a message that
   * was waiting for this one's place can take the focus too.
   */
  private readonly handleDismiss = (event: Event): void => {
    const item = event.target
    if (!(item instanceof HTMLElement) || item.parentElement !== this) {
      return
    }
    if (!deepContains(item, deepActiveElement())) {
      return
    }
    void this.passFocus(item)
  }

  /** Moves focus from a dismissed message to the next, the one before, or where it came from. */
  private async passFocus(item: HTMLElement): Promise<void> {
    const line = [...this.children].filter((one) => one instanceof HTMLElement)
    const at = line.indexOf(item)
    const free = (): boolean => {
      const active = deepActiveElement()
      return !active || active === document.body || deepContains(item, active)
    }
    /* A microtask first: the item applies the dismissal after this event has
       been dispatched, and only then is there an update to wait for. */
    await Promise.resolve()
    await (item as Partial<{ updateComplete: Promise<unknown> }>).updateComplete
    if (!item.hidden || !free()) {
      return
    }
    this.restack()
    for (const next of [...line.slice(at + 1), ...line.slice(0, at).reverse()]) {
      await (next as Partial<{ updateComplete: Promise<unknown> }>).updateComplete
      if (!free()) {
        return
      }
      const target = next.hidden || this.held.has(next) ? null : focusTarget(next)
      if (target?.isConnected) {
        target.focus()
        return
      }
    }
    if (this.focusOrigin?.isConnected) {
      this.focusOrigin.focus()
    }
  }

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.moving) {
      return
    }
    this.unhearModals = onModalOpen(this.handleModalOpen)
    this.addEventListener('focusin', this.handleFocusIn)
    this.addEventListener('focusout', this.handleFocusOut)
    /* On the host, which a pointer enters through any message in the stack. */
    this.addEventListener('pointerenter', this.handlePointerEnter)
    this.addEventListener('pointerleave', this.handlePointerLeave)
    this.addEventListener('pointerover', this.handlePointerOver)
    this.addEventListener('helix-dismiss', this.handleDismiss)
    document.addEventListener('keydown', this.handleHotkey)
    document.addEventListener('keydown', this.handleUndo)
    window.addEventListener('pagehide', this.handlePageHide)
    window.addEventListener('resize', this.handleResize)
    for (const press of PRESSES) {
      /* Passive for `touchstart`, which would otherwise hold every scroll. */
      window.addEventListener(press, this.handleCoveredPress, {
        capture: true,
        passive: press === 'touchstart',
      })
    }
    this.lower = keepAbove(this.raised)
    this.unregister = registerShortcut({
      keys: () => this.hotkey,
      label: () => this.hotkeyLabel,
      owner: this,
    })
    this.watcher = new MutationObserver((records) => {
      const added = [...records.flatMap((record) => [...record.addedNodes]), ...this.renewed]
      this.renewed.clear()
      /* First, so a message past `max-visible` is held before it is shown or said. */
      this.restack()
      this.inform()
      this.place(added)
      this.tell(added)
      this.sweep()
    })
    this.watcher.observe(this, {
      /* `data-closed` as well, for a message dismissed while it waits, which
         was hidden already. */
      attributeFilter: ['data-closed', 'hidden'],
      attributes: true,
      childList: true,
      subtree: true,
    })
    if (this.hasUpdated) {
      /* Moved. The pointer and the focus did not come with it, and nothing
         watched the messages added on the way. */
      const all = [...this.children]
      this.renewed.clear()
      this.restack()
      this.inform()
      this.place(all)
      this.tell(all)
    }
  }

  /** Takes the hotkey off the page's list of shortcuts. */
  private unregister: (() => void) | undefined

  /** Stops keeping the stack above the modal surfaces opened after it. */
  private lower: (() => void) | undefined

  /** Stops hearing modals open. */
  private unhearModals: (() => void) | undefined

  /**
   * The stack as a box kept above every modal surface. A modal opened while a
   * message showed covered the stack with its backdrop until the next message
   * arrived, measured in Dialog and in Drawer, so the modal raises it again
   * once it has opened, and steps over a press that lands on a message. The
   * stack moves off the surface once it has opened and back once it lets go.
   */
  private readonly raised: Raised = {
    covers: (x, y) =>
      this.region?.style.visibility !== 'hidden' &&
      this.showing.some((one) => {
        const box = one.getBoundingClientRect()
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
      }),
    raise: () => {
      const region = this.region
      if (region && popoverOpen(region) && this.showing.length > 0) {
        region.hidePopover()
        region.showPopover()
      }
      this.clearWhenStill()
    },
    release: () => {
      this.clear()
    },
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    if (this.moving) {
      return
    }
    /* Taken out with the modal it had moved into: back to its own place,
       where that place is still on the page. */
    if (this.lent !== undefined) {
      this.lent.into.removeEventListener('close', this.handleModalClose)
      const { lent } = this.lent
      this.lent = undefined
      this.moving = true
      lent.back()
      this.style.removeProperty('color-scheme')
      this.moving = false
      if (this.isConnected) {
        this.place()
        return
      }
    }
    this.unhearModals?.()
    this.unregister?.()
    this.lower?.()
    window.removeEventListener('resize', this.handleResize)
    for (const press of PRESSES) {
      window.removeEventListener(press, this.handleCoveredPress, { capture: true })
    }
    this.keepAll()
    document.removeEventListener('keydown', this.handleUndo)
    window.removeEventListener('pagehide', this.handlePageHide)
    this.removeEventListener('focusin', this.handleFocusIn)
    this.removeEventListener('focusout', this.handleFocusOut)
    this.removeEventListener('pointerenter', this.handlePointerEnter)
    this.removeEventListener('pointerleave', this.handlePointerLeave)
    this.removeEventListener('pointerover', this.handlePointerOver)
    this.removeEventListener('helix-dismiss', this.handleDismiss)
    this.pointerIn = false
    this.pointed = undefined
    this.focusIn = false
    document.removeEventListener('keydown', this.handleHotkey)
    this.watcher?.disconnect()
    this.watcher = undefined
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.queue()
    /* On the page as it loaded, so these are not news, even back from behind. */
    for (const one of this.children) {
      if (!this.held.has(one)) {
        this.told.add(one)
      }
    }
    this.inform()
    this.place()
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('maxVisible')) {
      this.restack()
      this.place()
    }
    if (changed.has('swipeDirection') || changed.has('placement')) {
      this.inform()
    }
  }

  protected override render(): TemplateResult {
    /* The regions inside the stack, so they are in the top layer with it and
       take no place on the page. */
    return html`<div part="region" popover="manual" tabindex="-1"><slot></slot><span part="live" role="status">${this.said}</span><span part="live" role="alert">${this.urgent}</span>${
      this.behind > 0
        ? html`<div part="more">${formatWords(this, 'moreLabel', { count: this.behind })}</div>`
        : nothing
    }</div>`
  }
}

/** A box on the window, in the shape `getBoundingClientRect` gives. */
interface Box {
  bottom: number
  left: number
  right: number
  top: number
}

/** The presses a message under a modal keeps from what lies beneath it. */
const PRESSES = [
  'auxclick',
  'click',
  'contextmenu',
  'dblclick',
  'mousedown',
  'mouseup',
  'pointerdown',
  'pointerup',
  'touchend',
  'touchstart',
] as const

/** Whether a message is a `danger` one, which is said assertively. */
const isDanger = (item: HTMLElement): boolean =>
  ((item as HTMLElement & { tone?: string }).tone ?? item.getAttribute('tone')) === 'danger'

/** Whether a message is still here, showing or waiting. */
const isOpen = (item: Element): boolean => (item as { open?: boolean }).open !== false

/** Whether a message is being dismissed, and not yet closed. */
const isLeaving = (item: Element): boolean => (item as { leaving?: boolean }).leaving === true

/** Whether a message holds something to do, such as Undo. */
const hasAction = (item: Element): boolean =>
  [...item.children].some((one) => one.getAttribute('slot') === 'actions')

/** Sets an attribute, or takes it off where there is nothing to set. */
const write = (element: Element, name: string, value: string | undefined): void => {
  if (value === undefined) {
    element.removeAttribute(name)
  } else {
    element.setAttribute(name, value)
  }
}

/** Whether a popover is showing, asked where the selector may not parse. */
const popoverOpen = (region: HTMLElement): boolean => {
  try {
    return region.matches(':popover-open')
  } catch {
    return false
  }
}

/**
 * Where focus goes in a message: its dismiss control, or the first thing in
 * it that takes focus.
 */
const focusTarget = (item: HTMLElement): HTMLElement | null =>
  item.shadowRoot?.querySelector<HTMLElement>('[part="dismiss"]') ??
  focusableElements(item)[0] ??
  null

/** A block of words for one of a message's named slots. */
const slotted = (slot: string, words: string): HTMLElement => {
  const element = document.createElement('div')
  element.slot = slot
  element.textContent = words
  return element
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-toast': HelixHeadlessToast
  }
}
