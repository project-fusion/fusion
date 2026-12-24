import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'
import { compilers } from '../compile.js'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Preview = HTMLElement & {
  layout?: string
  reload: () => void
  restricted: boolean
  source: string
  updateComplete: Promise<boolean>
}

/** Puts back a method a case replaced. */
let restore: (() => void) | undefined

/** How far a spec has moved the clock, in milliseconds. */
let ahead = 0
const now = performance.now.bind(performance)
performance.now = () => now() + ahead

afterEach(() => {
  restore?.()
  restore = undefined
})

const preview = async (attributes = 'src="/frame.html"'): Promise<Preview> =>
  (await mount(`<helix-sandbox-preview ${attributes}></helix-sandbox-preview>`)) as Preview

/**
 * Runs the script of a document that never ran it, as that document's own. In
 * a browser it is written into the page: a string handed to `Function` is
 * refused by a page whose policy has no `unsafe-eval`, as fusion.dev's has not.
 */
const runAs = (script: HTMLScriptElement): void => {
  const code = script.textContent ?? ''
  const own = { currentScript: script }
  if (!hasLayout()) {
    new Function('document', code)(own)
    return
  }
  Object.assign(window, { specDocument: own })
  const inline = document.createElement('script')
  inline.text = `((document) => {${code}\n})(window.specDocument)`
  document.body.append(inline)
}

/** Presses the button outside the frame that starts dictation, and stops it, once its words have stood a second. */
const dictate = async (host: Preview): Promise<void> => {
  await host.updateComplete
  ahead += 1000
  const button = part(host, 'dictation') as HTMLButtonElement
  button.click()
  await host.updateComplete
}

/** A recognizer that settles on one phrase the moment it starts. */
class FakeRecognition {
  continuous = false

  interimResults = false

  lang = ''

  onend: (() => void) | null = null

  onerror: ((event: { error: string }) => void) | null = null

  onresult:
    | ((event: {
        resultIndex: number
        results: ArrayLike<{ 0?: { transcript: string }; isFinal: boolean }>
      }) => void)
    | null = null

  start(): void {
    this.onresult?.({
      resultIndex: 0,
      results: [{ 0: { transcript: 'hello' }, isFinal: true }],
    })
    this.onend?.()
  }

  stop(): void {
    this.onend?.()
  }
}

/** happy-dom's own settings, which the DOM's types leave out and a browser lacks. */
interface HappyWindow {
  happyDOM?: { settings: { navigation: { disableChildFrameNavigation: boolean } } }
}

/**
 * The preview pane, and the contract that is the pane's rather than the
 * sandbox's.
 *
 * **The sandbox already proves the arrangement**: which pane leads, what the
 * splitter does and how the source reaches the preview. What this pane owns
 * alone is that it *is* the security boundary, and the sandbox cannot assert
 * that, because a frame with `allow-same-origin` on it renders every example
 * correctly and passes every layout assertion ever written. It fails only
 * against an example that attacks the page, which nothing here runs on purpose.
 */
describe('the preview pane', () => {
  /* `allow-scripts` with `allow-same-origin` beside it is the same as no sandbox
     at all: a document on its own origin can reach up and remove the attribute.
     Measured before this was closed, an `onerror` on a failing image read the
     site's `localStorage`, its cookies and the editor's contents. */
  test('never grants the frame its own origin, whatever else it grants', async () => {
    const frame = part(await preview(), 'frame') as HTMLIFrameElement
    const granted = (frame.getAttribute('sandbox') ?? '').split(/\s+/).filter(Boolean)

    expect(granted).not.toContain('allow-same-origin')
    expect(frame.hasAttribute('sandbox')).toBe(true)
  })

  /* Scripts and forms, because examples have both. Top-level navigation, popups
     and modals are not granted, and a list rather than a substring check is what
     makes this fail on a fourth token somebody adds without thinking. */
  test('grants scripts and forms, and nothing beyond them', async () => {
    const frame = part(await preview(), 'frame') as HTMLIFrameElement
    const granted = (frame.getAttribute('sandbox') ?? '').split(/\s+/).filter(Boolean).sort()

    expect(granted).toEqual(['allow-forms', 'allow-scripts'])
  })

  /* Dictation asks for the microphone from inside the frame. The frame's
     origin is opaque, so the grant has to be named here. */
  test('grants the microphone, so dictation in an example can ask for it', async () => {
    const frame = part(await preview(), 'frame') as HTMLIFrameElement
    const granted = (frame.getAttribute('allow') ?? '')
      .split(';')
      .map((token) => token.trim())
      .filter(Boolean)
      .sort()

    expect(granted).toEqual(['clipboard-write *', 'fullscreen *', 'microphone *'])
  })

  /* The frame's origin is opaque, so the recognizer there never starts. The
     page listens, once its own button is pressed, and sends the phrase back. */
  test('listens on this page after a press on its button, and sends the phrase back', async () => {
    const host = await preview()
    const frame = part(host, 'frame') as HTMLIFrameElement
    const stand = document.createElement('iframe')
    document.body.append(stand)
    const target = stand.contentWindow as Window
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
    const heard: { hosts?: string[]; kind?: string; text?: string }[] = []
    target.postMessage = ((message: {
      hosts?: string[]
      kind?: string
      text?: string
      type?: string
    }) => {
      if (message.type === 'helix-speech-heard') {
        heard.push(message)
      }
    }) as Window['postMessage']
    const scope = window as unknown as {
      SpeechRecognition: (new () => FakeRecognition) | undefined
    }
    const original = scope.SpeechRecognition
    scope.SpeechRecognition = FakeRecognition
    restore = () => {
      scope.SpeechRecognition = original
      delete (frame as { contentWindow?: Window | null }).contentWindow
      stand.remove()
    }
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { id: 7, lang: 'en-US', type: 'helix-speech-start' },
        origin: 'null',
        source: target,
      }),
    )
    await dictate(host)
    /* The recognizer starts once the page has asked whether the device can listen. */
    await new Promise((settle) => setTimeout(settle, 0))
    /* The recognizer has no on-device check here, so the page says the
       phrase goes to the browser's service before it listens. */
    expect(
      heard.map((one) => [one.kind, one.text ?? (one.hosts?.length ? 'service' : undefined)]),
    ).toEqual([
      ['where', 'service'],
      ['final', 'hello'],
      ['end', undefined],
    ])
  })

  /** A preview whose frame is a window of the test's own, and an engine that says when it is started and stopped. */
  const listening = async (attributes?: string) => {
    const { registerSpeechEngine } = await import('@fusion.dev/helix-core')
    const host = await preview(attributes)
    const frame = part(host, 'frame') as HTMLIFrameElement
    const stand = document.createElement('iframe')
    document.body.append(stand)
    const target = stand.contentWindow as Window
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
    const heard: (string | undefined)[] = []
    target.postMessage = ((message: { kind?: string; type?: string }) => {
      if (message.type === 'helix-speech-heard') {
        heard.push(message.kind)
      }
    }) as Window['postMessage']
    const calls: string[] = []
    registerSpeechEngine({
      available: () => true,
      listen: ({ listener }) => {
        calls.push('start')
        return {
          stop: () => {
            calls.push('stop')
            listener.final('late')
            listener.end('stopped')
          },
        }
      },
    })
    restore = () => {
      registerSpeechEngine(undefined)
      delete (frame as { contentWindow?: Window | null }).contentWindow
      stand.remove()
    }
    const ask = async (type = 'helix-speech-start') => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { id: 1, lang: 'en-US', type },
          origin: 'null',
          source: target,
        }),
      )
      await host.updateComplete
    }
    return { ask, calls, heard, host }
  }

  test('starts nothing when the frame asks, until its own button is pressed', async () => {
    const { ask, calls, host } = await listening()
    await ask()
    expect(calls).toEqual([])
    expect(part(host, 'dictation')?.textContent).toBe('Start dictation')

    await dictate(host)
    expect(calls).toEqual(['start'])
    expect(part(host, 'dictation')?.textContent).toBe('Listening. Stop dictation')

    await dictate(host)
    expect(calls).toEqual(['start', 'stop'])
    expect(part(host, 'dictation')).toBeNull()
  })

  test('counts a press once the words of the button have stood a second', async () => {
    const { ask, calls, host } = await listening()
    const press = () => (part(host, 'dictation') as HTMLButtonElement).click()
    await ask()
    press()
    ahead += 800
    press()
    expect(calls).toEqual([])
    /* A second ask is a second button to read. */
    await ask()
    ahead += 800
    press()
    expect(calls).toEqual([])
    await dictate(host)
    press()
    expect(calls).toEqual(['start'])
    await dictate(host)
    expect(calls).toEqual(['start', 'stop'])
  })

  test('takes its button away when the frame stops before it is pressed', async () => {
    const { ask, calls, heard, host } = await listening()
    await ask()
    await ask('helix-speech-stop')
    expect([calls, heard]).toEqual([[], ['stopped']])
    expect(part(host, 'dictation')).toBeNull()
  })

  /* Each of these puts something else in the frame, or over the button that
     says the page is listening. */
  test('stops, and sends no more, when what is in the frame changes', async () => {
    for (const change of [
      (host: Preview) => host.reload(),
      (host: Preview) => part(host, 'frame')?.dispatchEvent(new Event('load')),
      (host: Preview) => {
        Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: host })
        document.dispatchEvent(new Event('fullscreenchange'))
        delete (document as { fullscreenElement?: Element }).fullscreenElement
      },
      (host: Preview) => host.remove(),
    ]) {
      const { ask, calls, heard, host } = await listening()
      await ask()
      await dictate(host)
      change(host)
      await host.updateComplete
      expect([calls, heard]).toEqual([['start', 'stop'], []])
      expect(part(host, 'dictation')).toBeNull()
      restore?.()
      restore = undefined
    }
  })

  test('stops when a new example is sent, and not for a setting', async () => {
    const { ask, calls, host } = await listening()
    part(host, 'frame')?.dispatchEvent(new Event('load'))
    await ask()
    await dictate(host)
    host.layout = 'centered'
    await host.updateComplete
    expect(calls).toEqual(['start'])
    host.source = '<p>Another</p>'
    await new Promise((settle) => setTimeout(settle, 200))
    expect(calls).toEqual(['start', 'stop'])
  })

  describe('restricted', () => {
    test('grants the frame nothing, refuses dictation, and says so to the document', async () => {
      const { ask, calls, heard, host } = await listening('src="/frame.html" restricted')
      expect(part(host, 'frame')?.getAttribute('allow')).toBe('')
      await ask()
      expect([calls, heard]).toEqual([[], ['error']])
      expect(part(host, 'dictation')).toBeNull()

      const sent: { restricted?: boolean }[] = []
      const target = (part(host, 'frame') as HTMLIFrameElement).contentWindow as Window
      target.postMessage = ((message: object) =>
        sent.push(message)) as unknown as Window['postMessage']
      part(host, 'frame')?.dispatchEvent(new Event('load'))
      expect(sent.map((one) => one.restricted)).toEqual([true])
    })

    /* A document keeps the features and the scripts it was loaded with, so the
       next has a frame of its own. */
    test('draws a new frame when it changes, and hears nothing more from the last', async () => {
      const { ask, host } = await listening('src="/frame.html" restricted')
      const last = part(host, 'frame')
      host.restricted = false
      await host.updateComplete
      const next = part(host, 'frame')
      expect(next).not.toBe(last)
      expect(next?.getAttribute('allow')).not.toBe('')
      await ask()
      expect(part(host, 'dictation')).toBeNull()
      host.restricted = true
      await host.updateComplete
      expect(part(host, 'frame')).not.toBe(next)
      expect(part(host, 'frame')?.getAttribute('allow')).toBe('')
    })
  })

  /* A page that registered an engine for its own fields listens through it for
     its examples too, which is how a browser with no working recognizer
     dictates in the preview. */
  test('listens through the engine this page registered, and sends the level back', async () => {
    const { registerSpeechEngine } = await import('@fusion.dev/helix-core')
    const host = await preview()
    const frame = part(host, 'frame') as HTMLIFrameElement
    const stand = document.createElement('iframe')
    document.body.append(stand)
    const target = stand.contentWindow as Window
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
    const heard: { kind?: string; level?: number; text?: string }[] = []
    target.postMessage = ((message: { kind?: string; level?: number; type?: string }) => {
      if (message.type === 'helix-speech-heard') {
        heard.push(message)
      }
    }) as Window['postMessage']
    const langs: string[] = []
    registerSpeechEngine({
      available: () => true,
      listen: ({ lang, listener }) => {
        langs.push(lang)
        listener.level?.(0.5)
        listener.partial('hel')
        listener.final('hello')
        return { stop: () => listener.end('stopped') }
      },
    })
    restore = () => {
      registerSpeechEngine(undefined)
      delete (frame as { contentWindow?: Window | null }).contentWindow
      stand.remove()
    }
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { id: 8, lang: 'en-GB', type: 'helix-speech-start' },
        origin: 'null',
        source: target,
      }),
    )
    await dictate(host)
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { id: 8, type: 'helix-speech-stop' },
        origin: 'null',
        source: target,
      }),
    )
    expect(langs).toEqual(['en-GB'])
    expect(heard.map((one) => [one.kind, one.text ?? one.level])).toEqual([
      ['level', 0.5],
      ['partial', 'hel'],
      ['final', 'hello'],
      ['stopped', undefined],
    ])
  })

  /* A frame with no accessible name is a region a reader reaches and cannot
     identify, and the name is the pane's rather than the sandbox's because the
     sandbox does not render the frame. */
  test('names the frame, so a reader who reaches it knows what it is', async () => {
    expect((part(await preview(), 'frame') as HTMLIFrameElement).getAttribute('title')).toBe(
      'Preview',
    )

    const named = await preview('src="/frame.html" label="Card, live"')
    expect((part(named, 'frame') as HTMLIFrameElement).getAttribute('title')).toBe('Card, live')
  })
})

/* A page shows its own spinner or message beside the frame, and needs to know
   when: the frame is another document, so nothing in the page can see it load
   or fail. */
/* A sandbox with no frame document of its own rendered an empty box, and the
   only way to see an example was to build and host one. */
describe('the built-in frame document', () => {
  test('loads where there is no `src`, and steps aside for one', async () => {
    const own = part(await preview(''), 'frame') as HTMLIFrameElement
    expect(own.hasAttribute('src')).toBe(false)
    expect(own.getAttribute('srcdoc')).toContain('<div id="preview-root"></div>')
    const hosted = part(await preview(), 'frame') as HTMLIFrameElement
    expect(hosted.getAttribute('src')).toBe('/frame.html')
    expect(hosted.hasAttribute('srcdoc')).toBe(false)
  })

  /* An example that imported a package by name failed in the built-in
     document: nothing told the browser where the name lives. */
  test('resolves the packages `imports` names, through an import map ahead of every script', async () => {
    const own = (await preview(
      `src="" imports='{"canvas-confetti": "https://esm.sh/canvas-confetti@1.9.3"}'`,
    )) as Preview & { imports: Record<string, string> }
    const document = part(own, 'frame')?.getAttribute('srcdoc') ?? ''
    const map = document.match(/<script type="importmap">(.*?)<\/script>/)?.[1] ?? ''
    expect(JSON.parse(map)).toEqual({
      imports: { 'canvas-confetti': 'https://esm.sh/canvas-confetti@1.9.3' },
    })
    expect(document.indexOf('type="importmap"')).toBeLessThan(document.indexOf('<script>'))
    /* A map is read once, as the document loads, so a new one loads it again. */
    own.imports = { lodash: 'https://esm.sh/lodash-es@4.17.21' }
    await own.updateComplete
    expect(part(own, 'frame')?.getAttribute('srcdoc')).toContain('lodash-es@4.17.21')
    expect(hasState(own, 'loading')).toBe(true)
    /* No map without `imports`, so the document is what it was. */
    const plain = part(await preview(''), 'frame')?.getAttribute('srcdoc') ?? ''
    expect(plain).not.toContain('importmap')
  })

  /* An example needed the address of every package it imported, where a
     `package.json` names a package by its version. */
  test('loads `dependencies` by version from `cdn`, and `imports` wins over one of the same name', async () => {
    const own = (await preview(
      `src="" dependencies='{"canvas-confetti": "^1.9", "lodash-es": "4"}' imports='{"lodash-es": "/lodash.js"}'`,
    )) as Preview & { cdn: string }
    const mapOf = (): Record<string, string> => {
      const document = part(own, 'frame')?.getAttribute('srcdoc') ?? ''
      return JSON.parse(document.match(/<script type="importmap">(.*?)<\/script>/)?.[1] ?? '{}')
        .imports
    }
    expect(mapOf()).toEqual({
      'canvas-confetti': 'https://esm.sh/canvas-confetti@^1.9',
      'canvas-confetti/': 'https://esm.sh/canvas-confetti@^1.9/',
      'lodash-es': '/lodash.js',
      'lodash-es/': 'https://esm.sh/lodash-es@4/',
    })
    own.cdn = 'https://cdn.jsdelivr.net/npm/'
    await own.updateComplete
    expect(mapOf()['canvas-confetti']).toBe('https://cdn.jsdelivr.net/npm/canvas-confetti@^1.9')
    expect(hasState(own, 'loading')).toBe(true)
  })

  test('maps each of `modules` to its source, for the scripts and for each other', async () => {
    const own = (await preview('src=""')) as Preview & { modules: Record<string, string> }
    own.modules = {
      'lib/math.js': 'export const two = 2',
      'utils.js': "export * from './lib/math.js'",
    }
    await own.updateComplete
    const document = part(own, 'frame')?.getAttribute('srcdoc') ?? ''
    const map = JSON.parse(document.match(/<script type="importmap">(.*?)<\/script>/)?.[1] ?? '{}')
      .imports as Record<string, string>
    const text = (address = ''): string => decodeURIComponent(address.replace(/^data:[^,]*,/, ''))
    expect(Object.keys(map).sort()).toEqual([
      './lib/math.js',
      './utils.js',
      'sandbox:/lib/math.js',
      'sandbox:/utils.js',
    ])
    expect(text(map['./lib/math.js'])).toBe('export const two = 2')
    /* A `data:` module has no folder, so its relative import names its neighbor's own key. */
    expect(text(map['./utils.js'])).toBe("export * from 'sandbox:/lib/math.js'")
    /* The same module either way, so it runs once. */
    expect(map['sandbox:/utils.js']).toBe(map['./utils.js'])
  })

  describe('a module in TypeScript or JSX', () => {
    type Modular = Preview & { modules: Record<string, string> }
    const mapOf = (own: HTMLElement): Record<string, string> =>
      JSON.parse(
        (part(own, 'frame')?.getAttribute('srcdoc') ?? '').match(
          /<script type="importmap">(.*?)<\/script>/,
        )?.[1] ?? '{"imports":{}}',
      ).imports
    const text = (address = ''): string =>
      decodeURIComponent(address.replace(/^data:[^,]*,/, '')).split('\n//# sourceMappingURL')[0] ??
      ''

    /** A compiler that answers when told to, standing where the preview loads Sucrase from. */
    const held = (cdn: string): (() => void) => {
      let answer: () => void = () => {}
      const answered = new Promise<void>((resolve) => {
        answer = resolve
      })
      compilers.set(cdn, async (source: string) => {
        await answered
        return { code: source.replace(/: number/g, '') }
      })
      return answer
    }

    const compiled = async (own: Preview): Promise<void> => {
      for (let turn = 0; turn < 5; turn += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        await own.updateComplete
      }
    }

    afterEach(() => {
      compilers.clear()
    })

    test('is compiled before the frame loads it, and imported by its path or without its extension', async () => {
      const answer = held('test-a:/')
      const own = (await preview('src="" cdn="test-a:/"')) as Modular
      own.modules = {
        'app.tsx': 'export const two: number = 2',
        'utils.js': "export * from './app'",
      }
      await own.updateComplete
      /* Held at the map it had, so the frame does not load without the module. */
      expect(mapOf(own)['./utils.js']).toBeUndefined()
      answer()
      await compiled(own)
      const map = mapOf(own)
      expect(text(map['./app.tsx'])).toBe('export const two = 2')
      expect(map['./app']).toBe(map['./app.tsx'] as string)
      expect(map['sandbox:/app']).toBe(map['./app.tsx'] as string)
      expect(text(map['./utils.js'])).toBe("export * from 'sandbox:/app'")
    })

    test('loads no compiler where every module is JavaScript', async () => {
      const own = (await preview('src="" cdn="test-b:/"')) as Modular
      own.modules = { 'utils.js': 'export const one = 1' }
      await own.updateComplete
      expect(compilers.has('test-b:/')).toBe(false)
    })
  })

  test('keeps the sandbox, with scripts and no origin of its own', async () => {
    const own = part(await preview(''), 'frame') as HTMLIFrameElement
    expect((own.getAttribute('sandbox') ?? '').split(/\s+/).sort()).toEqual([
      'allow-forms',
      'allow-scripts',
    ])
  })
})

describe('the preview states', () => {
  const from = (frame: HTMLIFrameElement, data: unknown): MessageEvent =>
    new MessageEvent('message', { data, origin: 'null', source: frame.contentWindow })

  test('is `loading` from a `src` until the frame loads, and again on `reload`', async () => {
    // The built-in document loads too.
    expect(hasState(await preview(''), 'loading')).toBe(true)
    const host = (await preview()) as Preview & { reload: () => void }
    expect(hasState(host, 'loading')).toBe(true)
    const frame = part(host, 'frame') as HTMLIFrameElement
    frame.dispatchEvent(new Event('load'))
    expect(hasState(host, 'loading')).toBe(false)
    host.reload()
    expect(hasState(host, 'loading')).toBe(true)
    window.dispatchEvent(from(frame, { type: 'helix-preview-ready' }))
    expect(hasState(host, 'loading')).toBe(false)
  })

  test('is `blank` until the frame says it drew, and again on `reload`', async () => {
    const host = (await preview()) as Preview & { reload: () => void }
    const frame = part(host, 'frame') as HTMLIFrameElement
    expect(hasState(host, 'blank')).toBe(true)
    frame.dispatchEvent(new Event('load'))
    // Listening is not drawing: the frame has not painted in the page's mode yet.
    expect(hasState(host, 'blank')).toBe(true)
    window.dispatchEvent(from(frame, { type: 'helix-preview-rendered' }))
    expect(hasState(host, 'blank')).toBe(false)
    host.reload()
    expect(hasState(host, 'blank')).toBe(true)
    window.dispatchEvent(from(frame, { size: 120, type: 'helix-preview-size' }))
    expect(hasState(host, 'blank')).toBe(false)
  })

  /* **A second from the last send, which is not always the `load` below.** The
     source settles 120ms after mounting and sends again, and in a browser the
     frame's own document loads and sends again whenever it arrives. Each send
     restarts the wait, so a fixed 1,050ms check failed on a busy CI runner. The
     frame is still blank at 900ms whatever sends came after, and it is shown
     once the last wait ends. */
  test('shows a frame that never says it drew, a second after it is sent an example', async () => {
    const host = await preview()
    const frame = part(host, 'frame') as HTMLIFrameElement
    frame.dispatchEvent(new Event('load'))
    expect(hasState(host, 'blank')).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 900))
    expect(hasState(host, 'blank')).toBe(true)
    const end = performance.now() + 3000
    while (hasState(host, 'blank') && performance.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 16))
    }
    expect(hasState(host, 'blank')).toBe(false)
    /* The waits above can come to 3.9 seconds, and a test is given two. */
  }, 6000)

  test('is `failed` after an uncaught error, until the next source is sent', async () => {
    const host = (await preview()) as Preview & { source: string }
    const frame = part(host, 'frame') as HTMLIFrameElement
    frame.dispatchEvent(new Event('load'))
    const line = { level: 'error', text: 'Boom', type: 'helix-preview-console' }
    window.dispatchEvent(from(frame, line))
    expect(hasState(host, 'failed')).toBe(false)
    window.dispatchEvent(from(frame, { ...line, uncaught: true }))
    expect(hasState(host, 'failed')).toBe(true)
    host.source = '<p>Fixed</p>'
    await host.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(hasState(host, 'failed')).toBe(false)
  })

  /* A frame that loads inside the wait, as the built-in document does, runs
     the example at once, and the wait ending sends the same source again,
     which the frame skips. Clearing `failed` there hid the failure. */
  test('stays `failed` when the frame failed on the source the wait then sends', async () => {
    const host = (await preview()) as Preview & { source: string }
    const frame = part(host, 'frame') as HTMLIFrameElement
    host.source = '<script>throw 1</script>'
    await host.updateComplete
    frame.dispatchEvent(new Event('load'))
    window.dispatchEvent(
      from(frame, { level: 'error', text: 'Boom', type: 'helix-preview-console', uncaught: true }),
    )
    expect(hasState(host, 'failed')).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(hasState(host, 'failed')).toBe(true)
  })

  /* The frame runs what it is sent and reports what it throws, and skips a
     source it already holds. A source sent ahead of the wait was run at once,
     and the send at the end of the wait cleared the `failed` it caused. */
  test('stays `failed` for every throwing source, not only the first, and sends once a burst', async () => {
    const host = (await preview()) as Preview & { source: string }
    const frame = part(host, 'frame') as HTMLIFrameElement
    /* The frame's own load sends the source again, and over a network it comes
       later than the waits below. */
    if (hasLayout()) {
      await Promise.race([
        new Promise((resolve) => frame.addEventListener('load', resolve, { once: true })),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ])
    }
    /* A window of the page's own stands in for the frame's. The frame is on an
       opaque origin, so in a browser its `postMessage` cannot be replaced. */
    const stand = document.createElement('iframe')
    document.body.append(stand)
    const target = stand.contentWindow as Window
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
    const sent: string[] = []
    let held = ''
    target.postMessage = ((message: { source: string }) => {
      sent.push(message.source)
      if (message.source === held) {
        return
      }
      held = message.source
      if (message.source.includes('throw')) {
        queueMicrotask(() =>
          window.dispatchEvent(
            from(frame, {
              level: 'error',
              text: 'Uncaught Error',
              type: 'helix-preview-console',
              uncaught: true,
            }),
          ),
        )
      }
    }) as Window['postMessage']
    restore = () => {
      delete (frame as { contentWindow?: Window | null }).contentWindow
      stand.remove()
    }
    const settle = async (): Promise<void> => {
      await host.updateComplete
      await new Promise((resolve) => setTimeout(resolve, 200))
      await host.updateComplete
    }
    frame.dispatchEvent(new Event('load'))
    /* Past any load of the frame's own, which sends the source again. */
    await settle()
    for (const source of ['<script>throw 1</script>', '<p>Fixed</p>', '<script>throw 2</script>']) {
      sent.length = 0
      host.source = source
      await settle()
      expect(sent).toEqual([source])
    }
    expect(hasState(host, 'failed')).toBe(true)
    host.source = '<script>throw 3</script>'
    await settle()
    expect(hasState(host, 'failed')).toBe(true)
    /* Longer than the wait for the frame above, which the usual two seconds are not. */
  }, 6000)

  test('sends the material for the floating surfaces, and sends again when it changes', async () => {
    const host = (await preview()) as Preview & {
      floatingMaterial: 'clear' | 'frosted' | 'glass' | undefined
      source: string
    }
    const frame = part(host, 'frame') as HTMLIFrameElement
    const stand = document.createElement('iframe')
    document.body.append(stand)
    const target = stand.contentWindow as Window
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
    const sent: { floatingMaterial?: string; source: string }[] = []
    target.postMessage = ((message: { floatingMaterial?: string; source: string }) => {
      sent.push(message)
    }) as Window['postMessage']
    restore = () => {
      delete (frame as { contentWindow?: Window | null }).contentWindow
      stand.remove()
    }
    host.source = '<helix-stage-panel label="Key"></helix-stage-panel>'
    frame.dispatchEvent(new Event('load'))
    await host.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(sent.at(-1)).not.toHaveProperty('floatingMaterial')
    host.floatingMaterial = 'glass'
    await host.updateComplete
    expect(sent.at(-1)?.floatingMaterial).toBe('glass')
    host.floatingMaterial = undefined
    await host.updateComplete
    expect(sent.at(-1)).not.toHaveProperty('floatingMaterial')
  })
})

describe('the error, and the controls', () => {
  const from = (frame: HTMLIFrameElement, data: unknown): MessageEvent =>
    new MessageEvent('message', { data, origin: 'null', source: frame.contentWindow })

  /* A failure was a state and nothing else, so a sandbox nobody styled for it
     went on showing the last example that worked. */
  test('shows what the example threw over it while it is `failed`, and not after', async () => {
    const host = (await preview()) as Preview & { source: string }
    const frame = part(host, 'frame') as HTMLIFrameElement
    frame.dispatchEvent(new Event('load'))
    expect(part(host, 'error')).toBeNull()
    window.dispatchEvent(
      from(frame, {
        level: 'error',
        text: 'Uncaught TypeError: x is not a function',
        type: 'helix-preview-console',
        uncaught: true,
      }),
    )
    await host.updateComplete
    expect(part(host, 'error')?.textContent).toBe('Uncaught TypeError: x is not a function')
    /* The frame is described by the error while it shows. */
    expect(frame.getAttribute('aria-describedby')).toBe(part(host, 'error')?.id ?? null)
    host.source = '<p>Fixed</p>'
    await host.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 150))
    await host.updateComplete
    expect(part(host, 'error')).toBeNull()
    expect(frame.hasAttribute('aria-describedby')).toBe(false)
  })

  test('draws no buttons without `controls`, and a named reload and open with it', async () => {
    expect(part(await preview(), 'controls')).toBeNull()
    const host = (await preview('src="/frame.html" controls')) as Preview & { reload: () => void }
    const reload = part(host, 'reload') as HTMLButtonElement
    const open = part(host, 'open') as HTMLButtonElement
    expect([reload.textContent, open.textContent]).toEqual([
      'Reload preview',
      'Open preview in a new tab',
    ])
    expect([reload.type, open.type]).toEqual(['button', 'button'])
    ;(part(host, 'frame') as HTMLIFrameElement).dispatchEvent(new Event('load'))
    expect(hasState(host, 'loading')).toBe(false)
    reload.click()
    expect(hasState(host, 'loading')).toBe(true)
  })

  /* The tab is a page of this origin, so the example must not run in it: it
     runs in a frame inside, with the same sandbox and the same feature grants
     as the preview's own. */
  test('opens the example in a new tab, in a frame sandboxed as its own, cut off from the page', async () => {
    const host = (await preview('src="/frame.html" controls label="Card"')) as Preview & {
      open: () => Window | null
      source: string
    }
    host.source = '<p>Hello</p>'
    await host.updateComplete
    const tabDocument = document.implementation.createHTMLDocument('')
    const tab = Object.assign(new EventTarget(), {
      document: tabDocument,
      opener: window,
    }) as unknown as Window
    const original = window.open
    const asked: unknown[][] = []
    window.open = ((...args: unknown[]) => {
      asked.push(args)
      return tab
    }) as typeof window.open
    restore = () => {
      window.open = original
    }
    ;(part(host, 'open') as HTMLButtonElement).click()
    expect(asked).toEqual([['', '_blank']])
    expect(tab.opener).toBeNull()
    expect(tabDocument.title).toBe('Card')
    const frame = tabDocument.querySelector('iframe') as HTMLIFrameElement
    expect((frame.getAttribute('sandbox') ?? '').split(/\s+/).sort()).toEqual([
      'allow-forms',
      'allow-scripts',
    ])
    expect(frame.getAttribute('allow')).toBe(
      (part(host, 'frame') as HTMLIFrameElement).getAttribute('allow'),
    )
    expect(frame.title).toBe('Card')
    expect(frame.getAttribute('src')).toBe((part(host, 'frame') as HTMLIFrameElement).src)
    // The tab's own script sends the example, since the frame takes one only from its parent.
    const sends = frame.nextElementSibling as HTMLScriptElement
    expect(sends.localName).toBe('script')
    expect(sends.textContent).toContain('"source":"<p>Hello</p>"')
    /* Run as the tab runs it. A frame whose script arrives after its page has
       loaded says when it is ready, and is sent the example again. */
    const sent: unknown[][] = []
    const inner = { postMessage: (...args: unknown[]) => sent.push(args) }
    const opened: { helixPreviewAnswer?: (message: unknown, transfer: unknown[]) => void } = {}
    const stand = { contentWindow: inner, onload: () => {} }
    let hear = (_: unknown): void => {}
    new Function('document', 'window', 'addEventListener', sends.textContent ?? '')(
      { currentScript: { previousElementSibling: stand } },
      opened,
      (_: string, listener: (event: unknown) => void) => {
        hear = listener
      },
    )
    stand.onload()
    expect(sent).toHaveLength(1)
    hear({ data: { type: 'helix-preview-ready' }, source: {} })
    expect(sent).toHaveLength(1)
    hear({ data: { type: 'helix-preview-ready' }, source: inner })
    expect(sent).toHaveLength(2)
    expect(sent[1]).toEqual(sent[0] as unknown[])
    const file = { type: 'helix-preview-fetched' }
    const transfer: unknown[] = []
    opened.helixPreviewAnswer?.(file, transfer)
    expect(sent[2]).toEqual([file, '*', transfer])

    window.open = (() => null) as typeof window.open
    expect(host.open()).toBeNull()
  })

  /* The frame in the tab is as opaque as the preview's own, so dictation in
     it is listened for by the tab's recognizer, where the press was made. */
  test("listens for dictation in the tab with the tab's own recognizer", async () => {
    const host = (await preview('src="/frame.html" controls')) as Preview & {
      open: () => Window | null
    }
    const tabDocument = document.implementation.createHTMLDocument('')
    const tab = Object.assign(new EventTarget(), {
      document: tabDocument,
      opener: window,
      SpeechRecognition: FakeRecognition,
    }) as unknown as Window
    const original = window.open
    window.open = (() => tab) as unknown as typeof window.open
    const stand = document.createElement('iframe')
    document.body.append(stand)
    const target = stand.contentWindow as Window
    const heard: { hosts?: string[]; kind?: string; text?: string }[] = []
    target.postMessage = ((message: {
      hosts?: string[]
      kind?: string
      text?: string
      type?: string
    }) => {
      if (message.type === 'helix-speech-heard') {
        heard.push(message)
      }
    }) as Window['postMessage']
    restore = () => {
      window.open = original
      stand.remove()
    }
    host.open()
    const frame = tabDocument.querySelector('iframe') as HTMLIFrameElement
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
    tab.dispatchEvent(
      new MessageEvent('message', {
        data: { id: 3, lang: 'en-US', type: 'helix-speech-start' },
        origin: 'null',
        source: target,
      }),
    )
    const button = tabDocument.querySelector('button') as HTMLButtonElement
    expect(heard).toEqual([])
    expect([button.hidden, button.textContent]).toEqual([false, 'Start dictation'])
    button.click()
    expect(heard).toEqual([])
    ahead += 1000
    button.click()
    await new Promise((settle) => setTimeout(settle, 0))
    /* The recognizer has no on-device check here, so the page says the
       phrase goes to the browser's service before it listens. */
    expect(
      heard.map((one) => [one.kind, one.text ?? (one.hosts?.length ? 'service' : undefined)]),
    ).toEqual([
      ['where', 'service'],
      ['final', 'hello'],
      ['end', undefined],
    ])
  })

  test('takes the button in the tab away as its frame loads, and sends the example', async () => {
    const host = await preview('src="/frame.html" controls')
    const tabDocument = document.implementation.createHTMLDocument('')
    const tab = Object.assign(new EventTarget(), {
      document: tabDocument,
      opener: window,
    }) as unknown as Window
    const original = window.open
    window.open = (() => tab) as unknown as typeof window.open
    /* A browser takes only a window or a port as the source of a message. */
    const stand = document.createElement('iframe')
    document.body.append(stand)
    const target = stand.contentWindow as Window
    const sent: (string | undefined)[] = []
    target.postMessage = ((message: { type?: string }) =>
      sent.push(message.type)) as unknown as Window['postMessage']
    restore = () => {
      window.open = original
      stand.remove()
    }
    ;(part(host, 'open') as HTMLButtonElement).click()
    const frame = tabDocument.querySelector('iframe') as HTMLIFrameElement
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
    /* The tab's script, which a document made by a spec does not run. */
    const script = tabDocument.querySelector('script') as HTMLScriptElement
    runAs(script)
    tab.dispatchEvent(
      new MessageEvent('message', {
        data: { id: 3, lang: 'en-US', type: 'helix-speech-start' },
        origin: 'null',
        source: target,
      }),
    )
    const button = tabDocument.querySelector('button') as HTMLButtonElement
    expect(button.hidden).toBe(false)
    frame.onload?.(new Event('load'))
    expect(button.hidden).toBe(true)
    expect(sent).toEqual(['helix-preview-render'])
  })
})

/**
 * The relay, from the page's side: what a frame may ask this element to fetch
 * for it, and that it asks nothing of the network on anyone else's behalf.
 */
describe('the relay', () => {
  const original = globalThis.fetch

  /** Stands a window of the page's own in for the frame's, and records what is sent to it and fetched. */
  const harness = async (attributes: string) => {
    const host = await preview(attributes)
    const frame = part(host, 'frame') as HTMLIFrameElement
    const stand = document.createElement('iframe')
    document.body.append(stand)
    const target = stand.contentWindow as Window
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
    const answers: { body?: unknown; id: string; ok: boolean }[] = []
    target.postMessage = ((message: { body?: unknown; id: string; ok: boolean; type: string }) => {
      if (message.type === 'helix-preview-fetched') {
        answers.push(message)
      }
    }) as Window['postMessage']
    const fetched: string[] = []
    globalThis.fetch = (async (url: URL) => {
      fetched.push(String(url))
      return new Response('console.log(1)', { headers: { 'content-type': 'text/javascript' } })
    }) as unknown as typeof fetch
    /* An address for the page, which happy-dom's blank document lacks, so the
       frame's paths resolve against an origin as they do on a site. Set once
       the frames exist, so neither tries to load from it. */
    const dom = (window as unknown as { happyDOM?: { setURL: (url: string) => void } }).happyDOM
    const was = location.href
    dom?.setURL('https://site.test/helix/sandbox')
    restore = () => {
      globalThis.fetch = original
      delete (frame as { contentWindow?: Window | null }).contentWindow
      stand.remove()
      dom?.setURL(was)
    }
    const ask = async (path: string, from: Window = target, origin = 'null'): Promise<void> => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { as: 'text', id: `r-${path}`, path, type: 'helix-preview-fetch' },
          origin,
          source: from,
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    return { answers, ask, fetched, frame, host, target }
  }

  test('fetches a file under a named prefix and sends its body back to the frame', async () => {
    const { answers, ask, fetched } = await harness('src="/sandbox/frame.html" relay="/sandbox/"')
    await ask('./frame.js?v=1a2b3c4d')
    expect(fetched).toEqual([new URL('/sandbox/frame.js?v=1a2b3c4d', location.href).href])
    expect(answers).toEqual([
      {
        body: 'console.log(1)',
        contentType: 'text/javascript',
        id: 'r-./frame.js?v=1a2b3c4d',
        ok: true,
        type: 'helix-preview-fetched',
      } as never,
    ])
  })

  test('refuses a path outside the prefixes without fetching it', async () => {
    const { answers, ask, fetched } = await harness('src="/sandbox/frame.html" relay="/sandbox/"')
    await ask('/api/session')
    await ask('/sandbox/../api/session')
    expect(fetched).toEqual([])
    expect(answers.map((answer) => answer.ok)).toEqual([false, false])
  })

  test('relays nothing where `relay` is empty, the default', async () => {
    const { answers, ask, fetched } = await harness('src="/sandbox/frame.html"')
    await ask('/sandbox/frame.js')
    expect(fetched).toEqual([])
    expect(answers.map((answer) => answer.ok)).toEqual([false])
  })

  test("answers a tab's frame through the tab's own script, and survives a tab that is gone", async () => {
    for (const [relay, ok] of [
      ['relay="/sandbox/"', true],
      ['', false],
    ] as const) {
      const { host, target } = await harness(`src="/sandbox/frame.html" ${relay}`)
      const tabDocument = document.implementation.createHTMLDocument('')
      const passed: { id: string; ok: boolean }[] = []
      const tab = Object.assign(new EventTarget(), {
        document: tabDocument,
        helixPreviewAnswer: (message: { id: string; ok: boolean }) => passed.push(message),
        opener: window,
      })
      /* The tab's frame is not loaded: this address answers nothing. */
      const settings = (window as unknown as HappyWindow).happyDOM?.settings
      if (settings) {
        settings.navigation.disableChildFrameNavigation = true
      }
      const original = window.open
      window.open = (() => tab) as unknown as typeof window.open
      ;(host as unknown as { open: () => void }).open()
      window.open = original
      if (settings) {
        settings.navigation.disableChildFrameNavigation = false
      }
      const frame = tabDocument.querySelector('iframe') as HTMLIFrameElement
      Object.defineProperty(frame, 'contentWindow', { configurable: true, value: target })
      const ask = async (id: string, origin = 'null', source: Window = target): Promise<void> => {
        tab.dispatchEvent(
          new MessageEvent('message', {
            data: { as: 'text', id, path: './frame.js', type: 'helix-preview-fetch' },
            origin,
            source,
          }),
        )
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      await ask('one')
      await ask('two', location.origin)
      await ask('three', 'null', window)
      expect(passed.map((message) => [message.id, message.ok])).toEqual([['one', ok]])
      /* The tab has closed, and what it held throws. An unhandled rejection
         fails the run. */
      tab.helixPreviewAnswer = () => {
        throw new TypeError('gone')
      }
      await ask('four')
      expect(passed).toHaveLength(1)
      restore?.()
    }
  })

  test('a frame that loads before its script has come is still loading until it has', async () => {
    const { answers, ask, frame, host } = await harness(
      'src="/sandbox/frame.html" relay="/sandbox/"',
    )
    const asked = ask('./frame.js')
    frame.dispatchEvent(new Event('load'))
    expect(hasState(host, 'loading')).toBe(true)
    await asked
    expect(answers.map((answer) => answer.ok)).toEqual([true])
    expect(hasState(host, 'loading')).toBe(false)
  })

  test('a frame that asks for its script after it loads stays blank until the script has come', async () => {
    const { ask, frame, host } = await harness('src="/sandbox/frame.html" relay="/sandbox/"')
    let arrive = (_: Response) => {}
    globalThis.fetch = (() =>
      new Promise((resolve) => {
        arrive = resolve
      })) as unknown as typeof fetch
    frame.dispatchEvent(new Event('load'))
    await ask('./frame.js')
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(hasState(host, 'blank')).toBe(true)
    arrive(new Response('1', { headers: { 'content-type': 'text/javascript' } }))
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(hasState(host, 'blank')).toBe(false)
  }, 6000)

  test('answers a frame that asks after `relay` is taken off, and relays nothing', async () => {
    const { answers, ask, fetched, host } = await harness(
      'src="/sandbox/frame.html" relay="/sandbox/"',
    )
    host.removeAttribute('relay')
    await ask('/sandbox/frame.js')
    expect(fetched).toEqual([])
    expect(answers.map((answer) => answer.ok)).toEqual([false])
  })

  test('answers only its own frame, and only while the frame’s origin is opaque', async () => {
    const { answers, ask, fetched, target } = await harness(
      'src="/sandbox/frame.html" relay="/sandbox/"',
    )
    await ask('/sandbox/frame.js', window)
    await ask('/sandbox/frame.js', target, location.origin)
    expect(fetched).toEqual([])
    expect(answers).toEqual([])
  })
})
