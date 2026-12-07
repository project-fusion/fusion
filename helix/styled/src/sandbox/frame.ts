import type { PreviewMessage, PreviewRender } from './preview/sandbox-preview.js'

/** How `servePreview` serves a frame document. */
export interface ServePreviewOptions {
  /**
   * The element each example is written into. Defaults to `#preview-root`,
   * and to the body where there is none.
   */
  root?: HTMLElement

  /**
   * Whether the frame adds the rules for the four `layout` values, `padded`,
   * `centered`, `hug` and `fullscreen`, to its own head. Defaults to `true`.
   * Set `false` where your frame's stylesheet places the root itself.
   */
  layouts?: boolean

  /** Called before new markup replaces the old, to take down what it mounted. */
  onReplace?: (root: HTMLElement) => void

  /** Called after each render, with whether the markup was new or only restyled. */
  onRender?: (root: HTMLElement, fresh: boolean) => void

  /**
   * The tags whose surface floats over other content, which a preview's
   * `floating-material` dresses: `helix-stage-panel`, `helix-menu`, and the
   * rest of the elements a manifest marks `layer: "floating"`. Empty by
   * default, so `frosted` and `glass` dress nothing and `liquid` sets only
   * `data-glass` on the root.
   */
  floating?: readonly string[]
}

/**
 * The rules that place the root for each `layout` a preview sends.
 *
 * `centered` gives the example a measure and centers that box, and `hug`
 * shrinks each top-level child to its own content and centers it, which is
 * the difference for a component whose root is a full-width block. They
 * select the root by its `data-preview-root` attribute, so they reach nothing
 * an example draws inside it. The three that fill the viewport count their
 * padding inside that height, so the root never overflows the frame.
 */
export const LAYOUT_RULES = `
:root { --preview-measure: 48rem; }
[data-preview-root][data-layout="padded"] { padding: var(--helix-space-lg, 1.5rem); }
[data-preview-root][data-layout="centered"], [data-preview-root][data-layout="hug"] {
  align-content: center; box-sizing: border-box; display: block;
  inline-size: min(100%, var(--preview-measure)); margin-inline: auto; min-block-size: 100dvh;
  padding: var(--helix-space-lg, 1.5rem);
}
[data-preview-root][data-layout="centered"] { text-align: center; }
[data-preview-root][data-layout="centered"] > * { margin-inline: auto; text-align: start; }
[data-preview-root][data-layout="hug"] > * {
  inline-size: fit-content; margin-inline: auto; max-inline-size: 100%;
}
[data-preview-root][data-layout="fullscreen"] { box-sizing: border-box; min-block-size: 100dvh; padding: 0; }
`

/**
 * Gives the floating surfaces in the root the material a preview asks for,
 * and takes away what an earlier call gave.
 *
 * **Only a surface that names no material of its own**, so an example that
 * chose one keeps it, and content stays solid. Each surface given one is
 * marked `data-preview-material`, so the next call takes back that and
 * nothing the example wrote. `liquid` is glass drawn as liquid glass:
 * `data-glass="liquid"` on the root, and `glass` on each surface. A preview
 * applies it after each render, so the markup a reader copies says none of
 * it.
 */
export const dressFloating = (
  root: Element,
  material: PreviewRender['floatingMaterial'],
  floating: readonly string[] = [],
): void => {
  for (const given of root.querySelectorAll('[data-preview-material]')) {
    given.removeAttribute('material')
    given.removeAttribute('data-preview-material')
  }
  if (material === 'liquid') {
    root.setAttribute('data-glass', 'liquid')
  } else {
    root.removeAttribute('data-glass')
  }
  if (!material || floating.length === 0) {
    return
  }
  const surface = material === 'frosted' ? 'frosted' : 'glass'
  for (const one of root.querySelectorAll(floating.join(','))) {
    if (!one.hasAttribute('material')) {
      one.setAttribute('material', surface)
      one.setAttribute('data-preview-material', '')
    }
  }
}

/** Whether `data` is a render message, as the preview sends one. */
export const isRender = (data: unknown): data is PreviewRender =>
  typeof data === 'object' &&
  data !== null &&
  (data as { type?: unknown }).type === 'helix-preview-render'

/**
 * The markup an example renders, without the stylesheet links it carries.
 *
 * An example that needs CSS says so the way a consumer would, with a `<link>`
 * beside it, and the stylesheet arrives in the render message already read.
 * The frame is on an opaque origin, so a request for the link would fail and
 * log an error into the reader's console on every render.
 */
export const withoutStylesheets = (source: string): string =>
  source.replace(/<link\b[^>]*\brel=(["'])stylesheet\1[^>]*>\s*/gi, '')

/** A logged value as text, without throwing on a cycle. */
export const loggedText = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

/**
 * Runs the `<script>` elements in a rendered example, each as a module.
 *
 * `innerHTML` parses a script and never runs it, and a fresh element is the
 * only way to: a parsed one is marked as started. A module has a scope of its
 * own, so a second render of the same example does not throw on a `const` the
 * first one declared. A script that names its own `type` keeps it.
 */
const runScripts = (root: HTMLElement): void => {
  for (const original of [...root.querySelectorAll('script')]) {
    const script = document.createElement('script')
    for (const { name, value } of original.attributes) {
      script.setAttribute(name, value)
    }
    if (!script.type) {
      script.type = 'module'
    }
    script.text = original.text
    original.replaceWith(script)
  }
}

/**
 * The boxes one top-level child draws. A `display: contents` element draws
 * none of its own, so its descendants are asked. A `fixed` element is left
 * out, at the top level and below it, because the viewport sizes it and it
 * would otherwise chase the frame's height. A visually hidden one, clipped to
 * `inset(50%)`, is left out because it draws nothing: a chart's data table
 * is both, and counted at its full height it made the Spatial Surface
 * preview 2196 tall around a 592 chart.
 */
const drawn = (child: Element): DOMRect[] => {
  const shown = (node: Element): boolean => {
    const style = getComputedStyle(node)
    return style.position !== 'fixed' && style.clipPath !== 'inset(50%)'
  }
  if (!shown(child)) {
    return []
  }
  const own = child.getBoundingClientRect()
  if (own.width > 0 || own.height > 0) {
    return [own]
  }
  return [...child.querySelectorAll('*')]
    .filter(shown)
    .map((node) => node.getBoundingClientRect())
    .filter((box) => box.width > 0 || box.height > 0)
}

/** What `serveWith` is given, so it reaches nothing outside its own body. */
interface FrameTools {
  drawn: typeof drawn
  dressFloating: typeof dressFloating
  isRender: typeof isRender
  layoutRules: string
  loggedText: typeof loggedText
  runScripts: typeof runScripts
  withoutStylesheets: typeof withoutStylesheets
}

/**
 * The frame side of the protocol, with every helper passed in.
 *
 * **Self-contained, because the default frame runs its source.** The document a
 * preview loads without `src` is written as text, and its script is this
 * function's own source, called with the helpers' sources. A function that
 * named a helper from this module would name a binding the frame does not
 * have, and a bundler renaming the module's bindings would rename them apart
 * from that text.
 */
const serveWith = (tools: FrameTools, options: ServePreviewOptions = {}): (() => void) => {
  const {
    drawn,
    dressFloating,
    isRender,
    layoutRules,
    loggedText,
    runScripts,
    withoutStylesheets,
  } = tools
  const root = options.root ?? document.getElementById('preview-root') ?? document.body
  root.toggleAttribute('data-preview-root', true)
  root.dataset.layout ??= 'padded'

  if (options.layouts !== false) {
    const rules = document.createElement('style')
    rules.textContent = layoutRules
    document.head.prepend(rules)
  }

  const post = (message: PreviewMessage): void => window.parent?.postMessage(message, '*')

  const levels = ['log', 'info', 'warn', 'error'] as const
  const originals = levels.map((level) => console[level])
  for (const level of levels) {
    const original = console[level]
    console[level] = (...args: unknown[]) => {
      original(...args)
      post({ level, text: args.map(loggedText).join(' '), type: 'helix-preview-console' })
    }
  }

  const failed = (event: ErrorEvent): void => {
    post({ level: 'error', text: event.message, type: 'helix-preview-console', uncaught: true })
  }

  /* **A promise rejected with nobody to catch it is uncaught too.** An example
     that awaits a fetch and fails threw no `error` event, so the preview said
     nothing and stayed unfailed while the console of the frame said "Uncaught
     (in promise)". */
  const refused = (event: PromiseRejectionEvent): void => {
    const { reason } = event
    const said = reason instanceof Error ? `${reason.name}: ${reason.message}` : loggedText(reason)
    post({
      level: 'error',
      text: `Uncaught (in promise) ${said}`,
      type: 'helix-preview-console',
      uncaught: true,
    })
  }

  /* The children's own extent, top of the highest to bottom of the lowest,
     with the root's padding: what was drawn, in either direction. */
  const measure = (): void => {
    const boxes = [...root.children].flatMap(drawn)
    if (boxes.length === 0) {
      return
    }
    const top = Math.min(...boxes.map((box) => box.top))
    const bottom = Math.max(...boxes.map((box) => box.bottom))
    const style = getComputedStyle(root)
    const padding =
      (Number.parseFloat(style.paddingBlockStart) || 0) +
      (Number.parseFloat(style.paddingBlockEnd) || 0)
    post({ size: Math.ceil(bottom - top + padding), type: 'helix-preview-size' })
  }

  let rendered: string | undefined
  const render = (event: MessageEvent): void => {
    if (!isRender(event.data) || event.source !== window.parent) {
      return
    }
    const {
      colorMode,
      direction = 'ltr',
      floatingMaterial,
      layout = 'padded',
      source = '',
      styles = '',
    } = event.data
    document.documentElement.dir = direction
    root.dataset.layout = layout
    /* None sent is the reader's own machine again, so a mode the page took
       away is taken away here too, and not kept from the last render. */
    if (colorMode) {
      document.documentElement.dataset.colorMode = colorMode
      document.documentElement.style.colorScheme = colorMode
    } else {
      delete document.documentElement.dataset.colorMode
      document.documentElement.style.removeProperty('color-scheme')
    }
    const fresh = source !== rendered
    if (fresh) {
      options.onReplace?.(root)
      root.innerHTML = withoutStylesheets(source)
      runScripts(root)
      rendered = source
    }
    let sheet = document.getElementById('preview-styles')
    if (!sheet) {
      sheet = document.createElement('style')
      sheet.id = 'preview-styles'
      document.head.append(sheet)
    }
    sheet.textContent = styles
    dressFloating(root, floatingMaterial, options.floating)
    options.onRender?.(root, fresh)
    measure()
    post({ type: 'helix-preview-rendered' })
  }

  /* **The root and each child it holds.** `centered`, `hug` and `fullscreen`
     hold the root at least as tall as the viewport, which the preview sizes
     to the last height posted, so the root does not change size when what it
     holds shrinks, and only a child says so. A `display: contents` child has
     no box to watch, so its own children are watched in its place. Watched
     again whenever the children change, which a render and an example's own
     script both do. */
  const watcher = new ResizeObserver(measure)
  const watch = (): void => {
    watcher.disconnect()
    watcher.observe(root)
    for (const child of root.children) {
      const placed = getComputedStyle(child).display === 'contents' ? child.children : [child]
      for (const box of placed) {
        watcher.observe(box)
      }
    }
  }
  const children = new MutationObserver(watch)
  children.observe(root, { childList: true })
  watch()

  const press = (): void => post({ type: 'helix-preview-press' })
  window.addEventListener('error', failed)
  window.addEventListener('unhandledrejection', refused)
  window.addEventListener('message', render)
  document.addEventListener('pointerdown', press, { capture: true, passive: true })
  post({ type: 'helix-preview-ready' })

  return () => {
    levels.forEach((level, index) => {
      console[level] = originals[index] as (typeof console)[typeof level]
    })
    watcher.disconnect()
    children.disconnect()
    window.removeEventListener('error', failed)
    window.removeEventListener('unhandledrejection', refused)
    window.removeEventListener('message', render)
    document.removeEventListener('pointerdown', press, { capture: true })
  }
}

const TOOLS: FrameTools = {
  drawn,
  dressFloating,
  isRender,
  layoutRules: LAYOUT_RULES,
  loggedText,
  runScripts,
  withoutStylesheets,
}

/**
 * Serves the frame side of a sandbox preview, in the document its `src` loads.
 *
 * Call it once from that document, after the elements your examples use are
 * defined. It does what the preview's protocol asks of a frame:
 *
 * - Posts `helix-preview-ready` once it listens.
 * - Writes each `helix-preview-render` into the root: the markup, the
 *   stylesheet, the direction, the layout and the color mode. Scripts in the
 *   markup run. A `floatingMaterial` dresses the `floating` tags with
 *   `dressFloating`.
 * - Posts every console call, uncaught error, and unhandled promise rejection
 *   as `helix-preview-console`, an uncaught one marked `uncaught`, which marks
 *   the preview `failed`.
 * - Posts `helix-preview-rendered` after each render, which shows a frame
 *   the preview held transparent until it drew.
 * - Posts `helix-preview-size` whenever what was drawn changes height.
 * - Posts `helix-preview-press` on every press, so menus outside close.
 *
 * Only a message from the parent window is rendered. Answers go to `*`, which
 * is the only target a sandboxed frame can name, and carry only what the
 * example itself wrote.
 *
 * @returns A function that stops serving and puts the console back.
 */
export const servePreview = (options: ServePreviewOptions = {}): (() => void) =>
  serveWith(TOOLS, options)

/**
 * The document a preview loads where `src` is empty: the protocol, and nothing
 * defined.
 *
 * **A sandbox renders with no document of your own.** HTML, CSS and scripts
 * run as they would in a frame you serve, and the console, the height, and
 * presses are reported the same way. No Helix element is defined in it, so an
 * example that uses components needs a frame that imports them.
 *
 * `</` is written `<\/` throughout the script, so no text in it closes the
 * element early. In a string, a template, or a regular expression the two are
 * the same characters.
 */
let builtIn: string | undefined

/**
 * Markup with a script after it, run as a module once the markup is in: what
 * a sandbox's `js` pane adds to its `html` pane.
 */
export const withScript = (source: string, script: string): string =>
  script === '' ? source : `${source}<script type="module">${script}${SCRIPT_END}`

/**
 * The tag that closes the built-in document's script, joined when it is used.
 *
 * **Never written whole in this module.** A page that inlines its bundle in a
 * `<script>` of its own is closed at the first one, and a bundler turns an
 * escaped slash back into a plain one: measured, Bun printed `\u002f` as `/`.
 */
const SCRIPT_END = ['<', 'script>'].join('/')

/**
 * The built-in document, with an import map for `imports` where there are any.
 *
 * **The map comes first in the head**, because a browser reads an import map
 * only before the first module it loads, and the example's scripts are
 * modules. `</` is escaped in the map as in the script, so a URL cannot close
 * the element early.
 */
export const defaultFrame = (imports?: Readonly<Record<string, string>>): string => {
  if (builtIn === undefined) {
    const script = `(${serveWith})({drawn:${drawn},dressFloating:${dressFloating},isRender:${isRender},layoutRules:${JSON.stringify(LAYOUT_RULES)},loggedText:${loggedText},runScripts:${runScripts},withoutStylesheets:${withoutStylesheets}})`
    builtIn = `<!doctype html><html><head><meta charset="utf-8"><meta content="width=device-width" name="viewport"><style>:root{color-scheme:light dark;font-family:system-ui,sans-serif}body{margin:0;padding:1rem}</style></head><body><div id="preview-root"></div><script>${script.replaceAll('</', '<\\/')}${SCRIPT_END}</body></html>`
  }
  if (!imports || Object.keys(imports).length === 0) {
    return builtIn
  }
  const map = JSON.stringify({ imports }).replaceAll('</', '<\\/')
  return builtIn.replace('<head>', `<head><script type="importmap">${map}${SCRIPT_END}`)
}
