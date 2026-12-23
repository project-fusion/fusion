/**
 * The preview document's own script.
 *
 * Bundled to a classic script by `fusion/site/scripts/build-frame.mjs` and served as
 * a static file, not rendered by a route. That is a security decision, not a
 * packaging one.
 *
 * **The frame is sandboxed, so it has an opaque origin**, and from there a
 * module import or a `fetch` back to the site's origin is cross-origin and
 * fails without CORS headers. A classic `<script src>` is not CORS-checked, so
 * this is the shape that can carry the component library into a document the
 * page cannot reach into and which cannot reach back out.
 *
 * What that buys: markup typed into the sandbox runs here, and an
 * `<img onerror>` in it can no longer read the site's cookies, its
 * `localStorage`, or the editor's contents. Before this it could, measured.
 *
 * `console` is patched here rather than in the sandbox, which is the point of
 * the frame: this catches what the example itself logs, and nothing the page
 * around it does.
 */

import '@fusion.dev/helix'
import { dressFloating } from '@fusion.dev/helix/sandbox'
import { drawAnatomy } from './preview-anatomy'
import { RESTYLED } from './preview-events'
import { drawPicture } from './preview-picture'

/**
 * **A `focus()` with no user activation does nothing here, quietly.** The frame
 * is a cross-origin document, and Chrome's `focus-without-user-activation`
 * policy blocks focus that no press or key began, logging a policy violation
 * each time: every load of `/design/components/select` logged one, from the
 * example that focuses a select to show its focused state (round 19, queue row
 * 619). The browser was already refusing the focus. This only stops the call
 * from reaching it, so the console holds what the example itself says. A focus
 * a reader starts, by a press or a key, still goes through.
 *
 * **Only where the frame is embedded**, which is the only place the policy
 * applies. Opened on its own, as the visual tests open it, a focus with no
 * gesture is allowed and draws what the example asked for: the skip link
 * examples focus their link to show it, and their pictures depend on it.
 */
const focus = HTMLElement.prototype.focus
HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions): void {
  if (window.top !== window && navigator.userActivation && !navigator.userActivation.isActive) {
    return
  }
  focus.call(this, options)
}

/** Where the map chunk, MapLibre, the graph chunks, and the terminal chunk are, stamped at build time. */
declare const __PREVIEW_GRAPH_COSMOS_URL__: string
declare const __PREVIEW_GRAPH_THREE_URL__: string
declare const __PREVIEW_GRAPH_URL__: string
declare const __PREVIEW_MAP_URL__: string
declare const __PREVIEW_MAPLIBRE_URL__: string
declare const __PREVIEW_PLOT_THREE_URL__: string
declare const __PREVIEW_TERMINAL_URL__: string
declare const __PREVIEW_CODE_EDITOR_URL__: string
declare const __PREVIEW_EDITOR_URL__: string
declare const __PREVIEW_HIGHLIGHT_URL__: string
/**
 * The tags whose surface floats over other content, read at build time from
 * the styled manifest's `layer: "floating"`. The Material setting dresses
 * these and no others.
 */
declare const __PREVIEW_FLOATING__: string[]

interface RenderMessage {
  colorMode?: 'dark' | 'light'
  direction?: 'ltr' | 'rtl'
  floatingMaterial?: 'clear' | 'frosted' | 'glass'
  layout?: 'padded' | 'centered' | 'fullscreen' | 'hug'
  restricted?: boolean
  source?: string
  styles?: string
  type?: string
}

const host = document.getElementById('preview-root')

/**
 * The markup last rendered, so a render that only restyles keeps the tree.
 *
 * **Rebuilt only when the markup changed.** Every render used to replace the
 * whole tree, which was invisible while everything in it was a component that
 * came back the same: a live map is a renderer, a worker and a second of tiles,
 * and the theme builder posts a render for every keystroke on every control. A
 * restyle that tore the map down and built it again would be a map nobody
 * could watch change. It keeps a sandbox example's own state through a CSS
 * edit for the same reason, where it used to start over.
 */
let rendered: string | undefined

/** Takes down whatever the last markup mounted, before it is replaced: its maps, its graphs, and its terminals. */
const mounted: (() => void)[] = []
const unmount = (): void => {
  for (const one of mounted.splice(0)) {
    one()
  }
}

/** Counts renders, so a map chunk that lands late mounts only on the latest. */
let generation = 0

/**
 * Loads a classic script through the document's bootstrap, which asks the page
 * for it where the frame cannot load it itself, as behind a login.
 */
declare global {
  interface Window {
    helixPreviewLoad?: (src: string) => Promise<void>
  }
}

/** A classic script, once per URL: the one request an opaque origin may make freely. */
const loaded = new Map<string, Promise<void>>()
const load = (src: string): Promise<void> => {
  let pending = loaded.get(src)
  if (!pending && window.helixPreviewLoad) {
    pending = window.helixPreviewLoad(src)
    loaded.set(src, pending)
  }
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = src
      script.onload = () => resolve()
      script.onerror = () => reject(new Error(`${src} did not load`))
      document.head.append(script)
    })
    loaded.set(src, pending)
  }
  return pending
}

/**
 * A live map for any `helix-map[data-preview-map]` the markup carries, with
 * MapLibre and the connector loaded the first time one does and never before.
 */
const mountMaps = (root: HTMLElement, at: number): void => {
  if (!root.querySelector('helix-map[data-preview-map]')) {
    return
  }
  void load(__PREVIEW_MAPLIBRE_URL__)
    .then(() => load(__PREVIEW_MAP_URL__))
    .then(() => {
      if (at === generation && window.helixPreviewMap) {
        mounted.push(window.helixPreviewMap.mount(root))
      }
    })
    .catch((error: unknown) => console.error(String(error)))
}

/**
 * A live graph for any `helix-graph[data-preview-graph]` the markup carries,
 * with Sigma and the connector loaded the first time one does and never before.
 */
const mountGraphs = (root: HTMLElement, at: number): void => {
  if (
    root.querySelector(
      'helix-graph[data-preview-graph]:not([data-preview-graph="cosmos"]):not([data-preview-graph="three"])',
    )
  ) {
    void load(__PREVIEW_GRAPH_URL__)
      .then(() => {
        if (at === generation && window.helixPreviewGraph) {
          mounted.push(window.helixPreviewGraph.mount(root))
        }
      })
      .catch((error: unknown) => console.error(String(error)))
  }
  /* A graph three.js draws, in three dimensions, from a chunk of its own. */
  if (root.querySelector('helix-graph[data-preview-graph="three"]')) {
    void load(__PREVIEW_GRAPH_THREE_URL__)
      .then(() => {
        if (at === generation && window.helixPreviewGraphThree) {
          mounted.push(window.helixPreviewGraphThree.mount(root))
        }
      })
      .catch((error: unknown) => console.error(String(error)))
  }
  /* A spatial heatmap or chart three.js draws, from a chunk of its own. */
  if (
    root.querySelector(
      ':is(helix-spatial-bar-chart, helix-spatial-heatmap, helix-spatial-ribbon-chart, helix-spatial-scatter-chart, helix-spatial-surface-chart, helix-spatial-treemap)[data-preview-plot="three"]',
    )
  ) {
    void load(__PREVIEW_PLOT_THREE_URL__)
      .then(() => {
        if (at === generation && window.helixPreviewPlotThree) {
          mounted.push(window.helixPreviewPlotThree.mount(root))
        }
      })
      .catch((error: unknown) => console.error(String(error)))
  }
  /* A graph cosmos.gl draws, from a chunk of its own. */
  if (root.querySelector('helix-graph[data-preview-graph="cosmos"]')) {
    void load(__PREVIEW_GRAPH_COSMOS_URL__)
      .then(() => {
        if (at === generation && window.helixPreviewGraphCosmos) {
          mounted.push(window.helixPreviewGraphCosmos.mount(root))
        }
      })
      .catch((error: unknown) => console.error(String(error)))
  }
}

/**
 * A live code editor for any editor with `data-preview-code-editor` the markup
 * carries, with CodeMirror and the connector loaded the first time one does
 * and never before.
 */
const mountCodeEditors = (root: HTMLElement, at: number): void => {
  if (
    !root.querySelector(
      ':is(helix-code-editor, helix-headless-code-editor)[data-preview-code-editor]',
    )
  ) {
    return
  }
  void load(__PREVIEW_CODE_EDITOR_URL__)
    .then(() => {
      if (at === generation && window.helixPreviewCodeEditor) {
        mounted.push(window.helixPreviewCodeEditor.mount(root))
      }
    })
    .catch((error: unknown) => console.error(String(error)))
}

/**
 * A live document for any Editor with `data-preview-editor` the markup
 * carries, with ProseMirror and the connector loaded the first time one does
 * and never before.
 */
const mountEditors = (root: HTMLElement, at: number): void => {
  if (!root.querySelector(':is(helix-editor, helix-headless-editor)[data-preview-editor]')) {
    return
  }
  void load(__PREVIEW_EDITOR_URL__)
    .then(() => {
      if (at === generation && window.helixPreviewEditor) {
        mounted.push(window.helixPreviewEditor.mount(root))
      }
    })
    .catch((error: unknown) => console.error(String(error)))
}

/**
 * Colors for any Code Input the markup carries, with Helix's highlighter
 * loaded the first time one does and never before. Registered once for the
 * page, so it has nothing to unmount: every Code Input and Code Block after it
 * draws in color.
 */
const highlightCode = (root: HTMLElement): void => {
  if (
    window.helixPreviewHighlight ||
    !root.querySelector('helix-code-input, helix-headless-code-input')
  ) {
    return
  }
  void load(__PREVIEW_HIGHLIGHT_URL__).catch((error: unknown) => console.error(String(error)))
}

/**
 * A live terminal for any frame with `data-preview-terminal` the markup
 * carries, with xterm.js and the connector loaded the first time one does and
 * never before.
 */
const mountTerminals = (root: HTMLElement, at: number): void => {
  if (!root.querySelector(':is(helix-terminal, helix-headless-terminal)[data-preview-terminal]')) {
    return
  }
  void load(__PREVIEW_TERMINAL_URL__)
    .then(() => {
      if (at === generation && window.helixPreviewTerminal) {
        mounted.push(window.helixPreviewTerminal.mount(root))
      }
    })
    .catch((error: unknown) => console.error(String(error)))
}

/**
 * Answered at `*`, which is the only thing an opaque origin can do.
 *
 * A sandboxed document cannot name its parent's origin as a target: there is no
 * string for "null" that `postMessage` accepts. It costs nothing here. What
 * goes out is the example's own console output, back to the page the example
 * came from, and the sandbox checks the sending window rather than the origin.
 */
const post = (message: unknown): void => window.parent?.postMessage(message, '*')

const levels = ['log', 'info', 'warn', 'error'] as const
for (const level of levels) {
  const original = console[level]
  console[level] = (...args: unknown[]) => {
    original(...args)
    post({
      level,
      text: args.map((arg) => (typeof arg === 'string' ? arg : safeStringify(arg))).join(' '),
      type: 'helix-preview-console',
    })
  }
}

window.addEventListener('error', (event) => {
  post({ level: 'error', text: event.message, type: 'helix-preview-console' })
})

/* A form an example leaves to the browser would replace the preview with a
   page saying it was blocked. Last, so the example's own listeners have run. */
window.addEventListener('submit', (event) => event.preventDefault())

/** Whether this is `restricted.html`, read before an example can change the page. */
const RESTRICTED = document.documentElement.hasAttribute('data-restricted')

/* The policy blocks quietly, so the console says what it was. */
if (RESTRICTED) {
  document.addEventListener('securitypolicyviolation', ({ blockedURI, effectiveDirective }) => {
    if (!blockedURI.startsWith(location.href.replace(/\/sandbox\/.*$/, '/'))) {
      console.warn(`Blocked in a shared example: ${blockedURI} (${effectiveDirective})`)
    }
  })
}

window.addEventListener('message', (event: MessageEvent<RenderMessage>) => {
  // The window, not the origin. This document's parent is the sandbox and
  // nothing else can be, where the origin of a sandboxed frame's parent is not
  // something it can check against anything useful.
  if (event.data?.type !== 'helix-preview-render' || event.source !== window.parent || !host) {
    return
  }
  const {
    colorMode,
    direction = 'ltr',
    floatingMaterial,
    layout = 'padded',
    restricted = false,
    source = '',
    styles = '',
  } = event.data
  /* **An example that is not ours is drawn by `restricted.html` alone**, which
     carries the policy. This document leaves it alone. */
  if (restricted && !RESTRICTED) {
    return
  }
  document.documentElement.dir = direction
  host.dataset.layout = layout
  /* **Both, because they answer different questions.** `color-scheme` is what
     the platform paints form controls and scrollbars against; `data-color-mode`
     is what `light-dark()` resolves through once Lightning CSS has compiled it
     into a shim. Setting only the first leaves 37 of the 56 two-armed tokens on
     their light arm, the 24 series colors among them.

     Absent clears both, so a frame nobody has told follows the reader's own
     `prefers-color-scheme`, which is what a preview of a component should do,
     and a mode the page took away is not kept from the last render. A tool
     with a scheme control of its own says which. */
  if (colorMode) {
    document.documentElement.dataset.colorMode = colorMode
    document.documentElement.style.colorScheme = colorMode
  } else {
    delete document.documentElement.dataset.colorMode
    document.documentElement.style.removeProperty('color-scheme')
  }
  /* The stylesheet link is for the reader, and it is dropped before the markup
     is rendered.

     An example that needs CSS says so the way a consumer would, with a `<link>`
     to the file sitting beside it, because a preview that quietly applied a
     stylesheet the markup never mentions teaches the example wrong: copy it and
     nothing is styled, with nothing on screen to say why.

     The frame cannot resolve that href and should not try. It is a sandboxed
     document with an opaque origin, so a request back to the site is
     cross-origin and fails, and the file is not at that path anyway. What it
     would do is log a failed request into the terminal on every render, which
     is a console the reader is meant to trust. The stylesheet arrives in the
     same message instead, already read from disk. */
  const fresh = source !== rendered
  if (fresh) {
    generation += 1
    unmount()
    host.innerHTML = source.replace(/<link\b[^>]*\brel=(["'])stylesheet\1[^>]*>\s*/gi, '')
    runScripts(host)
    rendered = source
  }

  let sheet = document.getElementById('preview-styles')
  if (!sheet) {
    sheet = document.createElement('style')
    sheet.id = 'preview-styles'
    document.head.append(sheet)
  }
  sheet.textContent = styles
  /* **The Material setting, on the surfaces that float.** After the markup,
     so a new example is dressed too, and before the maps mount, so a map's
     controls are glass from their first frame. */
  dressFloating(host, floatingMaterial, __PREVIEW_FLOATING__)
  /* After the styles, so a map mounted by this render reads the theme it was
     sent with, and one already mounted hears that its colors may have moved. */
  if (fresh) {
    mountMaps(host, generation)
    mountGraphs(host, generation)
    mountTerminals(host, generation)
    mountCodeEditors(host, generation)
    mountEditors(host, generation)
    highlightCode(host)
    /* The family page's numbered parts, where it sent any, and its pictures
       of a family drawn small. */
    void drawAnatomy(host)
    void drawPicture(host)
  }
  window.dispatchEvent(new Event(RESTYLED))
  measure()
  /* The preview holds the frame transparent until this, so a document that
     has not drawn in the page's color mode yet never shows. */
  post({ type: 'helix-preview-rendered' })
})

/**
 * The boxes one top-level child actually draws.
 *
 * **A `display: contents` element generates no box of its own**, so asking it
 * for a rect answers zero and a frame sized to that answer collapses onto the
 * floor. Six styled roots are `contents` on purpose, Dialog, Drawer, Menu,
 * Popover, Tooltip and Tour, because an overlay owner should not become a box
 * in its owner's layout. Measured on the Popover example: the element reported
 * `0x0` while what it had drawn was 77 by 40, and the preview came back 180
 * because that is the floor rather than because anything was 180 tall.
 *
 * So an empty rect is a question rather than an answer, and the descendants are
 * where it is answered.
 *
 * **`fixed` is excluded, and that is what keeps this from running away.** An
 * open Drawer is `100dvh`, so counting it would make the frame taller, which
 * makes the drawer taller, which makes the frame taller: the measurement would
 * chase its own result and never settle. A viewport-anchored overlay is sized
 * by the viewport by definition, so it is not content the frame can be fitted
 * to. What the frame owes such an example is room for its trigger, which is in
 * flow and is measured. That holds for a top-level child as much as for a
 * descendant.
 *
 * **A visually hidden element is excluded too**, because it draws nothing. A
 * chart's data table is clipped to `inset(50%)` and `fixed`, and a table keeps
 * the height of its rows whatever block size it is given: counted, it made the
 * Spatial Surface preview 2196 tall around a 592 chart, and Spatial Scatter
 * 1221.
 */
const shown = (node: Element): boolean => {
  const style = getComputedStyle(node)
  return style.position !== 'fixed' && style.clipPath !== 'inset(50%)'
}

const drawn = (child: Element): DOMRect[] => {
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

/**
 * How tall what was drawn actually is, reported outward.
 *
 * **Measured from the children rather than from the document**, and that is the
 * whole difficulty. `scrollHeight` on the body answers the viewport whenever the
 * content is shorter than it, so a frame sized to that number can grow and can
 * never shrink: swap a tall example for a short one and the measurement keeps
 * reporting the height the frame already has. Taking the furthest bottom edge of
 * the host's own children answers what was drawn, at any frame size, in both
 * directions.
 *
 * **Watched rather than measured once.** A custom element is an unstyled inline
 * box until its definition arrives, so a measurement taken at the end of the
 * render handler is a measurement of markup that has not become components yet.
 * A `ResizeObserver` on the host reports again when they upgrade, when a web
 * font lands, and when an example animates something open.
 */

const measure = (): void => {
  if (!host) {
    return
  }
  const boxes = [...host.children].flatMap(drawn)
  if (boxes.length === 0) {
    return
  }
  /* **The children's own extent, not their distance from the host.** Measuring
     down from the host's top edge is right in `padded` and wrong in `centered`,
     where the host is `min-block-size: 100dvh` and the content is placed in the
     middle of it: the gap above the first child would be counted as content, so
     the number would come back as the viewport, the frame would be sized to the
     viewport, and the next measurement would agree with itself forever. Top of
     the highest to bottom of the lowest is what was drawn, wherever it was put. */
  const top = Math.min(...boxes.map((box) => box.top))
  const bottom = Math.max(...boxes.map((box) => box.bottom))
  const style = getComputedStyle(host)
  const padding =
    (Number.parseFloat(style.paddingBlockStart) || 0) +
    (Number.parseFloat(style.paddingBlockEnd) || 0)
  post({ size: Math.ceil(bottom - top + padding), type: 'helix-preview-size' })
}

if (host) {
  new ResizeObserver(measure).observe(host)
}

/**
 * **A press in here is invisible out there, so it is reported.**
 *
 * The frame is sandboxed onto an opaque origin, so the event does not cross the
 * boundary and the page cannot listen to this document either. Chromium at
 * least moves focus into the frame, which the page can notice; WebKit moves
 * nothing, so an open menu out there had no way of knowing a reader had just
 * pressed the component underneath it.
 *
 * Capturing, so an example that stops the event from propagating cannot stop
 * this, and passive because nothing here is going to cancel it.
 */
document.addEventListener('pointerdown', () => post({ type: 'helix-preview-press' }), {
  capture: true,
  passive: true,
})

post({ type: 'helix-preview-ready' })

/**
 * Executes the `<script>` elements in a rendered example.
 *
 * **`innerHTML` parses a script and refuses to run it**, which is why an
 * injected example cannot demonstrate an event on its own: the two ways markup
 * can respond to one are a `<script>` tag and an inline handler attribute, and
 * measured in Chrome against this exact injection, neither reached a Helix
 * event:
 *
 * ```
 * inline custom    did not run     <helix-checkbox onhelix-check="…">
 * inline native    RAN             <helix-button onclick="…">
 * inline onerror   RAN             <img onerror="…">
 * script tag       did not run     <script>…</script>
 * ```
 *
 * The inline attribute is inert for a reason nothing here can change: HTML's
 * event handler content attributes are a fixed list and a custom element cannot
 * add to it, so `onhelix-check` is an ordinary attribute and always will be. A
 * script tag is the only route left.
 *
 * **This grants the example no capability it did not have.** Rows two and three
 * are the whole argument: an example can already run arbitrary JavaScript in
 * this document through `onclick` or `onerror`, and can already append a script
 * element from one. What `innerHTML` withholds is not a control, it is an
 * inconsistency that makes the legible way to write the thing the one way that
 * does not work.
 *
 * The boundary is where it always was. This document is sandboxed with
 * `allow-scripts` and never `allow-same-origin`, so it holds an opaque origin
 * and cannot reach the site's storage, cookies, or DOM. Running a reader's code
 * is what the frame is for.
 *
 * A fresh element is required. The parser marks a script inserted by `innerHTML`
 * as already started, so re-appending the same node runs nothing; a new one
 * carrying the same attributes and text is a new script and runs. Attributes are
 * copied rather than filtered, `src` and `type` included, because a sandbox
 * should render what was typed and a cross-origin classic script was reachable
 * from an inline handler already.
 *
 * **Each one runs as a module, and that is not a nicety.** A classic script's
 * top-level `const` belongs to the shared script scope, so the second render
 * threw `Identifier 'terms' has already been declared` and the example stopped
 * working: the listener never attached, and a controlled checkbox with nothing
 * answering it is a checkbox that does not move. Caught in Chromium against the
 * running sandbox, not here, because it takes a second render to happen and the
 * first one looks perfect. A module has its own scope, so a re-render is a new
 * one and nothing collides.
 *
 * An explicit `type` is left alone. Only a script that named none becomes a
 * module, which is also what a consumer copying an example into a page wants.
 *
 * Side effects still outlive a re-render, the way they do in any live preview:
 * an example that adds a listener to `document` has added it, and the next
 * render adds another. Scope is what is fixed here, not lifetime.
 */
function runScripts(root: HTMLElement): void {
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

/** Stringifies a logged value without throwing on a cycle. */
function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}
