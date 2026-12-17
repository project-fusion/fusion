/**
 * What a field listens through when a reader dictates into it.
 *
 * **An engine is an interface, so the browser's recognizer is one engine of
 * several.** Helix ships `browserSpeech`, on the Web Speech API, and an app
 * with recognizers of its own, a desktop shell with a local model or a
 * service with a streaming API, registers one with `registerSpeechEngine` for
 * every field on the page, or gives one field its own through `speechEngine`.
 */

/** What an engine tells a field as it listens. */
export interface SpeechListener {
  /** Listening stopped, because it was asked to, because the engine ended, or because of an error. */
  end(reason: 'ended' | 'error' | 'stopped', message?: string): void
  /** A phrase the engine has settled on. The guess before it is replaced by it. */
  final(text: string): void
  /** How loud the microphone is, from 0 to 1, with the spectrum's bands where the engine has them. */
  level?(level: number, bands?: readonly number[]): void
  /** The engine's guess at the phrase being spoken, which the next guess or `final` replaces. */
  partial(text: string): void
  /**
   * Where this listening sends what is said, once the engine knows: the
   * company and its hosts, or no hosts where the audio stays on the device.
   * It replaces the engine's own `company` and `hosts` for this listening,
   * and is called before any audio leaves the page, so a field can say so
   * while the reader speaks. `browserSpeech` calls it, since whether the
   * browser recognizes on the device is known only once it is asked.
   */
  where?(company: string | undefined, hosts: readonly string[]): void
}

/** A listening an engine started, which the field stops. */
export interface SpeechSession {
  stop(): void
}

/**
 * A speech recognizer a field can listen through.
 *
 * **An engine that sends audio off the device says where.** `company` names
 * who receives it and `hosts` the hosts or domains it goes to. While a field
 * listens through an engine with `hosts`, it draws its `voice-where` part,
 * which says "Your voice is sent to {company} while you speak." An engine
 * with no `hosts`, or an empty list, keeps the audio on the device, and the
 * field says nothing. An engine that learns where only as it listens tells
 * the field through its listener's `where`.
 */
export interface SpeechEngine {
  /** Whether the engine can listen on this page now. A field draws no dictation button where it cannot. */
  available(): boolean
  /** The company the engine sends what is said to, such as `Deepgram`. */
  readonly company?: string
  /** The hosts or domains the engine sends audio to. Empty or absent: the audio stays on the device. */
  readonly hosts?: readonly string[]
  /** Starts listening in a language, a BCP 47 tag such as `en-US`, telling `listener` what it hears. */
  listen(options: { lang: string; listener: SpeechListener }): SpeechSession
}

/**
 * Who receives what is said when the browser recognizes through its service,
 * from the user agent: Edge sends it to Microsoft, Safari to Apple, and
 * Chrome and the other Chromium browsers to Google. Chrome's service is
 * `www.google.com`; Apple and Microsoft publish no host, so their domain
 * stands in. Brave has no key for Google's service and reaches none, which
 * this still names, since a reader is better told too much here than too little.
 */
export const speechService = (
  scope: { navigator?: { userAgent?: string; vendor?: string } } = globalThis as never,
): { company: string; hosts: readonly string[] } => {
  const agent = scope.navigator?.userAgent ?? ''
  if (/\bEdg(e|A|iOS)?\//.test(agent)) {
    return { company: 'Microsoft', hosts: ['microsoft.com'] }
  }
  if ((scope.navigator?.vendor ?? '').startsWith('Apple')) {
    return { company: 'Apple', hosts: ['apple.com'] }
  }
  return { company: 'Google', hosts: ['www.google.com'] }
}

/** The parts of the Web Speech API this reads, which TypeScript's DOM types do not carry. */
interface RecognitionResult {
  0?: { transcript: string }
  isFinal: boolean
}

interface Recognition extends EventTarget {
  continuous: boolean
  interimResults: boolean
  lang: string
  onaudiostart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null
  start(): void
  stop(): void
}

type RecognitionConstructor = new () => Recognition

const recognizer = (scope: object = globalThis): RecognitionConstructor | undefined => {
  const here = scope as {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  return here.SpeechRecognition ?? here.webkitSpeechRecognition
}

/**
 * Reads the microphone's loudness for a level meter, from a stream of its own
 * the recognizer does not share, and returns what stops it. Nothing happens
 * where the page has no microphone or the reader refuses it.
 */
const meter = (report: (level: number, bands: readonly number[]) => void): (() => void) => {
  let stopped = false
  let release = (): void => {}
  const devices = (globalThis.navigator as Navigator | undefined)?.mediaDevices
  const Context = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext
  if (!devices?.getUserMedia || !Context) {
    return () => {}
  }
  void devices
    .getUserMedia({ audio: true })
    .then((stream) => {
      if (stopped) {
        for (const track of stream.getTracks()) {
          track.stop()
        }
        return
      }
      const context = new Context()
      const tap = context.createAnalyser()
      tap.fftSize = 256
      context.createMediaStreamSource(stream).connect(tap)
      const samples = new Uint8Array(tap.fftSize)
      const spectrum = new Uint8Array(tap.frequencyBinCount)
      const timer = setInterval(() => {
        tap.getByteTimeDomainData(samples)
        tap.getByteFrequencyData(spectrum)
        let sum = 0
        for (const sample of samples) {
          const centered = (sample - 128) / 128
          sum += centered * centered
        }
        /* Square root of the mean square, scaled so a voice at speaking level reads near the top. */
        const level = Math.min(1, Math.sqrt(sum / samples.length) * 4)
        const bands = Array.from({ length: 8 }, (_, band) => {
          const from = Math.floor((band / 8) * spectrum.length)
          const to = Math.floor(((band + 1) / 8) * spectrum.length)
          let peak = 0
          for (let at = from; at < to; at += 1) {
            peak = Math.max(peak, spectrum[at] ?? 0)
          }
          return peak / 255
        })
        report(level, bands)
      }, 50)
      release = () => {
        clearInterval(timer)
        for (const track of stream.getTracks()) {
          track.stop()
        }
        void context.close()
      }
    })
    .catch(() => {})
  return () => {
    stopped = true
    release()
  }
}

/**
 * Whether the browser can recognize a language on the device, from Chrome's
 * `SpeechRecognition.available`. `downloadable` and `downloading` need
 * `install` first.
 */
type LocalAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

interface LocalRecognizer {
  available?(options: { langs: string[]; processLocally: boolean }): Promise<LocalAvailability>
  install?(options: { langs: string[]; processLocally: boolean }): Promise<boolean>
}

/** The languages an install was started for on this page, which are not asked for twice. */
const installing = new Set<string>()

/**
 * Whether `Constructor` can listen to `lang` on the device now. Where the
 * browser offers to install the language, the install starts and this
 * answers `false`, so this press listens through the browser's service and a
 * later one on the device. An install can stay `downloading` for good: Brave
 * offers one and never finishes it. Anything that fails answers `false`.
 */
const listenLocally = async (
  Constructor: RecognitionConstructor,
  lang: string,
): Promise<boolean> => {
  const local = Constructor as unknown as LocalRecognizer
  if (!local.available || !local.install) {
    return false
  }
  const options = { langs: [lang], processLocally: true }
  try {
    const state = await local.available(options)
    if (state === 'available') {
      return true
    }
    if (state === 'unavailable') {
      return false
    }
    /* The install needs a recent press. The press on the dictation button
       counts here, and in the page that holds the frame it was made in. */
    if (!installing.has(lang)) {
      installing.add(lang)
      void local
        .install(options)
        .catch(() => false)
        .then(() => installing.delete(lang))
    }
    return false
  } catch {
    return false
  }
}

/**
 * Listens with the browser's recognizer in this page, or in `scope`, a window
 * of the same origin. A field in a sandboxed frame cannot: its origin is
 * opaque, and the recognizer refuses it.
 *
 * **It recognizes on the device where the language is installed**, and
 * through the browser's service where it is not. A press starts the install
 * where the browser offers one. Chrome's service is Google's, and Chromium browsers without Google's
 * keys, such as Brave, reach no service at all and end with `network`.
 *
 * `meter` reads loudness for the dictation button's level from a second
 * capture of the microphone, opened on the recognizer's `audiostart`. Opened
 * at the same time as the recognizer, that capture ended recognition after the
 * permission prompt. Turn it off with `meter: false`.
 *
 * `local: true` listens on the device or not at all. Where the language is
 * not installed, the listening ends with `language-not-supported` before the
 * microphone opens, after starting the install where the browser offers one,
 * and never reaches the browser's service.
 *
 * Before the recognizer starts, `listener.where` hears where it sends what is
 * said: nowhere on the device, and `speechService()` through the service.
 */
export const recognizeSpeech = (
  lang: string,
  listener: SpeechListener,
  options?: { local?: boolean; meter?: boolean; scope?: Window },
): SpeechSession => {
  const Constructor = recognizer(options?.scope ?? globalThis)
  if (!Constructor) {
    listener.end('error', 'This browser has no speech recognition.')
    return { stop: () => {} }
  }
  let asked = false
  let ended = false
  let recognition: Recognition | undefined
  let quiet = (): void => {}
  let metering = false
  const startMeter = (): void => {
    if (options?.meter === false || metering || ended) {
      return
    }
    metering = true
    quiet = meter((level, bands) => listener.level?.(level, bands))
  }
  const end = (reason: 'ended' | 'error' | 'stopped', message?: string): void => {
    if (ended) {
      return
    }
    ended = true
    quiet()
    listener.end(reason, message)
  }
  /* `processLocally` is set only where the language is installed. Set where
     it is not, the recognizer ends with `language-not-supported` before it
     asks for the microphone. */
  const listen = (locally: boolean): void => {
    const current = new Constructor()
    recognition = current
    current.continuous = true
    current.interimResults = true
    current.lang = lang
    if (locally) {
      ;(current as Recognition & { processLocally?: boolean }).processLocally = true
      listener.where?.(undefined, [])
    } else {
      const service = speechService(options?.scope as never)
      listener.where?.(service.company, service.hosts)
    }
    let failed: string | undefined
    let heard = false
    current.onaudiostart = startMeter
    current.onresult = (event) => {
      heard = true
      let guess = ''
      for (let at = event.resultIndex; at < event.results.length; at += 1) {
        const result = event.results[at] as RecognitionResult
        const text = result[0]?.transcript ?? ''
        if (result.isFinal) {
          listener.final(text.trim())
        } else {
          guess += text
        }
      }
      if (guess !== '') {
        listener.partial(guess.trim())
      }
    }
    /* `no-speech` is a silence long enough that the recognizer gave up, and
       `aborted` is a stop. Neither is a failure the reader needs told. */
    current.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        failed = event.error
      }
    }
    current.onend = () => {
      /* The device refused a language it said it had. The service may still
         take it, unless the page asked for the device alone. */
      if (locally && !options?.local && !asked && !heard && failed === 'language-not-supported') {
        listen(false)
        return
      }
      end(failed ? 'error' : asked ? 'stopped' : 'ended', failed)
    }
    try {
      current.start()
    } catch (error) {
      end('error', error instanceof Error ? error.message : 'not-allowed')
    }
  }
  void listenLocally(Constructor, lang).then((locally) => {
    if (asked) {
      end('stopped')
      return
    }
    if (options?.local && !locally) {
      end('error', 'language-not-supported')
      return
    }
    listen(locally)
  })
  return {
    stop: () => {
      asked = true
      if (recognition) {
        recognition.stop()
      }
    },
  }
}

const opaqueFrame = (): boolean => {
  const here = globalThis as { origin?: string; parent?: Window }
  return here.origin === 'null' && here.parent !== undefined && here.parent !== (here as Window)
}

let relayId = 0

/** What the page that listens for a frame sends back to it. */
interface Heard {
  company?: string
  error?: string
  hosts?: string[]
  id?: number
  kind?: string
  level?: number
  text?: string
  type?: string
}

/** Asks the page that framed this one to listen, and reports what it hears. */
const relaySpeech = (lang: string, listener: SpeechListener, local = false): SpeechSession => {
  relayId += 1
  const id = relayId
  const parent = (globalThis as unknown as Window).parent
  const channel = new MessageChannel()
  const take = (data: Heard | undefined): void => {
    if (data?.type !== 'helix-speech-heard' || data.id !== id) {
      return
    }
    if (data.kind === 'partial' && data.text) {
      listener.partial(data.text)
    } else if (data.kind === 'level' && typeof data.level === 'number') {
      listener.level?.(data.level)
    } else if (data.kind === 'final' && data.text) {
      listener.final(data.text)
    } else if (data.kind === 'where') {
      listener.where?.(data.company, data.hosts ?? [])
    } else if (data.kind === 'error' || data.kind === 'end' || data.kind === 'stopped') {
      channel.port1.onmessage = null
      window.removeEventListener('message', onMessage)
      listener.end(
        data.kind === 'error' ? 'error' : data.kind === 'stopped' ? 'stopped' : 'ended',
        data.error,
      )
    }
  }
  const onMessage = (event: MessageEvent): void => {
    const data = event.data as Heard | undefined
    if (data?.type !== 'helix-speech-heard' || data.id !== id) {
      return
    }
    /* A reply on the window is accepted from the parent. A sandboxed frame
       often receives `source` as null, and another opaque frame is not the parent. */
    if (event.source !== parent && event.origin === 'null') {
      return
    }
    take(data)
  }
  channel.port1.onmessage = (event: MessageEvent) => {
    take(event.data as Heard)
  }
  window.addEventListener('message', onMessage)
  parent.postMessage(
    local
      ? { id, lang, local, type: 'helix-speech-start' }
      : { id, lang, type: 'helix-speech-start' },
    '*',
    [channel.port2],
  )
  return {
    stop: () => {
      parent.postMessage({ id, type: 'helix-speech-stop' }, '*')
    },
  }
}

/**
 * The browser's own recognizer, `SpeechRecognition`, or `webkitSpeechRecognition`
 * in Safari. Not available in Firefox.
 *
 * **It recognizes on the device where the browser can**, and Chrome downloads
 * the language from the first press, which listens through the service. Where it cannot, Chrome sends the audio to
 * Google's servers, Edge to Microsoft's and Safari to Apple's, and the field
 * says so in its `voice-where` part, through the listener's `where`. A page
 * that cannot send what is said registers `onDevice(browserSpeech)`, or an
 * engine of its own.
 *
 * **A sandboxed frame has an opaque origin, and the recognizer refuses that.**
 * The field asks the page that framed it to listen, and that page has an origin.
 */
export const browserSpeech: SpeechEngine = {
  available: () => recognizer() !== undefined,
  listen: ({ lang, listener }) =>
    opaqueFrame() ? relaySpeech(lang, listener) : recognizeSpeech(lang, listener),
}

/** Whether the browser can say if it recognizes a language on the device: Chrome's `SpeechRecognition.available`. */
const localKnown = (): boolean => {
  const local = recognizer() as unknown as LocalRecognizer | undefined
  return typeof local?.available === 'function' && typeof local.install === 'function'
}

/**
 * An engine that keeps what is said on the device: `engine`, refusing
 * wherever it would send audio away.
 *
 * **On the browser's recognizer it listens on the device or not at all.**
 * It is available only where the browser can say whether a language is on
 * the device, which today is Chrome. A press where the language is not
 * installed starts the install and ends with `language-not-supported`, so
 * `fallbackSpeech` listens through its second engine for that press:
 *
 * ```ts
 * import { browserSpeech, onDevice, registerSpeechEngine } from '@fusion.dev/helix-core'
 * import { fallbackSpeech, moonshineSpeech } from '@fusion.dev/helix-speech'
 *
 * registerSpeechEngine(fallbackSpeech(onDevice(browserSpeech), moonshineSpeech()))
 * ```
 *
 * **Any other engine is refused where it says it sends audio away**, in its
 * `hosts` or, as it listens, through `where`. A listening that reports hosts
 * is stopped there and ends with `language-not-supported`; an engine that
 * reports through `where` must do so before audio leaves, as `browserSpeech` does.
 */
export const onDevice = (engine: SpeechEngine = browserSpeech): SpeechEngine => {
  if (engine === browserSpeech) {
    return {
      available: () => browserSpeech.available() && (opaqueFrame() || localKnown()),
      hosts: [],
      listen: ({ lang, listener }) =>
        opaqueFrame()
          ? relaySpeech(lang, guard(listener), true)
          : recognizeSpeech(lang, listener, { local: true }),
    }
  }
  return {
    available: () => engine.available() && (engine.hosts ?? []).length === 0,
    hosts: [],
    listen: ({ lang, listener }) => {
      let session: SpeechSession | undefined
      let refused = false
      const kept = guard(listener, () => {
        refused = true
        session?.stop()
      })
      session = engine.listen({ lang, listener: kept })
      if (refused) {
        session.stop()
      }
      return session
    },
  }
}

/**
 * A listener that ends a listening with `language-not-supported` the moment
 * it hears the audio goes away, and hears nothing from that listening after.
 */
const guard = (listener: SpeechListener, refuse: () => void = () => {}): SpeechListener => {
  let refused = false
  return {
    end: (reason, message) => {
      if (!refused) {
        listener.end(reason, message)
      }
    },
    final: (text) => {
      if (!refused) {
        listener.final(text)
      }
    },
    level: (level, bands) => {
      if (!refused) {
        listener.level?.(level, bands)
      }
    },
    partial: (text) => {
      if (!refused) {
        listener.partial(text)
      }
    },
    where: (company, hosts) => {
      if (refused) {
        return
      }
      if (hosts.length > 0) {
        refused = true
        refuse()
        listener.end('error', 'language-not-supported')
        return
      }
      listener.where?.(company, hosts)
    },
  }
}

const KEY = Symbol.for('fusion.helix.speech')
const globals = globalThis as unknown as Record<
  symbol,
  { engine: SpeechEngine | undefined } | undefined
>
if (globals[KEY] === undefined) {
  globals[KEY] = { engine: undefined }
}
const holder = globals[KEY]

/**
 * Gives every field on the page an engine to listen through, in place of the
 * browser's own, or takes it away again with `undefined`. A field's own
 * `speechEngine` wins over it.
 */
export const registerSpeechEngine = (engine: SpeechEngine | undefined): void => {
  holder.engine = engine
}

/** The engine a field listens through where it was given none of its own. */
export const pageSpeechEngine = (): SpeechEngine => holder.engine ?? browserSpeech
