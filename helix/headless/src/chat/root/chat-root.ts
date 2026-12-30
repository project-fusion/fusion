import {
  assignSlot,
  auditChildren,
  auditName,
  ChildrenController,
  customElement,
  deepActiveElement,
  deepContains,
  drawIcon,
  drawNow,
  FollowEnd,
  firstControl,
  formatWords,
  HelixBeforePinEvent,
  HelixElement,
  HelixPinEvent,
  hostAria,
  internalsOf,
  MixinCollection,
  numberConverter,
  onUnlessFalse,
  type Rendered,
  repeat,
  reportRuntime,
  requestChange,
  SCROLLER_RULE,
  UpgradeController,
  VIRTUAL_RULE,
  VirtualizeController,
  whenHydrated,
  words,
  wordsConverter,
} from '@fusion.dev/helix-core'
import { arrowDown } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { keyed } from 'lit/directives/keyed.js'
/* `static-html`'s `html`, because a turn fed as data is drawn with the tier's
   own message tag, and an interpolated tag is a static value. */
import { html } from 'lit/static-html.js'
import { HelixHistoryEvent } from '../events/index.js'
import '../message/chat-message.js'
import type { HelixHeadlessChatMessage } from '../message/chat-message.js'
import { authorWords, TURN_WORDS, type TurnWords } from '../naming.js'

/**
 * The regions a consumer fills, in the order they are rendered.
 *
 * Named once because two things read the list: the manual assignment that puts
 * a child in the region its `slot` names, and the emptiness each region is
 * hidden on. Written out twice they go out of step.
 */
const REGIONS = ['header', 'actions', 'resume', 'status', 'composer'] as const

/** One turn handed over as data, which is what `turns` holds. */
export interface ChatTurn {
  /** When it was said, as anything `Date` parses. */
  at?: string
  /** Who said it: `me`, `them`, or a name the consumer styles. */
  author?: string
  /** Who said it, as a screen reader names the turn, as on `ChatMessage`. */
  authorLabel?: string
  /**
   * What identifies it across changes to the set.
   *
   * Without one a turn is known by the object it is, which holds while the
   * consumer keeps its objects and fails the moment it maps a fresh set from a
   * response: history then loads under the reader rather than above them.
   */
  key?: string
  /** What has happened to it, as on `ChatMessage`. */
  state?: 'failed' | 'sending' | 'sent' | 'streaming'
  /** What was said, as text. */
  text: string
}

/**
 * What a fed turn's parts are called a second time, while the turn is one a
 * stylesheet draws apart: `<part>-<state>`, as a state drawn on a part is, for
 * each part the styled tier draws differently from inside the message.
 *
 * **Only `me` has a name.** `author` is free text, so the plain names are
 * everyone else's.
 *
 * **Literal `inner: outer` lists**, because `helix component` reads them here
 * to hold each name to its prefix and its `@csspart`, and a name put together
 * from pieces is one no rule can read.
 */
const SECOND_NAMES = {
  author: {
    me: 'avatar: message-avatar-mine, body: message-body-mine, content: message-content-mine, message: message-mine, meta: message-meta-mine',
  },
  state: {
    failed: 'meta: message-meta-failed',
    sending: 'content: message-content-sending',
    streaming: 'content: message-content-streaming',
  },
} as const

/**
 * What `table` holds under `key`. Own keys only: `author` is free text, and a
 * turn by `constructor` would otherwise read the source of a function.
 */
const ownEntry = (
  table: Readonly<Record<string, string>>,
  key: string | undefined,
): string | undefined => (key !== undefined && Object.hasOwn(table, key) ? table[key] : undefined)

/** The names `key` adds from `table`, as the tail of an `exportparts` list. */
const secondNames = (table: Readonly<Record<string, string>>, key: string | undefined): string => {
  const names = ownEntry(table, key)
  return names === undefined ? '' : `, ${names}`
}

/** A turn as the announcer reads it, whichever way it was handed over. */
interface Heard {
  author: string | undefined
  /** Who wrote it, in words a reader can be told, or empty where there are none. */
  by: string
  failed: string
  id: unknown
  state: string | undefined
  text: string
}

/** Whether a turn has finished arriving, which is when it is worth saying. */
const settled = (turn: Heard): boolean => turn.state !== 'sending' && turn.state !== 'streaming'

/**
 * Whether a turn is news to the reader.
 *
 * Their own words are not, since they have just written them, unless those
 * words did not send: a failure is the one thing about their own turn a reader
 * has to be told.
 */
const newsworthy = (turn: Heard): boolean => turn.author !== 'me' || turn.state === 'failed'

/** What a turn says, without the controls and sources slotted beside it. */
const spoken = (message: Element): string =>
  [...message.childNodes]
    .filter((node) => !(node.nodeType === 1 && (node as Element).hasAttribute('slot')))
    .map((node) => node.textContent ?? '')
    .join('')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * Whether a drawn turn holds its message as it will be seen, and so can be
 * measured.
 *
 * **A turn's message renders a microtask after the turn is drawn**, and the
 * controller measures in the pass that draws it. Measured then, a turn was its
 * text alone: in Chromium, 16 pixels for a turn drawn at 55.5, and that height
 * stood for it until it was drawn again. Which turns were caught that way
 * depended on when `turns` arrived, before the element was connected or after,
 * so the same transcript set from a script and from a React prop measured
 * differently. A message that has not rendered yet keeps the estimate until a
 * later pass measures it.
 */
const drawnInFull = ({ element }: Rendered): boolean =>
  (element.firstElementChild as { hasUpdated?: boolean } | null)?.hasUpdated !== false

/**
 * @summary A conversation's turns in a scrolling transcript that keeps the user's place.
 *
 * @description
 * Chat has no positioning, no backdrop, and no trigger, so you can put it in
 * any container, such as a page, a sidebar, a modal, or a floating panel.
 *
 * The transcript stays pinned to the bottom, including while a streamed answer
 * grows, until the user scrolls more than `threshold` away from it.
 *
 * With `history` set to `more`, reaching the top fires `helix-history`. Set
 * `loading` while you fetch, then prepend the older turns. The turn the user
 * was reading stays in place on screen.
 *
 * The transcript is a `log`, the role for content added in order where the
 * newest matters most, and it answers the APG feed's keys. The `feed` role
 * reads its articles as a list from the top, with no newest end to stay
 * pinned to, so the log keeps the role a conversation has. While `loading` is
 * set or older turns load, the log carries `aria-busy`, as the APG asks of a
 * feed.
 *
 * **A conversation opening with nothing in it yet draws turns in outline.**
 * While `loading` is set and there are no turns, the log holds two placeholder
 * turns, one from `me` and a reply, drawn in a skeleton's fill where a
 * message's bubble would be, so the transcript has the shape a conversation
 * takes rather than a line of text that the first turns push away. They are
 * hidden from screen readers, which hear `loading-text`. A server, which
 * cannot know whether children will arrive, draws the line alone.
 *
 * The log is `aria-live="off"`. A separate status region announces each new
 * turn once, when it has finished arriving. It skips the user's own turns
 * unless they failed to send, turns loaded as history, and the turns already
 * there when the transcript opened. A turn is said with its author first, such
 * as "Ada: It ships today" (`arrival-label`), where its author can be named.
 *
 * A chat given turns both ways says so once in the console. Children render
 * from the server and suit most conversations. `turns` draws a long
 * transcript one window at a time, so the log needs a block size of its own.
 *
 * The log scrolls on this tier. It carries `data-scroller`, and `core` ships
 * `[data-scroller] { overflow: auto }` into every shadow root, so pinning,
 * history and the window work with no stylesheet. You still need to give the
 * log a block size, such as `helix-headless-chat::part(log) { block-size:
 * 20rem }`.
 *
 * **A conversation is built from three elements.** The chat holds the
 * transcript, a `Chat.Message` stands for each turn, and a `Chat.Composer` sits
 * in the `composer` slot. When the user sends, `helix-send` reaches the chat:
 * add their turn with `author="me"` and `state="sending"`, then set `state` to
 * `sent` or `failed` when your server answers. Add the reply as a turn with
 * `state="streaming"`, write its text as it arrives, and set `state` to `sent`
 * when it is complete. While the user types, the composer sends
 * `helix-typing`, which you can pass on to the other side. When the other side
 * types, set `typing` to their name: the status band draws three dots and
 * "Ada is typing" (`typing-label`), which a screen reader hears, and clearing
 * it takes them away. Anything slotted into `status` is drawn first.
 *
 * A composer written without its own entry is reported once the page has
 * loaded, with the entry to add. The family's own entry,
 * `@fusion.dev/helix/chat`, registers every element.
 *
 * **Keyboard.** The transcript moves between turns the way a feed does. Each
 * turn says its place, such as "3 of 40", windowed or not. The transcript is
 * a tab stop while it holds a turn, and the turn a reader moved to is one
 * too. Moving to an older turn unpins a transcript that scrolls and scrolls
 * the turn into view, and moving to the newest pins it again. When the turn
 * holding focus is removed, focus moves to the turn that took its place, or to
 * the one before it where it was the last.
 *
 * | Key | What it does |
 * |---|---|
 * | Page Down, Page Up | On a turn or inside one, moves focus to the next or the previous turn. On the transcript itself, moves focus to the turn at the top of the view. |
 * | Control with End | Moves focus to the composer. |
 * | Control with Home | Moves focus to the first control above the transcript, or to the transcript. |
 *
 * While you are scrolled away from the newest turn, the `resume` region shows
 * a button that takes you back, named by `resume-label`, "Jump to latest".
 * Slot your own control into `resume` to replace it.
 *
 * A screen reader names each turn by its author and its time, such as "You, 2
 * minutes ago". Set `me-label` and `message-label` to say it in your language,
 * and give each turn by `them` an `author-label`. A turn with neither an author
 * label nor a time is named by `turn-label`, "Message".
 *
 * A turn from `turns` is drawn in the chat's shadow root, so style it through
 * the forwarded `message-*` parts. A turn by `me` also gets each part with
 * `-mine` added, and the turn's state adds `message-meta-failed`,
 * `message-content-sending`, and `message-content-streaming`. To style each
 * participant differently, give `author-styles` the declarations for each
 * author, such as `{"ada": "--chat-message-background-color: …"}`: the message
 * drawn for each of their turns takes them as its `style`, so the message's
 * custom properties change for that author alone. Turns passed as children are
 * styled by their `author`, such as `helix-chat-message[author="ada"]`.
 *
 * @since 0.1.0
 * @status stable
 * @category feedback
 * @aliases Conversation, Transcript, Thread, Messages
 * @use A conversation between people, or with an agent, such as a support thread.
 * @instead log - Output from a process, such as a build, that you follow as it runs.
 * @instead timeline - Events in the order they happened, such as an audit trail.
 * @instead notifications - A record of events you mark read.
 * @anatomy header?
 * @anatomy message
 * @anatomy status?
 * @anatomy composer
 * @practice Pass the turns either as children or as `turns`. - A chat given both draws every turn from `turns` and then the children.
 * @practice Import `@fusion.dev/helix/chat/composer` beside `@fusion.dev/helix/chat/root` where you write a `Chat.Composer`. - A chat that only shows a conversation needs no composer, so the root's entry leaves it out.
 * @documentation https://fusion.dev/design/components/chat
 *
 * @slot - The turns.
 * @slot actions - Controls for the whole conversation, beside the header.
 * @slot composer - The composer, below the transcript.
 * @slot header - Content above the transcript that names the conversation.
 * @slot resume - The control that returns to the bottom, shown while the user has scrolled away. Defaults to a button named by `resume-label`.
 * @slot status - Status beside the composer, such as someone typing or a lost connection.
 *
 * @event {HelixBeforePinEvent} helix-before-pin - Fired when the user pins or unpins the transcript by scrolling. Cancelable.
 * @event {HelixHistoryEvent} helix-history - Fired when the user reaches the oldest turn while `history` is `more`. It reports the position and cannot be canceled.
 * @event {HelixPinEvent} helix-pin - Fired after the transcript is pinned or unpinned, with `true` or `false` in `detail.value`.
 * @event {HelixSendEvent} helix-send - Fired when the user sends a turn from the composer or retries a failed one. It is fired inside and handled here, so you can listen for it on the conversation. Cancelable: canceling it sends nothing and leaves the decision to you.
 *
 * @csspart actions - The controls for the conversation, at the header's trailing edge.
 * @csspart after - The space the turns below the rendered ones would take. Only for turns from `turns`.
 * @csspart before - The space the turns above the rendered ones would take. Only for turns from `turns`.
 * @csspart composer - The region the composer sits in.
 * @csspart empty - Shown when the conversation has no turns.
 * @csspart header - The region above the transcript.
 * @csspart history - Shown at the top of the transcript while older turns load.
 * @csspart indicator - The three dots before the words that say who is typing, which the styled tier animates as a message's are. Hidden from screen readers.
 * @csspart live - The region where screen readers announce each turn once it has arrived. Visually hidden in the styled tier.
 * @csspart loading - Shown while the history loads.
 * @csspart log - The transcript, which scrolls. On this tier, it needs only a block size.
 * @csspart message - The message drawn for a turn from `turns`, forwarded whole.
 * @csspart message-actions - The controls on a turn from `turns`, beside its time.
 * @csspart message-attachments - The attachments above the bubble of a turn from `turns`.
 * @csspart message-avatar - The avatar box of a turn from `turns`.
 * @csspart message-avatar-mine - The avatar box of a turn from `turns` by `me`.
 * @csspart message-body - The content of a turn from `turns`, and the line under it.
 * @csspart message-body-mine - The content of a turn from `turns` by `me`, and the line under it.
 * @csspart message-content - The text of a turn from `turns`.
 * @csspart message-content-mine - The text of a turn from `turns` by `me`.
 * @csspart message-content-sending - The text of a turn from `turns` while it is `sending`.
 * @csspart message-content-streaming - The text of a turn from `turns` while it is `streaming`.
 * @csspart message-indicator - The default indicator of a turn from `turns`.
 * @csspart message-mark - The status icon beside a failed turn from `turns`.
 * @csspart message-meta - The line under a turn from `turns`, with its time, state, and controls.
 * @csspart message-meta-failed - The line under a turn from `turns` that `failed`, which shows the failure.
 * @csspart message-meta-mine - The line under a turn from `turns` by `me`.
 * @csspart message-mine - The message drawn for a turn from `turns` by `me`.
 * @csspart message-retry - The retry button on a failed turn from `turns`.
 * @csspart message-sources - The sources of a turn from `turns`.
 * @csspart message-state - The state text of a turn from `turns`, when there is one to show.
 * @csspart message-time - The time of a turn from `turns`.
 * @csspart message-work - The box around a turn's `work`, for a turn from `turns`, which has none.
 * @csspart placeholder - The turns drawn in outline while `loading` is set and there are none. Hidden from screen readers.
 * @csspart placeholder-line - One line of text in a placeholder turn.
 * @csspart placeholder-turn - One placeholder turn. The one from `me` carries `data-author="me"`.
 * @csspart resume - The control shown while the user is scrolled away from the bottom.
 * @csspart resume-button - The button the `resume` region shows when nothing is slotted into it.
 * @csspart resume-mark - The arrow on the default `resume-button`.
 * @csspart status - The status region, outside the log.
 * @csspart turn - The wrapper around the message drawn for one turn from `turns`.
 * @csspart typing - The words that say who is typing, in the status band, while `typing` names someone.
 *
 * @cssstate empty - The conversation has no turns.
 * @cssstate loading - Older turns are loading: `history` is `loading`.
 * @cssstate pinned - The transcript follows its newest turn.
 * @cssstate typing - `typing` names someone on the other side.
 */
@customElement('helix-headless-chat')
export class HelixHeadlessChat extends MixinCollection(HelixElement) {
  protected static override markRules = [SCROLLER_RULE, VIRTUAL_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-chat': { typingLabel: '{author} schreibt' } })`.
   */
  static words = 'helix-chat'

  /**
   * Slots are assigned manually, so only the turns go into the log.
   *
   * The messages are ordinary children a consumer writes with no `slot`, and a
   * `role="log"` whose turns are somewhere else is a log of nothing. Manual
   * assignment is the only way to wrap them without editing the consumer's
   * markup, which is a change a React consumer's hydration reports and does not
   * patch up.
   */
  static override shadowRootOptions: ShadowRootInit = {
    ...HelixElement.shadowRootOptions,
    slotAssignment: 'manual',
  }

  /** How tall a turn is assumed to be before it has been drawn, in pixels. */
  static readonly ESTIMATE = 72

  /**
   * What a screen reader hears when a turn arrives. `{author}` is who wrote
   * it, as its name says it, and `{text}` its words. A turn with no author a
   * reader can be told, a turn by `them` with no `author-label`, says its
   * words alone.
   */
  @words
  @property({ attribute: 'arrival-label' })
  arrivalLabel = '{author}: {text}'

  /**
   * Declarations for the turns from `turns` by each author, keyed by `author`,
   * as JSON in the attribute: `{"ada": "--chat-message-background-color: …"}`.
   *
   * The message drawn for each turn by that author takes them as its `style`,
   * so the custom properties a message reads, its fill, text color, radius and
   * padding, change for that author alone. A turn by an author with no entry
   * takes none, and looks as it did. JSON that does not parse is no entries.
   */
  @property({ attribute: 'author-styles', converter: wordsConverter })
  authorStyles: Record<string, string> = {}

  /**
   * Whether the transcript opens pinned to the bottom, when `pinned` is not
   * set.
   *
   * `default-pinned="false"` opens away from the bottom. A plain boolean
   * attribute could not say that: it is true by being there, whatever it holds,
   * so a default of true had no attribute that turned it off.
   */
  @property({ attribute: 'default-pinned', converter: onUnlessFalse })
  defaultPinned = true

  /**
   * What a turn from `turns` that did not send says, and what a screen reader
   * hears before its words. A turn you write as a child says its own
   * `failed-label`.
   */
  @words
  @property({ attribute: 'failed-label' })
  failedLabel = 'Not sent'

  /**
   * What a screen reader hears for a turn that did not send. `{failed}` is the
   * turn's `failed-label` and `{text}` is its words.
   */
  @words
  @property({ attribute: 'failed-turn-label' })
  failedTurnLabel = '{failed}: {text}'

  /** The conversation's name, read by screen readers, where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Conversation'

  /**
   * Whether there are older turns to load, and whether they are loading.
   *
   * `more` makes reaching the top fire `helix-history`, once per arrival;
   * `loading` draws `history-text` above the oldest turn and fires nothing; empty
   * says this is the start of the conversation. The consumer owns it, because
   * only the consumer knows whether the server has anything older.
   */
  @property()
  history: '' | 'loading' | 'more' = ''

  /**
   * The text shown while older turns load.
   */
  @words
  @property({ attribute: 'history-text' })
  historyText = 'Loading earlier messages'

  /**
   * The conversation's name, read by screen readers.
   */
  @property()
  label = ''

  /**
   * The word a screen reader says for `me` when it names a turn.
   */
  @words
  @property({ attribute: 'me-label' })
  meLabel = 'You'

  /**
   * The name a screen reader gives a turn with both an author and a time.
   * `{author}` is who wrote it and `{time}` is when, as the turn shows it. A
   * turn with only one of the two is named by that one.
   */
  @words
  @property({ attribute: 'message-label' })
  messageLabel = '{author}, {time}'

  /**
   * Whether the transcript follows new turns to the bottom.
   *
   * The reader's scrolling asks first: `helix-before-pin` is cancelable, so a
   * consumer refusing it takes the decision and assigns their own value.
   * `default-pinned` seeds the state this element then owns, and it defaults to
   * pinned because a conversation opens at its most recent turn.
   *
   * **Not reflected, and the default is why.** A reflected property that
   * defaults to true writes its attribute on upgrade whether or not the
   * consumer wrote one, so the server serves `<helix-headless-chat label="x">`
   * and the client turns it into `<helix-headless-chat label="x" pinned>`: a
   * hydration mismatch a React consumer reports and does not patch up. Nothing
   * needs the attribute either, because the one thing that changes with the pin
   * is the way back, and that is a part inside the shadow tree where a
   * stylesheet can already reach it. Measured rather than assumed: `label,
   * pinned` after upgrade against `label` from the server.
   */
  @property({ type: Boolean })
  get pinned(): boolean {
    return this.pinnedState ?? this.defaultPinned
  }

  set pinned(next: boolean) {
    const previous = this.pinned
    this.pinnedState = next
    if (next && !previous) {
      this.end.release()
    }
    this.requestUpdate('pinned', previous)
  }

  /** The words on the button that returns to the newest turn, where `resume` is empty. */
  @words
  @property({ attribute: 'resume-label' })
  resumeLabel = 'Jump to latest'

  /**
   * How near the bottom still counts as being at it, in pixels.
   *
   * A hook rather than a constant, because the right number depends on how tall
   * a turn is: a transcript of one-line replies wants a smaller threshold than
   * one of paragraphs, and a reader who has scrolled up by half a message has
   * not left. The same distance from the top is what counts as reaching the
   * history.
   */
  @property({ converter: numberConverter('threshold', 48, 'pixels') })
  threshold = 48

  /**
   * The name a screen reader gives a turn with neither an author it can say
   * nor a time: a turn by `them` with no `author-label`, say.
   */
  @words
  @property({ attribute: 'turn-label' })
  turnLabel = 'Message'

  /**
   * The turns as data, for a transcript too long to hold as elements.
   *
   * Drawn a window at a time, so the log needs a block size. Set it or declare
   * children, not both: while it holds anything the children are not drawn.
   *
   * **Read, never written**, and replaced rather than mutated: a streamed turn
   * is a new array with the last turn's text longer, which is what tells this
   * element to look again.
   */
  @property({ attribute: false })
  turns: readonly ChatTurn[] = []

  /**
   * Who on the other side is typing, by name, or empty while nobody is.
   *
   * Set it from your connection, and clear it when they stop or send. The
   * status band says it with `typing-label`.
   */
  @property()
  typing = ''

  /**
   * What the status band says while someone is typing. `{author}` is the
   * name in `typing`.
   */
  @words
  @property({ attribute: 'typing-label' })
  typingLabel = '{author} is typing'

  @state()
  private pinnedState: boolean | undefined = undefined

  /** The last thing said, and how many times something has been. */
  @state()
  private announcement = ''

  @state()
  private said = 0

  /**
   * The words every turn is named with, kept as one object between changes so
   * a turn is told again only when they change.
   */
  private words: TurnWords = TURN_WORDS

  /**
   * Watches for turns arriving, since a manual slot hears nothing about them.
   *
   * **A turn that arrives after first paint reaches nothing on its own.**
   * Slots are assigned by hand here, so appending a child assigns it to
   * nothing, fires no `slotchange`, and schedules no render: the transcript
   * went on showing "Nothing to show" over six children it already had, and
   * the one thing a conversation does is grow. Measured with
   * `assignedElements()` at zero against `children` at nine. Children only,
   * never a turn's own text, which a streaming turn rewrites every frame.
   */
  protected readonly childWatch = new ChildrenController(this, () => this.handleSlotChange())

  /**
   * Hears a message upgrade after it arrived. A message is known by its marker,
   * which an element that has not upgraded lacks, so it was assigned nowhere.
   */
  protected readonly upgradeWatch = new UpgradeController(this, () => this.handleSlotChange())

  /** Watches the turns' own `state`, which is when one of them settles. */
  private settling: MutationObserver | undefined = undefined

  /** Watches the turns and the log for size, which scrolling does not report. */
  private grower: ResizeObserver | undefined = undefined

  /** What `grower` is watching, so a render that changed nothing re-observes nothing. */
  private watched: readonly Element[] = []

  /** The frame `watchSizes` will observe in, while one is booked. */
  private watchFrame = 0

  /** Keeps the log at its newest turn, and knows when the reader has scrolled up from it. */
  private readonly end = new FollowEnd(() => this.log)

  /** The turn at the top of the reader's view, and how far below the top it sat. */
  private anchor: { among: number; at: number; id: unknown; offset: number } | undefined = undefined

  /** Where the log stood before the render that is running. */
  private stood: number | undefined = undefined

  /** Whether `helix-history` has been fired for this arrival at the top. */
  private asked = false

  /**
   * Until the first frame, what is in the transcript is what it opened with, and
   * its box is not yet the box it will have.
   */
  private opening = true

  /** The newest turn already accounted for, and the turns still arriving. */
  private newest: unknown = undefined
  private pending = new Set<unknown>()

  /* No `overscan`: the controller's four is a frame of fast scrolling, and a
     turn is taller than the row that number was chosen for. */
  private readonly virtualize = new VirtualizeController(this, {
    /* `restore` holds the turn being read while the log is still, and the
       controller holds it while the reader scrolls, when `restore` writes
       nothing. Pinned, the bottom is followed and neither holds, unless the
       reader has just scrolled up from it. */
    anchor: () => (!this.pinned || this.end.left()) && this.virtualize.scrolling(),
    container: () => (this.fed ? this.log : null),
    count: () => this.turns.length,
    estimate: () => HelixHeadlessChat.ESTIMATE,
    rows: () => (this.fed ? this.drawn().filter(drawnInFull) : []),
  })

  /**
   * Which regions were given something, or undefined where nobody has counted.
   *
   * **A slot that is assigned by hand has no children, so no stylesheet can ask
   * whether it was filled.** `[part="header"]:not(:has(> slot:has(*)))` is the
   * rule every other collection here hides an empty region with, and `:has()`
   * walks the DOM tree: with `slotAssignment: 'manual'` the assigned elements
   * are children of this host and never of the slot, so the test was false for
   * a filled header exactly as often as for an empty one and the rule never
   * matched. Measured on a chat with nothing slotted at all: the header was 25
   * pixels tall and drew its hairline under nothing, and so did the composer.
   *
   * Undefined rather than empty on the way in, for `MixinCollection`'s reason:
   * the server has no children to count, and an unknown answer is not "empty".
   * It serves every region and the first update on the client settles them,
   * which is a shadow-root attribute rather than a host one and so is nothing a
   * consumer's hydration compares.
   */
  @state()
  private filled: ReadonlySet<string> | undefined = undefined

  /** Whether a region has something in it, taking unknown for yes. */
  private has(name: string): boolean {
    return this.filled?.has(name) ?? true
  }

  /** Whether the turns are data rather than children. */
  private get fed(): boolean {
    return this.turns.length > 0
  }

  /** The turns declared as children, in the order they are written. */
  get messages(): HelixHeadlessChatMessage[] {
    /* What a render may know: nothing on a server, whose shim has no tree, and
       nothing while hydrating what one sent. */
    return this.knownChildren.filter(
      (child): child is HelixHeadlessChatMessage =>
        'isChatMessage' in child && child.isChatMessage === true,
    )
  }

  /** The element that scrolls, once there is one. */
  private get log(): HTMLElement | null {
    return this.partNamed('log')
  }

  /**
   * Makes the log a tab stop while it holds a turn or scrolls, and takes the
   * stop away from an empty log.
   *
   * **A reader on a keyboard scrolls the history from the log itself.**
   * Chromium and Firefox make a box that scrolls focusable on their own, and
   * Safari does not, so there the arrow keys could not reach a long history.
   *
   * **And it is where the turns are entered.** Page Down from the log goes to
   * the turn at the top of the view. A log that fits was no stop at all, so a
   * conversation whose turns held no control had no way into them by keyboard.
   */
  private markScroller(): void {
    const log = this.log
    if (!log) {
      return
    }
    const turns = this.fed ? this.turns.length : this.messages.length
    if (turns > 0 || log.scrollHeight > log.clientHeight) {
      log.tabIndex = 0
    } else {
      log.removeAttribute('tabindex')
    }
  }

  /** Whether the reader is within `threshold` of the bottom right now. */
  private get atBottom(): boolean {
    const log = this.log
    if (!log) {
      return true
    }
    return log.scrollHeight - log.scrollTop - log.clientHeight <= Math.max(0, this.threshold)
  }

  /** What identifies a turn fed as data: its key, or the object it is. */
  private identity(turn: ChatTurn | undefined): unknown {
    return turn?.key ?? turn
  }

  /**
   * The turns fed as data that are drawn, each with its place in the whole set.
   *
   * Read off `data-index` rather than counted, for the reason the table gives:
   * the controller asks before `updated`, while the previous window is drawn.
   */
  private drawn(): Rendered[] {
    return [...(this.renderRoot?.querySelectorAll?.<HTMLElement>('[part="turn"]') ?? [])].map(
      (element) => ({ element, index: Number(element.dataset.index) }),
    )
  }

  /** The turns on screen, in order, each with what identifies it. */
  private rendered(): { element: Element; id: unknown }[] {
    if (this.fed) {
      return this.drawn().map(({ element, index }) => ({
        element,
        id: this.identity(this.turns[index]),
      }))
    }
    return this.messages.map((element) => ({ element, id: element }))
  }

  /** Every turn as the announcer reads it. */
  private heard(): Heard[] {
    if (this.fed) {
      return this.turns.map((turn) => ({
        author: turn.author,
        by: authorWords(turn.author, turn.authorLabel ?? '', this.words),
        failed: this.failedLabel,
        id: this.identity(turn),
        state: turn.state,
        text: turn.text,
      }))
    }
    return this.messages.map((message) => ({
      author: message.author,
      by: authorWords(message.author, message.authorLabel, this.words),
      failed: message.failedLabel,
      id: message,
      state: message.state,
      text: spoken(message),
    }))
  }

  /**
   * Puts the transcript back at its most recent turn.
   *
   * Public because the way back is a slot, so the control offering it is the
   * consumer's and needs something to call. Pins again on the way, which is what
   * a reader asking to go to the bottom means.
   */
  resume(): void {
    this.end.stick()
    this.requestPinned(true)
  }

  /**
   * Follows the newest turn while pinned, and answers whether it did.
   *
   * **Not once the reader has scrolled up**, however little: a turn that grows
   * then takes them further from the bottom, and past `threshold` the
   * transcript is unpinned. A consumer who refuses that keeps the bottom.
   *
   * At once, whatever `scroll-behavior` the page gives the log. Pinned, this
   * runs on every update, every token of a streaming turn included, and a
   * smooth scroll sent again each time never arrives: in WebKit, a log that had
   * streamed for a second under `scroll-behavior: smooth` rested 6 pixels short
   * of the bottom.
   *
   * `observed` is a call from a resize observer, which unpins in the next
   * frame. The render that shows the way back resizes what is still being
   * observed, and WebKit reported "ResizeObserver loop completed with
   * undelivered notifications".
   */
  private follow(observed = false): boolean {
    if (!this.pinned) {
      return false
    }
    if (!this.end.left()) {
      this.end.stick()
      return true
    }
    if (!this.atBottom) {
      if (observed) {
        requestAnimationFrame(() => this.follow())
      } else {
        this.letGo()
      }
    }
    return false
  }

  /** Asks to unpin for a reader who scrolled up, and keeps the bottom where that is refused. */
  private letGo(): void {
    if (!this.requestPinned(false)) {
      this.end.release()
    }
  }

  /**
   * Asks to pin or unpin, and reports whether the request stood.
   *
   * Announced before it is applied, so a consumer owning the pin hears the
   * reader's scroll and decides. `property` names it, which is what
   * `helix-before-pin`'s detail is for: a listener switching on the name is
   * switching on something with one meaning.
   */
  private requestPinned(next: boolean): boolean {
    if (next === this.pinned) {
      return false
    }
    return requestChange({
      apply: (value) => {
        const previous = this.pinned
        this.pinnedState = value
        if (value) {
          this.end.release()
        }
        this.requestUpdate('pinned', previous)
        this.dispatchEvent(new HelixPinEvent({ value: String(value) }))
      },
      event: (value) => new HelixBeforePinEvent({ value: String(value) }),
      host: this,
      next,
    })
  }

  private assign(): void {
    const root = this.renderRoot
    const log = root?.querySelector?.<HTMLSlotElement>('slot[name="messages"]')
    if (!log?.assign) {
      return
    }
    /* Hydrating a server's root, which routes by name: each turn is sent to
       the log, and the regions need nothing, their children already naming
       them. */
    if (this.assignsByName) {
      for (const turn of this.fed ? [] : this.messages) {
        this.route(turn, 'messages')
      }
      return
    }
    /* Through `assignSlot`, which leaves a slot already holding its turns
       alone. This runs on every update, every token of a streaming turn
       included, and in WebKit an assignment that changed nothing stopped the
       reader's arrow-key scroll through the log. */
    assignSlot(log, ...(this.fed ? [] : this.messages))
    for (const name of REGIONS) {
      const slot = root?.querySelector?.<HTMLSlotElement>(`slot[name="${name}"]`)
      if (slot) {
        assignSlot(slot, ...this.given(name))
      }
    }
  }

  /** The children a region is assigned, by the `slot` each one names. */
  private given(name: string): Element[] {
    return [...(this.children ?? [])].filter((child) => child.getAttribute('slot') === name)
  }

  /**
   * Notes which regions were given something, before the render that hides the
   * rest.
   *
   * From the children rather than the slots, so the first render has the
   * answer: the slots exist only once a render has made them. Not on the
   * server, where `children` is undefined, so `filled` stays unknown there, and
   * not while hydrating what a server sent, which renders the same unknown.
   */
  private countRegions(): void {
    if (!this.childrenKnown) {
      return
    }
    const filled = new Set<string>(REGIONS.filter((name) => this.given(name).length > 0))
    /* Compared before it is set, or every update would report `filled` as
       changed. */
    const previous = this.filled
    if (
      !previous ||
      previous.size !== filled.size ||
      [...filled].some((name) => !previous.has(name))
    ) {
      this.filled = filled
    }
  }

  /**
   * Notes which turn is at the top of the reader's view, and where.
   *
   * A binary search, because the turns are in order down the log: a transcript
   * of five hundred scrolled to its end costs nine measurements, not five
   * hundred, and this runs on every scroll.
   */
  private remember(): void {
    const log = this.log
    const turns = this.rendered()
    if (!log || turns.length === 0) {
      this.anchor = undefined
      return
    }
    const top = log.getBoundingClientRect().top
    let low = 0
    let high = turns.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if ((turns[middle]?.element.getBoundingClientRect().bottom ?? 0) > top) {
        high = middle
      } else {
        low = middle + 1
      }
    }
    const found = turns[low]
    this.anchor = found
      ? {
          among: turns.length,
          at: log.scrollTop,
          id: found.id,
          offset: found.element.getBoundingClientRect().top - top,
        }
      : undefined
  }

  /**
   * Puts the turn the reader was looking at back where they saw it.
   *
   * **By the turn, not by the offset.** History arriving above adds room the
   * reader never scrolled through, so the offset they were at is now an older
   * turn; what they were reading is the one fixed point. It is also idempotent,
   * which is what lets it run beside the browser's own scroll anchoring where
   * there is some: a turn the browser already put back has not moved.
   *
   * **A transcript fed as data writes no scroll offset while the reader
   * scrolls.** Turns drawn above the reader for the first time come out taller
   * or shorter than the estimate, and a write to `scrollTop` to make up for
   * them ends a fling on iOS. While the reader scrolls, the controller holds
   * them instead, in its spacer above the window, and squares the scroll offset
   * once the log is still. The turn noted before a scroll whose event has not
   * arrived is out of date, so that counts as scrolling too.
   *
   * `stood` is where the log stood just before a render, which is where the
   * reader left it. What moved it during the render is the browser.
   */
  private restore(stood = this.log?.scrollTop ?? 0): void {
    const log = this.log
    const anchor = this.anchor
    if (!log || !anchor || (this.fed && this.virtualize.scrolling())) {
      return
    }
    /* **Turns that are children: a log that moved since the turn was noted is
       the reader's own scroll, whose event has not arrived yet.** WebKit moves
       the log through an arrow key's animation before it says so, and putting
       the turn back then wrote the old offset over the reader's: four presses
       moved a log 40 pixels while a turn streamed, against 80 at rest, on
       October 11, 2026. The place is noted again and nothing is written. Fed
       turns ask the controller above, which tells its own writes apart.

       **WebKit's own scroll anchoring moves it too**, up by the height of the
       loading line as that goes in the draw that brings earlier turns. Taken
       for the reader's, a log at 30 was left at 0, on its first turn, on
       December 30, 2026. */
    if (!this.fed && Math.abs(stood - anchor.at) >= 1) {
      this.remember()
      return
    }
    const found = this.rendered().find((turn) => turn.id === anchor.id)
    if (!found) {
      return
    }
    const moved =
      found.element.getBoundingClientRect().top - log.getBoundingClientRect().top - anchor.offset
    if (Math.abs(moved) >= 1) {
      log.scrollTop += moved
    }
  }

  /** Where the turns fed as data started before the render that draws or clears the loading line. */
  private turnsFrom: number | undefined = undefined

  /** How far down the log's content the turns fed as data start, where they are drawn. */
  private turnsStart(): number | undefined {
    const log = this.log
    const before = this.fed ? log?.querySelector('[part="before"]') : undefined
    return log && before
      ? before.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop
      : undefined
  }

  /**
   * Notes the reader's place before the loading line is drawn or cleared above
   * them, where the log has moved and its scroll event has not arrived. Noted
   * after the line moved it, the turn being read was left 83 pixels off in
   * WebKit, on December 23, 2026.
   *
   * **Not where the turns changed too.** They may be in the page already, above
   * the reader, and the place noted before them is the one to put back.
   */
  private noteBeforeLine(changed: boolean): void {
    const log = this.log
    const anchor = this.anchor
    this.turnsFrom = this.turnsStart()
    if (!log || !anchor || changed || (!this.fed && this.messages.length !== anchor.among)) {
      return
    }
    if (Math.abs(log.scrollTop - anchor.at) >= 1) {
      this.remember()
    }
  }

  /**
   * Holds the reader while the loading line comes or goes above turns fed as
   * data. `restore` writes nothing while they scroll, and the controller knows
   * the turns and not the line: a wheel moving as it arrived left the turn
   * being read 67.5 pixels off, in Chromium and WebKit, on December 23, 2026.
   * Answers whether the next render moves the turns back.
   */
  private holdLine(): boolean {
    const from = this.turnsFrom
    this.turnsFrom = undefined
    if (from === undefined || (this.pinned && !this.end.left())) {
      return false
    }
    return this.virtualize.displace((this.turnsStart() ?? from) - from)
  }

  /** Fires `helix-history` once for each time the reader reaches the top. */
  private reachHistory(): void {
    const log = this.log
    if (this.opening || this.history !== 'more' || !log) {
      return
    }
    /* **Not between two renders of a window that is still settling, and not
       while the chat is hidden.** Turns handed over after load are drawn over
       two renders, and in the first the log holds nothing and stands at its
       top. A hidden log reads its offset as zero. Each asked for history nobody
       had scrolled to. */
    if ((this.fed && this.isUpdatePending) || this.checkVisibility?.() === false) {
      return
    }
    if (log.scrollTop > Math.max(0, this.threshold)) {
      this.asked = false
      return
    }
    if (!this.asked) {
      this.asked = true
      this.dispatchEvent(new HelixHistoryEvent())
    }
  }

  /**
   * Says the turns that have settled since the last time it looked.
   *
   * **New means after the newest turn already accounted for.** Turns loaded
   * above it are history and are not said; if the newest turn is gone, the set
   * was replaced rather than added to, and nothing is said either. A single turn
   * arriving in an empty transcript is a conversation starting and is said;
   * several at once is a transcript loading and is not.
   *
   * A turn still `sending` or `streaming` waits, and is said when it settles.
   */
  private announce(): void {
    const turns = this.heard()
    if (this.opening) {
      this.newest = turns.at(-1)?.id
      this.pending = new Set(turns.filter((turn) => !settled(turn)).map((turn) => turn.id))
      return
    }
    const fresh = this.arrived(turns)
    const words: string[] = []
    for (const turn of turns) {
      if (this.pending.has(turn.id) && settled(turn) && !fresh.includes(turn)) {
        this.pending.delete(turn.id)
        if (newsworthy(turn)) {
          words.push(this.phrase(turn))
        }
      }
    }
    for (const turn of fresh) {
      if (!settled(turn)) {
        this.pending.add(turn.id)
      } else if (newsworthy(turn)) {
        words.push(this.phrase(turn))
      }
    }
    if (this.pending.size > 0) {
      const present = new Set(turns.map((turn) => turn.id))
      this.pending = new Set([...this.pending].filter((id) => present.has(id)))
    }
    this.newest = turns.at(-1)?.id
    if (words.length > 0) {
      this.announcement = words.join(' ')
      this.said += 1
    }
  }

  /** The turns after the newest one already accounted for, by the rules above. */
  private arrived(turns: Heard[]): Heard[] {
    if (this.newest === undefined) {
      return turns.length === 1 ? turns : []
    }
    const at = turns.findIndex((turn) => turn.id === this.newest)
    return at < 0 ? [] : turns.slice(at + 1)
  }

  /**
   * What is said for a turn: a failed one with `failed-turn-label`, and
   * another with `arrival-label` where its author can be named, so a reader
   * in a conversation of several knows who spoke.
   */
  private phrase(turn: Heard): string {
    if (turn.state === 'failed') {
      return formatWords(this, 'failedTurnLabel', { failed: turn.failed, text: turn.text })
    }
    return turn.by === ''
      ? turn.text
      : formatWords(this, 'arrivalLabel', { author: turn.by, text: turn.text })
  }

  /**
   * Watches what is drawn for size, re-observing only when that changed.
   *
   * **In the next frame's animation callbacks, never in the update that asked.**
   * A resize notice asks for an update, the update draws new turns while the
   * browser is still delivering notices, and turns observed then are held to
   * the next frame with "ResizeObserver loop completed with undelivered
   * notifications": twice in WebKit's run of Chat's specs and once in
   * Chromium's, on October 11, 2026. Observed from the next frame's callbacks,
   * their first notice comes before that frame paints, and a turn drawn for the
   * first time is answered sooner still, by `settleDrawn`.
   */
  private watchSizes(): void {
    if (typeof ResizeObserver === 'undefined' || this.watchFrame !== 0) {
      return
    }
    if (typeof requestAnimationFrame !== 'function') {
      this.observeSizes()
      return
    }
    this.watchFrame = requestAnimationFrame(() => {
      this.watchFrame = 0
      if (this.isConnected) {
        this.observeSizes()
      }
    })
  }

  /** Observes the log and the turns drawn now, where that changed. */
  private observeSizes(): void {
    const log = this.log
    const targets = [...(log ? [log] : []), ...this.rendered().map((turn) => turn.element)]
    if (
      targets.length === this.watched.length &&
      targets.every((target, index) => target === this.watched[index])
    ) {
      return
    }
    this.grower ??= new ResizeObserver(this.handleResize)
    this.grower.disconnect()
    for (const target of targets) {
      this.grower.observe(target)
    }
    this.watched = targets
  }

  /**
   * Answers the turns this render drew for the first time, once each has drawn
   * what is in it: a microtask after this update, and before the frame.
   *
   * **Sooner than the resize observer, which `watchSizes` starts a frame
   * later.** A turn is drawn empty and fills in after this update, and until
   * it is measured the reader's turn sits where the estimates put it. A timer
   * that ran before the next frame read that place as the reader's: on a Linux
   * runner, the controller's rest after a scroll left a reader's turn 55.5
   * pixels from where it was when history arrived above it, in WebKit, on
   * October 11, 2026. Answered here, the history is held before any timer runs.
   */
  private settleDrawn(): void {
    const waiting = this.drawn().filter((row) => !drawnInFull(row))
    if (waiting.length === 0) {
      return
    }
    void Promise.all(
      waiting.map(
        ({ element }) =>
          (element.firstElementChild as { updateComplete?: Promise<unknown> } | null)
            ?.updateComplete,
      ),
    ).then(() => {
      if (this.isConnected && this.fed) {
        this.handleResize()
      }
    })
  }

  /**
   * A turn or the log changed size, which moves nothing on its own.
   *
   * Pinned, the bottom is followed: this is a streamed answer growing a line at
   * a time, and it is the only notice of it, since growing content fires no
   * scroll. Unpinned, the reader's turn is put back, which is an image loading
   * above them in a browser without scroll anchoring.
   */
  private readonly handleResize = (): void => {
    this.markScroller()
    if (!this.follow(true)) {
      /* A fed turn that changed size is measured now, so a reader who is
         scrolling is held by the controller in this frame and not moved back
         a render later. */
      if (this.fed) {
        this.virtualize.settle()
      }
      this.restore()
    }
    this.remember()
  }

  /** A key that scrolls the log up is the reader leaving its end, heard before the log moves. */
  private readonly handleLogKey = (event: KeyboardEvent): void => {
    this.end.pressed(event)
  }

  /**
   * A press anywhere in the way back takes the reader back.
   *
   * The control is slotted so the consumer picks the words, which on its own
   * leaves a button this element positions, lifts, shows and hides doing nothing
   * until somebody wires it. The region exists for exactly one purpose, so a
   * press inside it has exactly one meaning and this element is entitled to act
   * on it. `resume()` stays public for the other callers: a keyboard shortcut,
   * or a consumer's own control somewhere else on the page.
   */
  private readonly handleResume = (): void => {
    this.resume()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    /* The composer has an entry of its own, so a page that imports only the
       chat gets an inert element in its slot. */
    auditChildren(this, 'chat-composer', 'chat/composer', 'the chat takes no messages')
    /* The one thing inside a turn worth hearing about, and `attributeFilter`
       keeps it to that: a subtree watch of `state` alone never sees a token. */
    this.addEventListener('keydown', this.handleKeydown)
    this.addEventListener('focusin', this.handleFocusIn)
    this.addEventListener('focusout', this.handleFocusOut)
    /* Moved in the page: the log is back at its start and nothing watches the
       turns' sizes until an update. */
    if (this.hasUpdated) {
      this.requestUpdate()
    }
    this.settling = new MutationObserver(this.handleSettle)
    this.settling.observe(this, { attributeFilter: ['state'], subtree: true })
    /* Children a parser is still adding when this upgrades are the transcript
       it opened with, not turns arriving, and a frame is when parsing yields.

       **The top is not judged before then either.** Before the first frame the
       page's stylesheet may not have given the box its height, and a box with no
       height is a transcript that does not fill it: every turn fits, the reader
       is at the top, and the history is asked for at load. Measured on the
       history example, whose React side asked at mount while its HTML side, a
       frame later and styled, did not. */
    this.opening = true
    requestAnimationFrame(() => {
      this.opening = false
      /* Not for a conversation gone within the frame: a detached log reads its
         scroll as the top, and asked the consumer for history nobody sees. */
      if (this.isConnected) {
        this.reachHistory()
      }
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('keydown', this.handleKeydown)
    this.removeEventListener('focusin', this.handleFocusIn)
    this.removeEventListener('focusout', this.handleFocusOut)
    this.settling?.disconnect()
    this.settling = undefined
    this.grower?.disconnect()
    this.watched = []
    /* A box taken out of the page comes back scrolled to its start, which is
       not the reader scrolling up. */
    this.end.release()
    if (this.watchFrame !== 0) {
      cancelAnimationFrame(this.watchFrame)
      this.watchFrame = 0
    }
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    hostAria(internalsOf(this), { label: this.label || this.fallbackLabel, role: 'region' })
    if (changed.has('meLabel') || changed.has('messageLabel') || changed.has('turnLabel')) {
      this.words = { me: this.meLabel, sentence: this.messageLabel, turn: this.turnLabel }
    }
    this.countRegions()
    if (changed.has('history')) {
      this.asked = false
      this.noteBeforeLine(changed.has('turns'))
      /* Said through the region that is always there. The line itself was a
         status inserted with its words already in it, which a screen reader
         reads inconsistently at best. */
      if (this.history === 'loading' && changed.get('history') !== undefined) {
        this.announcement = this.historyText
        this.said += 1
      }
    }
    /* Asked before the render, which can move the box itself. */
    this.end.left()
    this.stood = this.log?.scrollTop
    if (changed.has('pinned') && this.pinned) {
      this.keepFocus()
    }
    if (changed.has('turns')) {
      this.track(changed.get('turns') as readonly ChatTurn[] | undefined)
    }
    this.warnMixed()
    this.toggleState('pinned', this.pinned)
    this.toggleState('typing', this.typing !== '')
    this.toggleState('loading', this.history === 'loading')
    this.toggleState(
      'empty',
      this.childrenKnown && this.turns.length === 0 && this.messages.length === 0,
    )
  }

  /**
   * Moves focus from the way back to the log, before the render that hides it.
   * Hidden with focus in it, the way back dropped focus to the page's body, and
   * the next Tab started from the top of the page.
   */
  private keepFocus(): void {
    const slot = this.renderRoot?.querySelector?.<HTMLSlotElement>('slot[name="resume"]')
    const active = deepActiveElement()
    if (
      slot &&
      active &&
      [slot, ...slot.assignedElements()].some((one) => deepContains(one, active))
    ) {
      this.log?.focus({ preventScroll: true })
    }
  }

  /** Whether the chat has said it was given turns both ways. */
  private warnedMixed = false

  /** Says once that turns arrived both as children and as `turns`. */
  private warnMixed(): void {
    if (this.warnedMixed || this.turns.length === 0 || this.messages.length === 0) {
      return
    }
    this.warnedMixed = true
    reportRuntime({
      kind: 'mixed-turns',
      message: `A chat was given ${this.messages.length} turns as children and ${this.turns.length} as \`turns\`, and draws the children after every turn from \`turns\`. Pass one or the other.`,
      tag: this.localName,
    })
  }

  /**
   * Keeps the window on the same turns when the set changes around them.
   *
   * Turns added before the first one are history, and the controller is told
   * how many so every measurement moves with its turn. A first turn that is gone
   * means the set was trimmed or replaced, and a measurement that now names a
   * different turn is worse than the estimate.
   */
  private track(previous: readonly ChatTurn[] | undefined): void {
    if (!previous?.length || this.turns.length === 0) {
      return
    }
    const first = this.identity(previous[0])
    const at = this.turns.findIndex((turn) => this.identity(turn) === first)
    if (at > 0) {
      this.virtualize.shift(at)
    } else if (at < 0) {
      this.virtualize.forget()
    }
  }

  /**
   * Draws each turn with the render that placed it, before anything is measured.
   * See `drawNow`.
   */
  protected override update(changed: PropertyValues): void {
    super.update(changed)
    for (const { element } of this.drawn()) {
      drawNow(element.firstElementChild)
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.assign()
    this.tellTurns()
    /* After the render that added the turn, because the scroll height it is
       being sent to does not exist until then. */
    if (!this.follow()) {
      this.restore(this.stood)
    }
    const held = this.fed && this.holdLine()
    if (this.fed) {
      this.virtualize.measure()
      this.settleDrawn()
    }
    this.watchSizes()
    this.markScroller()
    /* Held, the turns move back in the next render, before the frame, so the
       place noted before the line is the reader's. */
    if (!held) {
      this.remember()
    }
    this.reachHistory()
    this.announce()
    this.followRemoved()
  }

  /** The turn focus is in, by its place and its identity, once a reader is in one. */
  private held: { at: number; id: unknown } | undefined

  /** Notes the turn focus went into, or that it went somewhere else. */
  private readonly handleFocusIn = (event: FocusEvent): void => {
    const at = this.turnFrom(event.composedPath())
    if (at === undefined || at < 0) {
      this.held = undefined
      return
    }
    const id = this.fed ? this.identity(this.turns[at]) : this.messages[at]
    this.held = { at, id }
  }

  /**
   * Forgets the turn once focus moves to something outside the transcript.
   * A move to nothing is kept, since removing the turn that held focus is
   * one.
   */
  private readonly handleFocusOut = (event: FocusEvent): void => {
    const to = event.relatedTarget
    if (to instanceof Node && !this.contains(to) && !this.renderRoot?.contains?.(to)) {
      this.held = undefined
    }
  }

  /**
   * Moves focus to a neighbor where removing the turn that held it dropped
   * focus to the body: the turn that took its place, or the one before it
   * where it was the last.
   *
   * **Focus went to the body**, and Page Down did nothing until the reader
   * tabbed back into the transcript. List and Virtual List move focus to a
   * neighbor the same way, as React Aria's GridList does. Focus anywhere but
   * the body is where you put it, and is left there.
   */
  private followRemoved(): void {
    const held = this.held
    if (held === undefined) {
      return
    }
    const ids = this.fed ? this.turns.map((turn) => this.identity(turn)) : this.messages
    if (ids.includes(held.id as never)) {
      return
    }
    this.held = undefined
    const active = deepActiveElement()
    if (ids.length === 0 || (active !== null && active !== document.body)) {
      return
    }
    void this.focusTurn(Math.min(held.at, ids.length - 1))
  }

  /**
   * Hands each turn written as a child the words it is named with, once it
   * has hydrated, so its first render is the server's.
   */
  private tellTurns(): void {
    const messages = this.messages
    messages.forEach((message, at) => {
      whenHydrated(message, () => {
        message.turnWords = this.words
        message.turnPosition = at + 1
        message.turnCount = messages.length
      })
    })
  }

  /**
   * Which turn an event came from, by its place, `-1` for the transcript
   * itself, or `undefined` for anywhere else.
   */
  private turnFrom(path: readonly EventTarget[]): number | undefined {
    for (const target of path) {
      if (!(target instanceof HTMLElement)) {
        continue
      }
      if (this.fed && target.getAttribute('part') === 'turn') {
        return Number(target.dataset.index)
      }
      if (!this.fed && 'isChatMessage' in target) {
        const at = this.messages.indexOf(target as HelixHeadlessChatMessage)
        if (at >= 0) {
          return at
        }
      }
      if (target === this.log) {
        return -1
      }
    }
    return undefined
  }

  /** The place of the turn at the top of the view, or the first turn. */
  private topTurn(): number {
    const id = this.anchor?.id
    if (id === undefined) {
      return 0
    }
    const at = this.fed
      ? this.turns.findIndex((turn) => this.identity(turn) === id)
      : this.messages.indexOf(id as HelixHeadlessChatMessage)
    return Math.max(0, at)
  }

  /**
   * Moves focus to turn `at`, drawing it first where the transcript is
   * windowed and it is not drawn.
   *
   * **A turn takes focus only once a reader moves to it**, so the `tabindex`
   * it needs is written then, long after any server's markup has hydrated,
   * and never on a turn nobody moved to.
   */
  private async focusTurn(at: number): Promise<void> {
    /* A reader moving to an older turn has left the newest one, and a pinned
       transcript would take them straight back. A transcript that fits has
       no newest turn out of sight, so it stays pinned and draws no way back.

       **The update unpinning asks for runs before the turn is shown.** That
       update puts back the turn the reader was looking at, and run after the
       move it scrolled the transcript to the bottom again, where the scroll
       pinned it, with the turn a reader was on out of view. */
    const count = this.fed ? this.turns.length : this.messages.length
    const log = this.log
    const scrolls = log !== null && log !== undefined && log.scrollHeight > log.clientHeight
    if (at < count - 1 && this.pinned && scrolls && this.requestPinned(false)) {
      await this.updateComplete
    }
    await this.showTurn(at)
    /* The newest turn is the bottom, and a reader on it is following again. */
    if (at === count - 1 && !this.pinned && this.atBottom) {
      this.requestPinned(true)
    }
  }

  /** Draws turn `at` where it is windowed and not drawn, and visits it. */
  private async showTurn(at: number): Promise<void> {
    if (this.fed) {
      const drawn = (): HTMLElement | null | undefined =>
        this.renderRoot
          ?.querySelector<HTMLElement>(`[part="turn"][data-index="${at}"]`)
          ?.querySelector<HTMLElement>(':scope > *')
      if (!drawn()) {
        this.virtualize.reveal(at)
        this.virtualize.measure()
        this.requestUpdate()
        await this.updateComplete
      }
      const turn = drawn()
      if (turn) {
        this.visit(turn)
      }
      return
    }
    const message = this.messages[at]
    if (message) {
      this.visit(message)
    }
  }

  /** The turn that is a tab stop because a reader moved to it. */
  private stop: HTMLElement | undefined

  /**
   * Focuses a turn, making it the transcript's one stop a reader moved to.
   *
   * **`0`, and never `-1`.** Chromium leaves the whole of a shadow host at a
   * negative `tabindex` out of the Tab order, its own controls and what is
   * slotted into it alike, so a turn at `-1` lost its links and its Try again
   * once a reader had paged through it. The stop moves with the reader, and a
   * `tabindex` you wrote on a turn is left as it is.
   */
  private visit(turn: HTMLElement): void {
    if (this.stop !== turn) {
      this.stop?.removeAttribute('tabindex')
      this.stop = undefined
      if (!turn.hasAttribute('tabindex')) {
        turn.setAttribute('tabindex', '0')
        this.stop = turn
      }
    }
    turn.focus({ preventScroll: true })
    this.reveal(turn)
  }

  /** Where this element last scrolled the transcript to show a turn, until the scroll that follows. */
  private placed: number | undefined

  /**
   * Scrolls the transcript, and nothing around it, until `turn` is in view,
   * and notes the turn at the top as the reader's place. A pinned transcript
   * is left at the bottom, which is where whoever holds the pin wants it.
   *
   * The edge nearest the turn moves the least, and a turn taller than the
   * transcript is shown from its start.
   */
  private reveal(turn: HTMLElement): void {
    const log = this.log
    if (!log || this.pinned) {
      return
    }
    const box = log.getBoundingClientRect()
    const rect = turn.getBoundingClientRect()
    const by =
      rect.top < box.top || rect.height > box.height
        ? rect.top - box.top
        : Math.max(0, rect.bottom - box.bottom)
    if (Math.abs(by) >= 1) {
      log.scrollTop += by
      this.placed = log.scrollTop
    }
    this.remember()
  }

  /** The first control in the regions `names` holds, in their order. */
  private firstControlIn(names: readonly string[]): HTMLElement | undefined {
    for (const name of names) {
      for (const child of this.given(name)) {
        if (child instanceof HTMLElement) {
          /* A component is asked itself, since its controls are in a shadow
             root the walk below cannot see, and focusing one lands on them. */
          const found =
            child.localName.includes('-') ||
            child.matches('button, a[href], input, textarea, select, [tabindex]')
              ? child
              : firstControl([child])
          if (found) {
            return found
          }
        }
      }
    }
    return undefined
  }

  /**
   * Page Down and Page Up move between turns, and Control with End or Home
   * leaves the transcript, the keys the APG's feed answers.
   */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.shiftKey) {
      return
    }
    const step = event.key === 'PageDown' ? 1 : event.key === 'PageUp' ? -1 : 0
    const leave = event.ctrlKey && (event.key === 'End' || event.key === 'Home')
    if ((step === 0 || event.ctrlKey) && !leave) {
      return
    }
    const at = this.turnFrom(event.composedPath())
    if (at === undefined) {
      return
    }
    if (leave) {
      const target =
        event.key === 'End'
          ? this.firstControlIn(['composer'])
          : (this.firstControlIn(['header', 'actions']) ??
            (this.log?.hasAttribute('tabindex') ? this.log : undefined))
      if (target) {
        event.preventDefault()
        target.focus()
      }
      return
    }
    const count = this.fed ? this.turns.length : this.messages.length
    if (count === 0) {
      return
    }
    event.preventDefault()
    const next = at < 0 ? this.topTurn() : Math.max(0, Math.min(count - 1, at + step))
    void this.focusTurn(next)
  }

  private readonly handleSlotChange = (): void => {
    this.assign()
    this.requestUpdate()
  }

  private readonly handleSettle = (): void => {
    this.requestUpdate()
  }

  /**
   * The reader's own scrolling, which is the only thing that unpins.
   *
   * **Bound to the transcript in the template, and it has to be.** A listener on
   * the host never runs, in any phase, and capture does not rescue it: `scroll`
   * is not *composed*, so its propagation path stops at the shadow root and
   * never includes the host. Not bubbling is the red herring.
   *
   * Measured by dispatching both shapes at the transcript: with
   * `composed: false`, which is what the platform sends, the host saw zero and
   * `pinned` stayed true; with `composed: true` the host saw one and `pinned`
   * went false.
   *
   * **The scroll this element does itself must not unpin it**, which is the
   * subtle half: `scrollTop = scrollHeight` fires the same event a reader's
   * wheel does. Reading the position rather than counting events is what makes
   * that harmless, since after a programmatic scroll the position is the bottom
   * and the answer is the one that was already true.
   *
   * **Nor does the transcript growing under a reader who has not moved.** A
   * pinned reader who is suddenly far from the bottom while still at the offset
   * this element put them at has been left behind by a turn, not gone anywhere,
   * and is followed. Leaving is moving up from there.
   */
  private readonly handleScroll = (): void => {
    const log = this.log
    const nearer = this.end.scrolled()
    /* The scroll that showed a turn a reader moved to is not the reader
       coming back: read as one within `threshold` of the bottom, it pinned,
       and the pin scrolled the turn they were on out of view. */
    const placed = this.placed
    this.placed = undefined
    if (log && placed !== undefined && Math.abs(log.scrollTop - placed) < 1 && !this.pinned) {
      this.remember()
      this.reachHistory()
      return
    }
    if (this.pinned) {
      if (!this.atBottom) {
        this.follow()
      }
    } else if (nearer && this.atBottom) {
      this.requestPinned(true)
    }
    this.remember()
    this.reachHistory()
  }

  /**
   * Two turns in outline, while the conversation loads with none: one from `me`
   * and a reply of three lines, as a conversation opens.
   *
   * Boxes of this element's own rather than messages and skeletons, which
   * would each publish their parts through this one for a picture nobody
   * reads. The styled tier draws them as a message's bubble and a skeleton's
   * fill; here they are empty and draw nothing. Hidden from screen readers,
   * which hear the loading words instead. A method, so a tier above can draw a
   * different outline.
   */
  protected renderPlaceholder(): TemplateResult {
    return html`<div part="placeholder" aria-hidden="true">
      <div part="placeholder-turn" data-author="me"><span part="placeholder-line"></span></div>
      <div part="placeholder-turn">
        <span part="placeholder-line"></span><span part="placeholder-line"></span><span part="placeholder-line"></span>
      </div>
    </div>`
  }

  /** The last turn's key and how many turns there were, at the last render, to tell a turn arriving from history loading. */
  private lastTurn: { count: number; key: unknown } | undefined

  /**
   * From which turn on the turns are new at the end of the conversation this
   * render, or none: a turn added after the last one, not history loaded
   * above it and not a turn scrolled back into view. Those take
   * `data-arriving` for this render, which a stylesheet can bring in by.
   */
  private arrivingFrom(): number {
    const turns = this.turns
    const keyOf = (at: number): unknown => turns[at]?.key ?? at
    const was = this.lastTurn
    this.lastTurn =
      turns.length > 0 ? { count: turns.length, key: keyOf(turns.length - 1) } : undefined
    /* **Not the first turns read**, which are the conversation the page
       came with, read from the slot a render after the first. */
    if (!this.hasUpdated || was === undefined || turns.length <= was.count) {
      return Number.POSITIVE_INFINITY
    }
    return keyOf(was.count - 1) === was.key ? was.count : Number.POSITIVE_INFINITY
  }

  /** The turns fed as data, a window of them, between the room the rest would take. */
  private renderTurns(): TemplateResult {
    const { after, before, first, last } = this.virtualize.window
    /* **Whole pixels while the log is held at its end.** The room is an
       estimate, and a fraction in it moved the last turn by half a pixel
       depending on when the turns were handed over: December 22, 2026,
       Chromium, 2,000 turns set before and after the chat was in the page.
       A reader who has scrolled up keeps the exact room, which their place is
       measured from. */
    const room = this.pinned ? Math.round(before) : before
    const message = this.tag('chat-message')
    const arriving = this.arrivingFrom()
    /* `flex: none` inline, because the room is only room if it keeps its size:
       an empty flex item in a log that is a flex column shrinks to nothing, and
       with the spacers gone the window grew until it had drawn every turn. */
    return html`<div part="before" role="presentation" style="block-size: ${room}px; flex: none"></div>
      ${repeat(
        this.turns.slice(first, last),
        (turn, offset) => turn.key ?? first + offset,
        (turn, offset) =>
          html`<div part="turn" data-index=${first + offset} ?data-arriving=${first + offset >= arriving}>
            <${message}
              exportparts="actions: message-actions, attachments: message-attachments, avatar: message-avatar, body: message-body,
                content: message-content, indicator: message-indicator, mark: message-mark, message,
                meta: message-meta, retry: message-retry, sources: message-sources,
                state: message-state, time: message-time, work: message-work${secondNames(SECOND_NAMES.author, turn.author)}${secondNames(SECOND_NAMES.state, turn.state)}"
              author=${turn.author ?? nothing}
              author-label=${turn.authorLabel ?? nothing}
              at=${turn.at ?? nothing}
              style=${ownEntry(this.authorStyles, turn.author) ?? nothing}
              .turnWords=${this.words}
              .turnPosition=${first + offset + 1}
              .turnCount=${this.turns.length}
              .failedLabel=${this.failedLabel}
              state=${turn.state ?? nothing}
            >${turn.text}</${message}>
          </div>`,
      )}
      <div part="after" role="presentation" style="block-size: ${after}px; flex: none"></div>`
  }

  /**
   * The `resume` slot, with the way back drawn where nothing is slotted, behind a seam:
   * the slot answers a page, and this answers the tier above.
   */
  protected renderResume(): TemplateResult {
    return html`<slot name="resume"
      ><button part="resume-button" type="button">
        <span part="resume-mark" aria-hidden="true">${drawIcon(arrowDown)}</span>${this.resumeLabel}
      </button></slot
    >`
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    /* Development builds only. */
    auditName(
      this,
      () => null,
      'chat',
      () => this.label !== '',
    )
  }

  protected override render(): TemplateResult {
    const away = !this.pinned
    const fed = this.fed
    /* The header stands while either half of it is filled: a conversation with
       no title and a single control still needs the row that control sits in. */
    const titled = this.has('header') || this.has('actions')
    const busy = this.loading || this.history === 'loading'
    /* Not empty where nobody can know yet: a server, and the render that has
       to be the server's. */
    const turned = fed || this.messages.length > 0 || !this.childrenKnown
    return html`<div part="header" ?hidden=${!titled}>
        <slot name="header"></slot>
        <span part="actions" ?hidden=${!this.has('actions')}>
          <slot name="actions"></slot>
        </span>
      </div>
      <div
        part="log"
        role="log"
        aria-live="off"
        data-scroller
        aria-label=${this.label || this.fallbackLabel}
        aria-busy=${busy ? 'true' : nothing}
        ?data-windowed=${fed}
        @keydown=${this.handleLogKey}
        @scroll=${this.handleScroll}
      >
        ${this.history === 'loading' ? html`<p part="history">${this.historyText}</p>` : nothing}
        ${fed ? this.renderTurns() : nothing}
        <slot name="messages" @slotchange=${this.handleSlotChange}></slot>
        ${this.renderStatus(turned)}${this.loading && !turned ? this.renderPlaceholder() : nothing}
      </div>
      <span part="live" role="status">${keyed(this.said, this.announcement)}</span>
      <div part="resume" ?hidden=${!away} @click=${this.handleResume}>
        ${this.renderResume()}
      </div>
      <div part="status" role="status" ?data-empty=${!this.has('status') && this.typing === ''}>
        <slot name="status"></slot>${
          this.typing === ''
            ? nothing
            : html`<span part="typing"
                ><span part="indicator" aria-hidden="true"></span
                >${formatWords(this, 'typingLabel', { author: this.typing })}</span
              >`
        }
      </div>
      <div part="composer" ?hidden=${!this.has('composer')}>
        <slot name="composer"></slot>
      </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-chat': HelixHeadlessChat
  }
}
