import { cloud, microphone } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'
import { HelixBeforeListenEvent, HelixListenEvent } from '../../events/events.js'
import type { HelixElement } from '../../helix-element/helix-element.js'
import { ariaChord, matchesChord } from '../../utils/chord/chord.js'
import { drawIcon } from '../../utils/draw-icon/draw-icon.js'
import { onApple } from '../../utils/platform/platform.js'
import {
  type HoldKey,
  type HoldPhase,
  type HoldStep,
  holdDelay,
  holdElapsed,
  holdLeft,
  holdPressed,
  holdReleased,
  isHoldKey,
} from '../../utils/speech/hold.js'
import {
  pageSpeechEngine,
  type SpeechEngine,
  type SpeechSession,
} from '../../utils/speech/speech.js'
import { formatWords, words } from '../../words/words.js'
import { wordsLocale } from '../../words/words-locale.js'

// biome-ignore lint/suspicious/noExplicitAny: mixin constructors are variadic by nature
type Constructor<T> = new (...args: any[]) => T

export declare class VoiceElement {
  dictationDeniedLabel: string

  dictationDroppedLabel: string

  dictationFailedLabel: string

  dictationUnreachableLabel: string

  /** Whether the field is listening now. */
  readonly listening: boolean

  listeningLabel: string

  speechEngine: SpeechEngine | undefined

  stoppedListeningLabel: string

  voice: boolean

  voiceHold: HoldKey

  voiceHoldDelay: number

  voiceLabel: string

  voiceSentLabel: string

  voiceShortcut: string

  voiceStopLabel: string

  /** Starts listening, and returns whether it did. */
  startListening(): boolean

  /** Stops listening, keeping what was heard. */
  stopListening(): void

  /** Stops listening and drops the guess under way, keeping the phrases already settled. */
  dropListening(): void

  /** The dictation button and its status, behind a seam a tier can move. */
  protected renderVoice(): TemplateResult | typeof nothing

  /** What the dictation button draws: the microphone, or a level meter while listening. */
  protected renderVoiceGlyph(): TemplateResult

  /** The native field dictation types into. */
  protected voiceField(): HTMLInputElement | HTMLTextAreaElement | null

  /** The type of the field dictation types into. Dictation listens only in `text`, `search`, `tel` and `url`. */
  protected get voiceType(): string
}

/** A phrase that starts with punctuation joins the word before it with no space. */
const JOINS = /^[\s.,!?;:)\]}]/

/**
 * The input types dictation types into. A password is never dictated, since
 * the browser's recognizer sends what is said to a server and the guesses
 * would show in clear text, and `email` and `number` have no caret a script
 * can read or write.
 */
const DICTATED = new Set(['search', 'tel', 'text', 'url'])

/** The company a listening sends what is said to, and its hosts. */
interface SentTo {
  company: string
  hosts: readonly string[]
}

/** Keys that change nothing in the field, so pressing one leaves dictation running. */
const HELD = new Set(['Alt', 'CapsLock', 'Control', 'Meta', 'Shift'])

/**
 * Adds dictation to a field: `voice` draws a button that listens through the
 * page's speech engine and types what it hears at the caret.
 *
 * **What is heard goes in through the field's own `input` event.** A guess is
 * written where the caret was and replaced by each better guess, and the
 * settled phrase replaces the last guess, each an `input` like a key press, so
 * a field's value, its validation and a framework's state follow it with no
 * code of their own. A space is put before a phrase that does not start with
 * punctuation when the text before it does not end in one.
 *
 * The button is drawn only once the page has been read, since a server cannot
 * ask whether the browser has an engine, and only where it has one.
 *
 * **Three ways to listen besides the button.** Holding Space in an empty
 * field, or Alt with `voice-hold="alt"`, listens until the key goes up and
 * keeps what was heard; the hold's rules are `holdPressed` and its siblings.
 * `voice-shortcut`, Command+D or Control+D by default, starts and stops
 * listening from the field. Escape while listening drops the guess under way
 * and stops, keeping the phrases already settled.
 *
 * **Where the voice goes is drawn while it goes.** While the engine sends
 * audio away, by its `hosts` or by its listener's `where`, the `voice-where`
 * part shows a cloud and "Your voice is sent to {company} while you speak.",
 * and the host holds the `voice-sent` state. An engine that keeps the audio on
 * the device draws nothing.
 */
export const MixinVoice = <T extends Constructor<HelixElement>>(Base: T) => {
  class Voice extends Base {
    static words = ''

    /** What a screen reader hears when the browser or the reader refuses the microphone. */
    @words
    @property({ attribute: 'dictation-denied-label' })
    dictationDeniedLabel = 'Dictation needs the microphone'

    /** What a screen reader hears when Escape, or a key typed during a hold, drops the guess under way. */
    @words
    @property({ attribute: 'dictation-dropped-label' })
    dictationDroppedLabel = 'Dropped what was being heard'

    /** What a screen reader hears when listening ends with an error that has no label of its own. */
    @words
    @property({ attribute: 'dictation-failed-label' })
    dictationFailedLabel = 'Dictation stopped with an error'

    /** What a screen reader hears when the recognizer cannot reach its speech service. */
    @words
    @property({ attribute: 'dictation-unreachable-label' })
    dictationUnreachableLabel = 'Dictation could not reach the speech service'

    /** What a screen reader hears as listening starts. */
    @words
    @property({ attribute: 'listening-label' })
    listeningLabel = 'Listening'

    /**
     * The engine this field listens through, in place of the one
     * `registerSpeechEngine` gave the page, or the browser's own.
     */
    @property({ attribute: false })
    speechEngine: SpeechEngine | undefined = undefined

    /** What a screen reader hears as listening stops. */
    @words
    @property({ attribute: 'stopped-listening-label' })
    stoppedListeningLabel = 'Stopped listening'

    /**
     * Draws a button that listens for dictation and types what it hears at
     * the caret. Nothing listens until the button is pressed, and the
     * microphone is let go as listening stops. An input of type `password`,
     * `email` or `number` draws no button.
     */
    @property({ type: Boolean })
    voice = false

    /**
     * The key held to dictate: `space` in an empty field, `alt` (either Alt
     * key, pressed alone) with text in it or not, or `off`. A tap types what
     * the key types; held for `voice-hold-delay`, it listens until it goes up.
     */
    @property({ attribute: 'voice-hold' })
    voiceHold: HoldKey = 'space'

    /** How long, in milliseconds, the key is held before listening starts, from 150 to 800. */
    @property({ attribute: 'voice-hold-delay', type: Number })
    voiceHoldDelay = 250

    /** The dictation button's name while it is not listening. */
    @words
    @property({ attribute: 'voice-label' })
    voiceLabel = 'Dictate'

    /**
     * What `voice-where` says while the engine sends audio away, with
     * `{company}` the company it goes to.
     */
    @words
    @property({ attribute: 'voice-sent-label' })
    voiceSentLabel = 'Your voice is sent to {company} while you speak.'

    /**
     * The chord that starts and stops listening while focus is in the field,
     * as Kbd writes one: `mod` is Command on an Apple keyboard and Control
     * elsewhere. Empty for none.
     */
    @property({ attribute: 'voice-shortcut' })
    voiceShortcut = 'mod+d'

    /** The dictation button's name while it listens. */
    @words
    @property({ attribute: 'voice-stop-label' })
    voiceStopLabel = 'Stop dictation'

    @state()
    private heard = false

    /** What the status region says, which a screen reader announces. */
    @state()
    private said = ''

    /** Where the current listening sends what is said, while it sends it away. */
    @state()
    private sentTo: SentTo | undefined = undefined

    private session: SpeechSession | undefined

    /** Where a hold to dictate is. */
    private holdPhase: HoldPhase = 'idle'

    private holdTimer: ReturnType<typeof setTimeout> | undefined

    /** Where the current guess sits in the field's value. */
    private guess: [number, number] = [0, 0]

    /** The field's value as dictation last left it, to tell a write from elsewhere. */
    private wrote = ''

    /** Whether the field is listening for dictation now. */
    get listening(): boolean {
      return this.heard
    }

    protected voiceField(): HTMLInputElement | HTMLTextAreaElement | null {
      return null
    }

    private get engine(): SpeechEngine {
      return this.speechEngine ?? pageSpeechEngine()
    }

    /** The type of the field dictation types into, which Input reads from its own `type`. */
    protected get voiceType(): string {
      return 'text'
    }

    /**
     * Whether the engine can listen here: never on a server or while hydrating
     * what one sent, which cannot ask the browser, so the button arrives with
     * the render that follows, and never in a field whose type it cannot type into.
     */
    private get voiceReady(): boolean {
      return (
        DICTATED.has(this.voiceType) &&
        (this as unknown as { childrenKnown: boolean }).childrenKnown &&
        this.engine.available()
      )
    }

    /** The button waits for the render after a hydration, which a field may not ask for itself. */
    protected override firstUpdated(changed: PropertyValues): void {
      super.firstUpdated(changed)
      if (this.voice) {
        this.finishHydration()
      }
    }

    protected override updated(changed: PropertyValues): void {
      super.updated(changed)
      if ((changed.has('voice') && !this.voice) || (this.heard && !this.voiceReady)) {
        this.stopListening()
      }
    }

    override connectedCallback(): void {
      super.connectedCallback()
      /* In capture, so a hold and the shortcut are decided before the field's
         own keys, and a key they spend never reaches it. */
      this.addEventListener('keydown', this.handleHoldDown, true)
      this.addEventListener('keyup', this.handleHoldUp, true)
      this.addEventListener('focusout', this.handleHoldLeft)
    }

    override disconnectedCallback(): void {
      super.disconnectedCallback()
      this.removeEventListener('keydown', this.handleHoldDown, true)
      this.removeEventListener('keyup', this.handleHoldUp, true)
      this.removeEventListener('focusout', this.handleHoldLeft)
      this.holdStep({ effects: ['disarm'], phase: 'idle', prevent: false })
      this.stopListening()
    }

    /**
     * Starts listening, as pressing the dictation button does, and returns
     * whether it did. It does not where `voice` drew no button, where the
     * field has nowhere to type, or where a listener refused
     * `helix-before-listen`.
     */
    startListening(): boolean {
      if (this.heard) {
        return true
      }
      const field = this.voiceField()
      if (!field || !this.voiceReady || !this.dispatchEvent(new HelixBeforeListenEvent())) {
        return false
      }
      this.guess = [
        field.selectionStart ?? field.value.length,
        field.selectionEnd ?? field.value.length,
      ]
      this.wrote = field.value
      this.heard = true
      this.said = this.listeningLabel
      ;(this as unknown as { toggleState(name: string, on: boolean): void }).toggleState(
        'listening',
        true,
      )
      field.addEventListener('keydown', this.handleVoiceKey)
      field.addEventListener('pointerdown', this.handleVoicePointer)
      const engine = this.engine
      this.sendTo(engine.company, engine.hosts ?? [])
      let session: SpeechSession
      try {
        session = engine.listen({
          lang: wordsLocale(this),
          listener: {
            end: (reason, message) => this.ended(reason, message),
            final: (text) => this.place(text, true),
            level: (level) => {
              this.style.setProperty('--dictation-level', level.toFixed(3))
              const meter = this.partNamed<HTMLElement & { level: number }>('voice-level')
              if (meter) {
                meter.level = level
              }
            },
            partial: (text) => this.place(text, false),
            where: (company, hosts) => {
              if (this.heard) {
                this.sendTo(company, hosts)
              }
            },
          },
        })
      } catch {
        this.ended()
        return false
      }
      /* The engine can end before it returns, when the browser refuses to
         start. The field is already quiet. Drop the session so a later press
         starts clean. */
      if (!this.heard) {
        try {
          session.stop()
        } catch {
          /* The session already ended. */
        }
        return false
      }
      this.session = session
      return true
    }

    /** Stops listening, keeping what was heard in the field. */
    stopListening(): void {
      this.session?.stop()
      this.ended()
    }

    /**
     * Stops listening and takes the guess under way out of the field, as
     * Escape does. The phrases the engine already settled stay, each having
     * gone in through its own `input`.
     */
    dropListening(): void {
      if (!this.heard) {
        return
      }
      const field = this.voiceField()
      const [start, end] = this.guess
      const session = this.session
      /* Quiet first, so a guess the engine sends as it stops lands nowhere. */
      this.ended('dropped')
      if (field && end > start && field.value === this.wrote) {
        field.setRangeText('', start, end, 'end')
        field.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            composed: true,
            inputType: 'deleteContent',
          }),
        )
      }
      session?.stop()
    }

    /** Records where the listening sends what is said, which `voice-where` draws. */
    private sendTo(company: string | undefined, hosts: readonly string[]): void {
      const away = hosts.length > 0
      this.sentTo = away ? { company: company ?? hosts[0] ?? '', hosts } : undefined
      ;(this as unknown as { toggleState(name: string, on: boolean): void }).toggleState(
        'voice-sent',
        away,
      )
      if (away && this.heard) {
        this.said = formatWords(this, 'voiceSentLabel', { company: this.sentTo?.company ?? '' })
      }
    }

    private ended(reason?: 'dropped' | 'ended' | 'error' | 'stopped', message?: string): void {
      if (!this.heard) {
        return
      }
      this.session = undefined
      this.heard = false
      this.sendTo(undefined, [])
      this.said =
        reason === 'error'
          ? this.failure(message)
          : reason === 'dropped'
            ? this.dictationDroppedLabel
            : this.stoppedListeningLabel
      this.style.removeProperty('--dictation-level')
      ;(this as unknown as { toggleState(name: string, on: boolean): void }).toggleState(
        'listening',
        false,
      )
      this.voiceField()?.removeEventListener('keydown', this.handleVoiceKey)
      this.voiceField()?.removeEventListener('pointerdown', this.handleVoicePointer)
    }

    /** What the status region says for an error, by the Web Speech API's code where it has one. */
    private failure(message: string | undefined): string {
      if (message === 'network') {
        return this.dictationUnreachableLabel
      }
      if (
        message === 'not-allowed' ||
        message === 'service-not-allowed' ||
        message === 'audio-capture'
      ) {
        return this.dictationDeniedLabel
      }
      return this.dictationFailedLabel
    }

    /** Writes a guess, or the phrase it settled on, over the last guess. */
    private place(text: string, settled: boolean): void {
      const field = this.voiceField()
      if (!field || !this.heard) {
        return
      }
      /* The value changed under the guess, from a script or a framework
         setting `value`, so the old range points at other text. The guess
         starts again at the caret, and what it held is gone with the write. */
      if (field.value !== this.wrote) {
        const at = field.selectionEnd ?? field.value.length
        this.guess = [at, at]
      }
      const [start, end] = this.guess
      const before = field.value.slice(0, start)
      const spaced =
        text !== '' && before !== '' && !/\s$/.test(before) && !JOINS.test(text) ? ` ${text}` : text
      field.setRangeText(spaced, start, end, 'end')
      this.wrote = field.value
      this.guess = settled
        ? [start + spaced.length, start + spaced.length]
        : [start, start + spaced.length]
      field.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          data: spaced,
          inputType: 'insertText',
        }),
      )
      if (settled && text !== '') {
        this.dispatchEvent(new HelixListenEvent({ text }))
      }
    }

    /**
     * Escape stops listening and is spent on it. Any other key that writes
     * or moves the caret stops listening too, and does what it does, since
     * the next guess would be written over the place the reader left.
     */
    private readonly handleVoiceKey = (event: Event): void => {
      const { code, key } = event as KeyboardEvent
      if (!this.heard || HELD.has(key)) {
        return
      }
      /* The held key's own repeats are the hold's. */
      if (this.holdPhase !== 'idle' && isHoldKey(code, this.voiceHold)) {
        return
      }
      if (key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        this.dropListening()
        return
      }
      this.stopListening()
    }

    /** Whether a key event came from the field dictation types into. */
    private fromField(event: Event): HTMLInputElement | HTMLTextAreaElement | null {
      const field = this.voiceField()
      return this.voice && field && event.composedPath().includes(field) ? field : null
    }

    /** Whether a hold may start listening now: the button is drawn and can be pressed. */
    private get holdReady(): boolean {
      const off = (this as unknown as { isDisabled?: boolean }).isDisabled === true
      const readOnly = (this as unknown as { readOnly?: boolean }).readOnly === true
      return !this.heard && !off && !readOnly && this.voiceReady
    }

    /** Runs a hold's effects in turn, and moves it to the step's phase. */
    private holdStep(step: HoldStep, event?: Event): void {
      this.holdPhase = step.phase
      if (step.prevent) {
        event?.preventDefault()
      }
      for (const effect of step.effects) {
        if (effect === 'arm' || effect === 'disarm') {
          clearTimeout(this.holdTimer)
          this.holdTimer = undefined
        }
        if (effect === 'arm') {
          this.holdTimer = setTimeout(() => {
            this.holdTimer = undefined
            const field = this.voiceField()
            this.holdStep(
              holdElapsed(this.holdPhase, this.voiceHold, {
                ready: this.holdReady,
                value: field?.value ?? '',
              }),
            )
          }, holdDelay(this.voiceHoldDelay))
        } else if (effect === 'unspace') {
          const field = this.voiceField()
          if (field?.value === ' ') {
            field.setRangeText('', 0, 1, 'end')
            field.dispatchEvent(
              new InputEvent('input', {
                bubbles: true,
                composed: true,
                inputType: 'deleteContentBackward',
              }),
            )
          }
        } else if (effect === 'start') {
          if (!this.startListening()) {
            this.holdPhase = 'spent'
          }
        } else if (effect === 'stop') {
          this.stopListening()
        } else if (effect === 'discard') {
          this.dropListening()
        }
      }
    }

    /**
     * A key going down in the field: the shortcut, Escape while listening,
     * and then a hold. Each one the field acts on is spent here.
     */
    private readonly handleHoldDown = (event: KeyboardEvent): void => {
      const field = this.fromField(event)
      if (!field) {
        return
      }
      if (
        this.voiceShortcut !== '' &&
        !event.repeat &&
        matchesChord(event, this.voiceShortcut, onApple())
      ) {
        event.preventDefault()
        event.stopPropagation()
        this.holdStep({ effects: ['disarm'], phase: 'idle', prevent: false })
        if (this.heard) {
          this.stopListening()
        } else if (this.holdReady) {
          this.startListening()
        }
        return
      }
      if (this.heard && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        /* A key still held is spent until it goes up, so it starts nothing more. */
        this.holdStep({
          effects: ['disarm'],
          phase: this.holdPhase === 'idle' ? 'idle' : 'spent',
          prevent: false,
        })
        this.dropListening()
        return
      }
      this.holdStep(
        holdPressed(this.holdPhase, event, this.voiceHold, {
          ready: this.holdReady,
          value: field.value,
        }),
        event,
      )
    }

    /** A key going up: the held key stops listening, keeping the words. */
    private readonly handleHoldUp = (event: KeyboardEvent): void => {
      if (this.holdPhase === 'idle' || !this.fromField(event)) {
        return
      }
      this.holdStep(holdReleased(this.holdPhase, event, this.voiceHold), event)
    }

    /** Focus leaving the field ends a hold, where no key-up will reach it. */
    private readonly handleHoldLeft = (event: FocusEvent): void => {
      if (this.holdPhase === 'idle' || !this.fromField(event)) {
        return
      }
      this.holdStep(holdLeft(this.holdPhase))
    }

    /** A press in the field moves the caret, so it stops listening as a key does. */
    private readonly handleVoicePointer = (): void => {
      this.stopListening()
    }

    /**
     * The microphone, or while the field listens, the tier's Voice Level
     * drawing the microphone's level as a few bars in its place.
     *
     * **Only where the tier defines one.** Voice Level is styled only, so a
     * headless field keeps the microphone while it listens, and its button
     * says so in `aria-pressed` and its name. The level is set on the meter
     * from each reading, with no render, about thirty times a second.
     */
    protected renderVoiceGlyph(): TemplateResult {
      const tier = (this.constructor as typeof HelixElement & { tier: string }).tier
      if (this.heard && customElements.get(`${tier}voice-level`)) {
        const meter = this.tag('voice-level')
        return html`<${meter} part="voice-level" exportparts="canvas: voice-level-canvas" aria-hidden="true" pattern="spectrum"></${meter}>`
      }
      return drawIcon(microphone)
    }

    protected renderVoice(): TemplateResult | typeof nothing {
      if (!this.voice || !this.voiceReady) {
        return nothing
      }
      const off = (this as unknown as { isDisabled?: boolean }).isDisabled === true
      const readOnly = (this as unknown as { readOnly?: boolean }).readOnly === true
      const sentence = this.sentTo
        ? formatWords(this, 'voiceSentLabel', { company: this.sentTo.company })
        : ''
      return html`<button
          part="voice${this.heard ? ' voice-listening' : ''}"
          type="button"
          aria-label=${this.heard ? this.voiceStopLabel : this.voiceLabel}
          aria-keyshortcuts=${this.voiceShortcut === '' ? nothing : ariaChord(this.voiceShortcut, onApple())}
          aria-pressed=${this.heard ? 'true' : 'false'}
          ?disabled=${off || readOnly}
          @click=${() => {
            if (this.heard) {
              this.stopListening()
            } else {
              this.startListening()
            }
          }}
        >
          ${this.renderVoiceGlyph()}
        </button
        >${
          this.sentTo
            ? html`<span part="voice-where" title=${sentence}
                >${drawIcon(cloud)}<span>${sentence}</span></span
              >`
            : nothing
        }<span part="voice-status" data-spoken role="status">${this.said}</span>`
    }
  }

  return Voice as unknown as Constructor<VoiceElement> & T
}
