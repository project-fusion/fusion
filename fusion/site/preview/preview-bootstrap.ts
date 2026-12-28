/**
 * The preview document's first script, which loads the rest.
 *
 * Inlined into `frame.html` by `fusion/site/scripts/build-frame.mjs`, as this
 * function's own source called with its configuration, because it is what
 * loads `frame.js` and so cannot be inside it. It references nothing outside
 * its body for the same reason.
 *
 * **A script comes through the page first, so it is downloaded once.** Chrome
 * keeps a cache of its own for each frame with an opaque origin and drops it
 * with the frame, so `frame.js`, 730 KB compressed, was downloaded by every
 * preview on a page and again on every visit, whatever its headers said: six
 * times on Button (measured December 23, 2026). The page's own cache keeps it
 * for a year. The page is asked with a `helix-preview-fetch` message, and
 * `Sandbox.Preview` fetches the file and sends the body back. A page that
 * sends nothing leaves the frame to load it directly.
 *
 * **Every other file is loaded directly first**, as a `<link>` or a `fetch`.
 * **Where that fails, the page is asked for it**, and fetches it with its
 * cookies. That is what makes a preview work behind a login such as a
 * Vercel preview's: the frame's opaque origin makes its own requests
 * cross-site, so they carry no login cookie and come back as the login page.
 * After one file has come through the page, the rest go to the page first.
 *
 * **No script runs before the stylesheet is here.** The page keeps the script
 * for the next visit and the frame does not keep the stylesheet. With the
 * stylesheet 0.6 seconds late, the theme page's example stood for 0.4 seconds
 * with no styles (measured December 28, 2026). The two still download together.
 *
 * **The page is asked only while this document's origin is opaque.** A body
 * the page sends is run here as script, which is safe only in a sandbox: a
 * site that framed this document without one would give it the site's own
 * origin, and the parent answering would be that site. `self.origin` is
 * `"null"` exactly when the frame is sandboxed, so this checks it rather than
 * trusting that whoever framed it did. `frame-ancestors 'self'` on the
 * document says the same thing from the other side.
 */

/** What the build tells the bootstrap. */
export interface PreviewBootstrap {
  /** The brand faces, loaded through the page where the stylesheet was. */
  fonts: { file: string; name: string; weight: string }[]
  /** How long to wait for the page to answer, in milliseconds. */
  patience: number
  /**
   * The same for a script, which is the largest file and is asked for first.
   * Longer, since giving up on a slow line starts the download again.
   */
  scriptPatience: number
  /**
   * How long a script that is ready to run waits for the stylesheet. Short,
   * since the stylesheet is asked for first and is 37 times smaller: one that
   * is not here by then is stuck.
   */
  stylesPatience: number
  /** The frame's script, stamped. */
  script: string
  /** The frame's stylesheet, stamped. */
  styles: string
}

/** A file the page sent back. */
interface Relayed {
  body: ArrayBuffer | string
  contentType: string
}

export function bootstrap(config: PreviewBootstrap): void {
  /* A parent that is opaque itself, as for a preview inside a preview, is not
     the site and cannot answer, so it is never asked. */
  const relayable =
    self.origin === 'null' && window.parent !== window && location.ancestorOrigins?.[0] !== 'null'
  /* Where this document came from, which its own opaque origin does not say. */
  const site = new URL(location.href).origin
  const pending = new Map<
    string,
    { reject: (error: Error) => void; resolve: (value: Relayed) => void; timer: number }
  >()
  let asked = 0
  let throughPage = false

  window.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as {
      body?: ArrayBuffer | string
      contentType?: string
      id?: unknown
      ok?: unknown
      type?: unknown
    } | null
    if (
      event.source !== window.parent ||
      event.origin !== site ||
      data?.type !== 'helix-preview-fetched'
    ) {
      return
    }
    const waiting = typeof data.id === 'string' ? pending.get(data.id) : undefined
    if (!waiting || typeof data.id !== 'string') {
      return
    }
    pending.delete(data.id)
    clearTimeout(waiting.timer)
    if (data.ok === true && data.body !== undefined) {
      waiting.resolve({ body: data.body, contentType: data.contentType ?? '' })
    } else {
      waiting.reject(new Error('The page did not send it'))
    }
  })

  /* The page's color mode, before the script that reads the rest of the message
     is here: a document with no scheme is white, and shows as a white box on a
     dark page where the preview is shown before it draws. */
  window.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { colorMode?: unknown; type?: unknown } | null
    if (
      event.source === window.parent &&
      data?.type === 'helix-preview-render' &&
      (data.colorMode === 'dark' || data.colorMode === 'light')
    ) {
      document.documentElement.style.colorScheme = data.colorMode
    }
  })

  /** Asks the page for `path`, as text or as bytes. */
  const ask = (path: string, as: 'bytes' | 'text', patience = config.patience): Promise<Relayed> =>
    new Promise((resolve, reject) => {
      if (!relayable) {
        reject(new Error(`${path} did not load`))
        return
      }
      asked += 1
      const id = `relay-${asked}`
      const timer = window.setTimeout(() => {
        pending.delete(id)
        reject(new Error(`${path} did not load, and the page did not send it`))
      }, patience)
      pending.set(id, { reject, resolve, timer })
      window.parent.postMessage({ as, id, path, type: 'helix-preview-fetch' }, '*')
    })

  /**
   * Resolves once the page answers anything, and rejects where it does not.
   *
   * No path is one the page refuses, so it answers at once and fetches nothing.
   * A page that does not listen is then known in two seconds, where the wait
   * for the script itself has to allow for a slow line. **Silence is not kept**:
   * a page can be busy for that long, so the next script asks again.
   */
  let listening: Promise<void> | undefined
  const answered = (): Promise<void> => {
    listening ??= new Promise((resolve, reject) => {
      ask('', 'text', 2000).catch((error: Error) => {
        if (error.message === 'The page did not send it') {
          resolve()
        } else {
          listening = undefined
          reject(error)
        }
      })
    })
    return listening
  }

  /**
   * Loads a classic script: through the page, directly where that fails, and
   * through the page once more where that fails too. The last is for a page
   * behind a login that was too busy to answer at first.
   */
  const loadScript = (src: string): Promise<void> => {
    const relayed = (): Promise<void> =>
      ask(src, 'text', config.scriptPatience).then(async ({ body, contentType }) => {
        if (!/^(?:text|application)\/(?:x-)?javascript\s*(?:;|$)/.test(contentType)) {
          throw new Error(`${src} is not a script`)
        }
        await dressed()
        const script = document.createElement('script')
        script.textContent = `${String(body)}\n//# sourceURL=${new URL(src, location.href).pathname}`
        document.head.append(script)
        /* It has run, and the element would keep its text for as long as the
           document lives. */
        script.remove()
      })
    const directly = async (): Promise<void> => {
      await dressed()
      return new Promise<void>((resolve, reject) => {
        const script = document.createElement('script')
        script.src = src
        script.onload = () => resolve()
        script.onerror = () => {
          script.remove()
          reject(new Error(`${src} did not load`))
        }
        document.head.append(script)
      })
    }
    return answered().then(relayed).catch(directly).catch(relayed)
  }

  /**
   * Loads the stylesheet, directly or through the page. Through the page, its
   * faces come through the page too, as `FontFace`s, and its own `@font-face`
   * rules are taken out, since each would fail as the stylesheet did.
   *
   * Calls `done` once it applies, or once neither way brought it, since an
   * example with no styles is more use than none.
   */
  const loadStyles = (href: string, done: () => void): void => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.onload = done
    link.onerror = () => {
      link.remove()
      ask(href, 'text')
        .then(({ body }) => {
          throughPage = true
          const style = document.createElement('style')
          style.textContent = String(body).replace(/@font-face\s*\{[^}]*\}/g, '')
          document.head.prepend(style)
          done()
          for (const face of config.fonts) {
            ask(`/fonts/${face.file}`, 'bytes')
              .then(({ body: bytes }) => {
                const loaded = new FontFace(face.name, bytes as ArrayBuffer, {
                  display: 'swap',
                  style: 'normal',
                  weight: face.weight,
                })
                document.fonts.add(loaded)
                return loaded.load()
              })
              .catch((error: unknown) => console.error(String(error)))
          }
        })
        .catch((error: unknown) => {
          done()
          console.error(String(error))
        })
    }
    document.head.prepend(link)
  }

  const styled = new Promise<void>((resolve) => loadStyles(config.styles, resolve))

  /** Resolves once the stylesheet is here, or has kept a ready script waiting too long. */
  const dressed = (): Promise<void> =>
    Promise.race([
      styled,
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, config.stylesPatience)
      }),
    ])

  /**
   * `fetch`, falling back to the page for a file on this site that fails, such
   * as a model a graph reads. Only a `GET` with no body is relayed, and the
   * page decides which paths it will fetch.
   */
  const direct = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    if (request.method !== 'GET' || !relayable) {
      return direct(input, init)
    }
    const url = new URL(request.url)
    const path = `${url.pathname}${url.search}`
    const viaPage = async (): Promise<Response> => {
      const { body, contentType } = await ask(path, 'bytes')
      throughPage = true
      return new Response(body, { headers: { 'content-type': contentType } })
    }
    if (url.origin !== location.origin) {
      return direct(input, init)
    }
    if (throughPage) {
      return viaPage().catch(() => direct(input, init))
    }
    try {
      const response = await direct(input, init)
      /* A login that answers with a status rather than a redirect. */
      return response.status === 401 || response.status === 403
        ? viaPage().catch(() => response)
        : response
    } catch (error) {
      return viaPage().catch(() => {
        throw error
      })
    }
  }

  ;(window as { helixPreviewLoad?: (src: string) => Promise<void> }).helixPreviewLoad = loadScript
  loadScript(config.script).catch((error: unknown) => console.error(String(error)))
}
