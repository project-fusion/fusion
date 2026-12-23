import {
  browserSpeech,
  onDevice,
  pageSpeechEngine,
  recognizeSpeech,
  type SpeechListener,
  type SpeechSession,
} from '@fusion.dev/helix-core'
import type { PreviewMessage, PreviewSpeechStart } from './sandbox-preview.js'

/**
 * How long the button's words stand before a press on it counts, in
 * milliseconds, so a press is on words there was time to read.
 */
const READING = 1000

/** One ask to listen, and where its answers go. */
interface Ask {
  message: PreviewSpeechStart
  port: MessagePort | undefined
  source: Window
}

/**
 * Dictation for a frame that cannot listen for itself.
 *
 * **A frame's ask starts nothing.** It is `asked` until the button outside the
 * frame is pressed, which calls `press`, and `listening` until that button is
 * pressed again, the field stops it, or the frame changes. Once a listening is
 * over nothing more of it reaches the frame, so words an engine settles late
 * never arrive in the next document.
 */
export class PreviewDictation {
  /** What the button outside the frame is for now. */
  phase: 'asked' | 'idle' | 'listening' = 'idle'

  private ask: Ask | undefined
  /** When `phase` changed, and the button's words with it. */
  private changedAt = 0
  private session: SpeechSession | undefined

  /**
   * @param scope - The window that holds the frame, whose recognizer listens
   * @param changed - Called when `phase` changes
   * @param own - Whether an engine the page registered may listen, which runs
   *   in the page and so serves only a frame the page itself holds
   */
  constructor(
    private readonly scope: () => Window,
    private readonly changed: () => void,
    private readonly own: boolean,
  ) {}

  /** Takes a frame's ask to start or stop, and returns whether the message was one. */
  take(event: MessageEvent, restricted: boolean): boolean {
    const data = event.data as PreviewMessage | undefined
    if (data?.type === 'helix-speech-start') {
      this.cancel()
      const ask = { message: data, port: event.ports[0], source: event.source as Window }
      if (restricted) {
        this.tell(ask, { kind: 'error' })
        return true
      }
      this.ask = ask
      this.move('asked')
      return true
    }
    if (data?.type === 'helix-speech-stop') {
      if (this.ask?.message.id === data.id) {
        this.stop()
      }
      return true
    }
    return false
  }

  /**
   * Starts or stops, whichever the button outside the frame says. Called by
   * that button and nothing else, and does nothing until its words have stood
   * for `READING`.
   */
  press(): void {
    if (performance.now() - this.changedAt < READING) {
      return
    }
    if (this.phase === 'listening') {
      this.stop()
    } else {
      this.start()
    }
  }

  /** Listens for the frame that asked. */
  private start(): void {
    const ask = this.ask
    if (!ask || this.phase !== 'asked') {
      return
    }
    const say = (answer: Parameters<PreviewDictation['tell']>[1]): void => {
      if (this.ask === ask) {
        this.tell(ask, answer)
      }
    }
    const listener: SpeechListener = {
      end: (reason, message) => {
        say({ error: message, kind: reason === 'ended' ? 'end' : reason })
        if (this.ask === ask) {
          this.clear()
        }
      },
      final: (text) => say({ kind: 'final', text }),
      level: (level) => say({ kind: 'level', level }),
      partial: (text) => say({ kind: 'partial', text }),
      where: (company, hosts) => say({ company, hosts: [...hosts], kind: 'where' }),
    }
    const { lang } = ask.message
    const local = ask.message.local === true
    this.move('listening')
    const engine = pageSpeechEngine()
    const session =
      engine !== browserSpeech && this.own
        ? (local ? onDevice(engine) : engine).listen({ lang, listener })
        : recognizeSpeech(lang, listener, { local, scope: this.scope() })
    /* An engine may end before it returns, and has then nothing to stop. */
    if (this.ask === ask) {
      this.session = session
    } else {
      session.stop()
    }
  }

  /** Stops, and lets the engine send what it had heard. */
  stop(): void {
    if (this.phase === 'asked' && this.ask) {
      this.tell(this.ask, { kind: 'stopped' })
      this.clear()
      return
    }
    this.session?.stop()
  }

  /** Stops, and sends the frame nothing more: its document or its example has changed. */
  cancel(): void {
    const session = this.session
    this.clear()
    session?.stop()
  }

  private clear(): void {
    this.ask = undefined
    this.session = undefined
    this.move('idle')
  }

  private move(phase: PreviewDictation['phase']): void {
    if (this.phase !== phase) {
      this.phase = phase
      this.changedAt = performance.now()
      this.changed()
    }
  }

  private tell(
    { message, port, source }: Ask,
    answer: {
      company?: string | undefined
      error?: string | undefined
      hosts?: string[] | undefined
      kind: 'end' | 'error' | 'final' | 'level' | 'partial' | 'stopped' | 'where'
      level?: number | undefined
      text?: string | undefined
    },
  ): void {
    const heard = { ...answer, id: message.id, type: 'helix-speech-heard' }
    if (port) {
      port.postMessage(heard)
    } else {
      source.postMessage(heard, '*')
    }
  }
}
