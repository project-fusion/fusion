import { describe, expect, test } from 'bun:test'
import {
  onDevice,
  recognizeSpeech,
  type SpeechEngine,
  type SpeechListener,
  speechService,
} from './speech.js'

type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

/** What a recognizer does when it starts: hear a phrase, or fail with an error code. */
type Script = { error: string } | { heard: string }

/**
 * A window whose recognizer plays one script per start, in order, and
 * records whether each start was on the device.
 */
const browser = (
  scripts: Script[],
  local?: { availability: Availability; installs?: boolean | 'never' },
) => {
  const starts: boolean[] = []
  const installs: string[][] = []
  class Recognition {
    continuous = false

    interimResults = false

    lang = ''

    processLocally = false

    onend: (() => void) | null = null

    onerror: ((event: { error: string }) => void) | null = null

    onresult:
      | ((event: {
          resultIndex: number
          results: ArrayLike<{ 0?: { transcript: string }; isFinal: boolean }>
        }) => void)
      | null = null

    static available = local ? async () => local.availability : undefined

    static install = local
      ? async (options: { langs: string[] }) => {
          installs.push(options.langs)
          if (local.installs === 'never') {
            await new Promise(() => {})
          }
          return local.installs !== false
        }
      : undefined

    start(): void {
      starts.push(this.processLocally)
      const script = scripts.shift()
      if (script && 'heard' in script) {
        this.onresult?.({
          resultIndex: 0,
          results: [{ 0: { transcript: script.heard }, isFinal: true }],
        })
      } else if (script) {
        this.onerror?.({ error: script.error })
      }
      this.onend?.()
    }

    stop(): void {
      this.onend?.()
    }
  }
  return { installs, scope: { SpeechRecognition: Recognition } as unknown as Window, starts }
}

/**
 * Listens until the recognizer ends, and returns what the listener was told.
 * Each case listens in a language of its own, since an install that never
 * finishes holds its language for the rest of the file.
 */
const listen = (
  scope: Window,
  lang = 'en-US',
  options: { local?: boolean; where?: boolean } = {},
) =>
  new Promise<string[]>((done) => {
    const told: string[] = []
    const listener: SpeechListener = {
      end: (reason, message) => {
        told.push(message ? `${reason} ${message}` : reason)
        done(told)
      },
      final: (text) => told.push(`final ${text}`),
      partial: (text) => told.push(`partial ${text}`),
      ...(options.where
        ? {
            where: (company: string | undefined, hosts: readonly string[]) =>
              told.push(`where ${company ?? 'device'} ${hosts.join(' ')}`.trim()),
          }
        : {}),
    }
    recognizeSpeech(lang, listener, { local: options.local === true, meter: false, scope })
  })

describe('recognizeSpeech', () => {
  test('listens on the device when the language is installed', async () => {
    const page = browser([{ heard: 'hello' }], { availability: 'available' })
    expect(await listen(page.scope)).toEqual(['final hello', 'ended'])
    expect(page.starts).toEqual([true])
    expect(page.installs).toEqual([])
  })

  /* The press that starts the install listens through the service, so the
     reader is not kept waiting on a download. */
  test('starts installing a downloadable language, and listens through the service meanwhile', async () => {
    const page = browser([{ heard: 'hello' }], { availability: 'downloadable' })
    expect(await listen(page.scope, 'en-GB')).toEqual(['final hello', 'ended'])
    expect(page.installs).toEqual([['en-GB']])
    expect(page.starts).toEqual([false])
  })

  /* Brave offers the install and never finishes it. */
  test('listens through the service while an install never finishes, and asks for it once', async () => {
    const page = browser([{ heard: 'hello' }, { error: 'network' }], {
      availability: 'downloading',
      installs: 'never',
    })
    expect(await listen(page.scope, 'en-AU')).toEqual(['final hello', 'ended'])
    expect(await listen(page.scope, 'en-AU')).toEqual(['error network'])
    expect(page.installs).toEqual([['en-AU']])
    expect(page.starts).toEqual([false, false])
  })

  test('listens through the service where the device has no language', async () => {
    const none = browser([{ heard: 'hello' }], { availability: 'unavailable' })
    expect(await listen(none.scope)).toEqual(['final hello', 'ended'])
    expect(none.starts).toEqual([false])

    const old = browser([{ heard: 'hello' }])
    expect(await listen(old.scope)).toEqual(['final hello', 'ended'])
    expect(old.starts).toEqual([false])
  })

  test('falls back to the service when the device refuses a language it said it had', async () => {
    const page = browser([{ error: 'language-not-supported' }, { heard: 'hello' }], {
      availability: 'available',
    })
    expect(await listen(page.scope)).toEqual(['final hello', 'ended'])
    expect(page.starts).toEqual([true, false])
  })

  /* Brave has the API and no speech service, so the service ends with `network`. */
  test('ends with the error code a session failed with', async () => {
    const page = browser([{ error: 'network' }])
    expect(await listen(page.scope)).toEqual(['error network'])
  })

  test('a silence long enough that the recognizer gives up ends without an error', async () => {
    const page = browser([{ error: 'no-speech' }])
    expect(await listen(page.scope)).toEqual(['ended'])
  })
})

/* A second capture opened beside the recognizer's start ended recognition
   after the permission prompt, so the meter waits for `audiostart`. */
describe('the meter', () => {
  const captures = () => {
    const opened: string[] = []
    const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    const context = (globalThis as { AudioContext?: unknown }).AudioContext
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: () => {
            opened.push('capture')
            return new Promise(() => {})
          },
        },
      },
    })
    ;(globalThis as { AudioContext?: unknown }).AudioContext = class {}
    const restore = (): void => {
      if (was) {
        Object.defineProperty(globalThis, 'navigator', was)
      } else {
        Reflect.deleteProperty(globalThis, 'navigator')
      }
      ;(globalThis as { AudioContext?: unknown }).AudioContext = context
    }
    return { opened, restore }
  }

  /** A recognizer that records the captures open at its start and after its `audiostart`. */
  const recognizer = (opened: string[], seen: number[]) => ({
    SpeechRecognition: class {
      continuous = false
      interimResults = false
      lang = ''
      onaudiostart: (() => void) | null = null
      onend: (() => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onresult: unknown = null
      start(): void {
        seen.push(opened.length)
        this.onaudiostart?.()
        this.onaudiostart?.()
        seen.push(opened.length)
        this.onend?.()
      }
      stop(): void {
        this.onend?.()
      }
    },
  })

  const run = (scope: unknown, meter = true) =>
    new Promise<void>((done) => {
      recognizeSpeech(
        'en-US',
        { end: () => done(), final: () => {}, partial: () => {} },
        {
          meter,
          scope: scope as Window,
        },
      )
    })

  test('opens its capture once the recognizer has the microphone, and only once', async () => {
    const { opened, restore } = captures()
    const seen: number[] = []
    try {
      await run(recognizer(opened, seen))
    } finally {
      restore()
    }
    expect(seen).toEqual([0, 1])
  })

  test('opens no capture with `meter: false`', async () => {
    const { opened, restore } = captures()
    const seen: number[] = []
    try {
      await run(recognizer(opened, seen), false)
    } finally {
      restore()
    }
    expect(seen).toEqual([0, 0])
  })
})

describe('where the voice goes', () => {
  test('says the device before listening there, and the service before listening through it', async () => {
    const device = browser([{ heard: 'hello' }], { availability: 'available' })
    expect(await listen(device.scope, 'de-DE', { where: true })).toEqual([
      'where device',
      'final hello',
      'ended',
    ])
    const service = browser([{ heard: 'hello' }], { availability: 'unavailable' })
    expect(await listen(service.scope, 'de-DE', { where: true })).toEqual([
      'where Google www.google.com',
      'final hello',
      'ended',
    ])
  })

  test('names the company by the browser', () => {
    const chrome = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/143.0 Safari/537.36'
    expect(speechService({ navigator: { userAgent: chrome, vendor: 'Google Inc.' } }).company).toBe(
      'Google',
    )
    expect(
      speechService({ navigator: { userAgent: `${chrome} Edg/143.0`, vendor: 'Google Inc.' } })
        .company,
    ).toBe('Microsoft')
    expect(
      speechService({
        navigator: {
          userAgent: 'Mozilla/5.0 (Macintosh) Version/26.0 Safari/605.1.15',
          vendor: 'Apple Computer, Inc.',
        },
      }).company,
    ).toBe('Apple')
  })
})

describe('listening on the device alone', () => {
  test('listens on the device where the language is installed', async () => {
    const page = browser([{ heard: 'hello' }], { availability: 'available' })
    expect(await listen(page.scope, 'fr-FR', { local: true })).toEqual(['final hello', 'ended'])
    expect(page.starts).toEqual([true])
  })

  test('never reaches the service: it starts the install and ends before the microphone opens', async () => {
    const page = browser([{ heard: 'hello' }], { availability: 'downloadable' })
    expect(await listen(page.scope, 'fr-CA', { local: true })).toEqual([
      'error language-not-supported',
    ])
    expect(page.starts).toEqual([])
    expect(page.installs).toEqual([['fr-CA']])
  })

  test('does not fall back to the service when the device refuses a language', async () => {
    const page = browser([{ error: 'language-not-supported' }, { heard: 'hello' }], {
      availability: 'available',
    })
    expect(await listen(page.scope, 'fr-BE', { local: true })).toEqual([
      'error language-not-supported',
    ])
    expect(page.starts).toEqual([true])
  })
})

describe('onDevice', () => {
  /** An engine that may say it sends audio away, statically or as it listens. */
  const engine = (hosts: string[] = [], reports?: string[]) => {
    const stops: string[] = []
    const one: SpeechEngine = {
      available: () => true,
      ...(hosts.length > 0 ? { company: 'Deepgram' } : {}),
      hosts,
      listen: ({ listener }) => {
        if (reports) {
          listener.where?.('Deepgram', reports)
        }
        listener.final('hello')
        return { stop: () => stops.push('stop') }
      },
    }
    return { one, stops }
  }

  const told = (one: SpeechEngine): string[] => {
    const heard: string[] = []
    one.listen({
      lang: 'en-US',
      listener: {
        end: (reason, message) => heard.push(`${reason} ${message ?? ''}`.trim()),
        final: (text) => heard.push(`final ${text}`),
        partial: () => {},
      },
    })
    return heard
  }

  test('is not available on an engine that names hosts', () => {
    expect(onDevice(engine(['api.deepgram.com']).one).available()).toBe(false)
    expect(onDevice(engine().one).available()).toBe(true)
    expect(onDevice(engine().one).hosts).toEqual([])
  })

  test('stops a listening that reports hosts, and hears nothing from it after', () => {
    const away = engine([], ['api.deepgram.com'])
    expect(told(onDevice(away.one))).toEqual(['error language-not-supported'])
    expect(away.stops).toEqual(['stop'])
  })

  test('passes a listening that stays on the device through', () => {
    expect(told(onDevice(engine([], []).one))).toEqual(['final hello'])
  })
})
