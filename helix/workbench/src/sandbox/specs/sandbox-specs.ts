import { customElement, formatWords, HelixElement, words } from '@fusion.dev/helix-core'
import type { SpecResult } from '@fusion.dev/helix-testing/browser'
import type { CSSResultGroup, PropertyValues, TemplateResult } from 'lit'
import { html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import { styles } from './sandbox-specs.css.js'

/** What the runner frame sends back. */
interface ResultsMessage {
  duration?: number
  error?: string
  family?: string
  results?: SpecResult[]
  type?: string
}

/**
 * @summary Runs a component's own specs and shows how they came out.
 *
 * @description
 * The specs are not rewritten for this. The same `*.dom.spec.ts` files that run
 * in CI are bundled for the browser with `bun:test` and the DOM helpers pointed
 * at a browser harness, so a spec deleted in the morning stops being reported
 * in the afternoon and there is no second suite to keep in step.
 *
 * **A browser is the stricter environment, not the looser one.** The node
 * harness runs against happy-dom, which does not implement `attachInternals` at
 * all and has to be handed an inert stub, reports `:popover-open` as unmatched
 * for a popover that is open, and returns nothing from `assignedNodes({ flatten:
 * true })` where a browser returns the fallback. Each of those has already
 * produced a spec that passed while asserting the opposite of what ships. Here
 * they are the platform's own.
 *
 * They run in a frame of their own rather than the preview's, because `mount`
 * replaces the document body for every test and would take the example with it.
 *
 * **That frame is parked at the document root, not in this shadow root.** It is
 * a worker rather than anything to look at, and where it sits in the tree
 * decides whether it is laid out at all: inside the panel it was a descendant of
 * an inactive tab, so on any tab but this one it had `display: none` above it
 * and every rectangle inside it was zero. Specs that read geometry then passed
 * against nothing, which is the failure that looks most like success.
 *
 * @since 0.1.0
 * @status experimental
 * @family sandbox
 * @aliases Tests, Suite
 * @documentation https://fusion.dev/design/docs/sandbox
 *
 * @csspart empty - Shown when there is nothing to report.
 * @csspart error - Why it failed.
 * @csspart result - One test.
 * @csspart results - The scrolling list.
 * @csspart status - Whether that test passed.
 * @csspart suite - A describe block's heading.
 * @csspart summary - The counts, and how long the run took.
 *
 * @cssproperty --sandbox-specs-fail-color - Color of a failing one.
 * @cssproperty --sandbox-specs-pass-color - Color of a passing test.
 */
@customElement('helix-sandbox-specs')
export class HelixSandboxSpecs extends HelixElement {
  /**
   * The key this part's words are registered under, its tag:
   * `registerWords('de', { 'helix-sandbox-specs': { runningText: 'Läuft…' } })`.
   */
  static words = 'helix-sandbox-specs'

  /**
   * Shown when nothing has run yet.
   */
  @words
  @property({ attribute: 'empty-text' })
  emptyText = 'No specs have been run.'

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Spec results'

  /**
   * Which family's specs to run.
   *
   * Changing it runs them.
   */
  @property()
  family = ''

  /**
   * Accessible name for the results.
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /**
   * Shown while the specs run.
   */
  @words
  @property({ attribute: 'running-text' })
  runningText = 'Running…'

  /**
   * The document that runs them.
   *
   * Same origin, and it must stay that way.
   */
  @property()
  src = ''

  /**
   * The counts and how long the run took, once it is done. `{passed}` and
   * `{failed}` are how many passed and failed and `{time}` the milliseconds it
   * took, each written in the locale.
   */
  @words
  @property({ attribute: 'summary-label' })
  summaryLabel =
    '{failed, plural, =0 {{passed} passed in {time}ms} other {{passed} passed, {failed} failed in {time}ms}}'

  @state()
  private results: SpecResult[] = []

  @state()
  private failure = ''

  @state()
  private running = false

  @state()
  private elapsed = 0

  /** Whether the frame has said it is listening. */
  private ready = false

  /** Whether the frame has been asked to run a family. */
  private used = false

  /** Asked for before the frame was ready, and sent the moment it is. */
  private pending = ''

  /* Styled here rather than in the stylesheet beside this file, because it is
     not in this shadow root and nothing in there can reach it. Hidden by being
     transparent and behind everything, and never by `display: none`,
     `visibility: hidden` or a zero-sized box: each of those takes the layout
     away again, and a browser is entitled to stop running
     `requestAnimationFrame` for a frame it is not painting, which turns a spec
     awaiting a frame into one that hangs. Sized like a small laptop, so what a
     spec measures is a layout a reader could actually be looking at. */
  private frame: HTMLIFrameElement | null = null

  private makeFrame(): void {
    if (this.frame) {
      return
    }
    const frame = document.createElement('iframe')
    frame.title = this.label || this.fallbackLabel
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText =
      'position:fixed;inset-block-start:0;inset-inline-start:0;inline-size:1024px;' +
      'block-size:768px;border:0;opacity:0;pointer-events:none;z-index:-1'
    frame.src = this.src
    document.body.append(frame)
    this.frame = frame
  }

  /** Takes the frame away, with the page in it. */
  private dropFrame(): void {
    this.frame?.remove()
    this.frame = null
    this.ready = false
    this.used = false
  }

  /**
   * The origin the frame runs at, derived from `src`.
   *
   * Named rather than `*`, so a message meant for the runner cannot be read by
   * a document that happens to be listening.
   */
  private get frameOrigin(): string {
    try {
      return new URL(this.src, window.location.href).origin
    } catch {
      return window.location.origin
    }
  }

  private readonly handleMessage = (event: MessageEvent<ResultsMessage>): void => {
    const frame = this.frame
    if (!frame || event.source !== frame.contentWindow || event.origin !== this.frameOrigin) {
      return
    }

    if (event.data?.type === 'helix-specs-ready') {
      this.ready = true
      if (this.pending !== '') {
        this.request(this.pending)
        this.pending = ''
      }
      return
    }
    // A late answer for a family the reader has already navigated away from is
    // not a result, it is the previous question.
    if (event.data?.family !== this.family) {
      return
    }
    if (event.data?.type === 'helix-specs-results') {
      this.results = event.data.results ?? []
      this.elapsed = event.data.duration ?? 0
      this.failure = ''
      this.running = false
    }
    if (event.data?.type === 'helix-specs-failed') {
      this.failure = event.data.error ?? 'The specs could not be loaded.'
      this.results = []
      this.running = false
    }
  }

  private request(family: string): void {
    this.used = true
    this.frame?.contentWindow?.postMessage(
      { family, origin: window.location.origin, type: 'helix-specs-run' },
      this.frameOrigin,
    )
  }

  /** Runs the current family's specs. */
  run(): void {
    if (this.family === '') {
      return
    }
    this.clear()
    this.send()
  }

  /** Forgets the last answer and says a new one is coming. */
  private clear(): void {
    this.results = []
    this.failure = ''
    this.running = true
  }

  /**
   * Asks the frame, or leaves the question for when it is listening.
   *
   * **A frame runs one family, once.** A page keeps every custom element it was
   * given, and each family's bundle carries its own copy of the headless
   * modules, so a second family there met classes from the first one's copy:
   * Menu failed 24 specs after four others and none alone (December 23, 2026).
   * `run-browser-specs.mjs` gives each family a page for the same reason. A
   * run still going ends with its page, since nobody is waiting for it.
   */
  private send(): void {
    if (this.used) {
      this.dropFrame()
      this.makeFrame()
    }
    if (this.ready) {
      this.request(this.family)
    } else {
      this.pending = this.family
    }
  }

  override connectedCallback(): void {
    super.connectedCallback()
    window.addEventListener('message', this.handleMessage)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    window.removeEventListener('message', this.handleMessage)
    this.dropFrame()
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.makeFrame()
  }

  /**
   * A new family clears the old one's results before the render, not after.
   *
   * Cleared from `updated`, the render for a new family drew the previous
   * family's results under it, and then the clearing asked for a second
   * render to take them away.
   */
  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    if (changed.has('family') && this.family !== '') {
      this.clear()
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('src') && this.frame && this.frame.src !== this.src) {
      this.ready = false
      this.used = false
      this.frame.src = this.src
    }
    // The question goes after the render, which is what made the frame.
    if (changed.has('family') && this.family !== '') {
      this.send()
    }
  }

  private get failed(): number {
    return this.results.filter((result) => !result.passed).length
  }

  /** The results grouped under the describe block they were written in. */
  private get grouped(): { results: SpecResult[]; suite: string }[] {
    const groups = new Map<string, SpecResult[]>()
    for (const result of this.results) {
      const key = result.suite.join(' › ')
      groups.set(key, [...(groups.get(key) ?? []), result])
    }
    return [...groups].map(([suite, results]) => ({ results, suite }))
  }

  private summary(): TemplateResult | typeof nothing {
    if (this.running) {
      return html`<p part="summary">${this.runningText}</p>`
    }
    if (this.failure !== '') {
      return html`<p part="summary" data-state="fail">${this.failure}</p>`
    }
    if (this.results.length === 0) {
      return nothing
    }
    const failed = this.failed
    const passed = this.results.length - failed
    return html`<p part="summary" data-state=${failed > 0 ? 'fail' : 'pass'}>
      ${formatWords(this, 'summaryLabel', { failed, passed, time: Math.round(this.elapsed) })}
    </p>`
  }

  protected override render(): TemplateResult {
    const nothingYet = !this.running && this.failure === '' && this.results.length === 0

    return html`${this.summary()}
      <div part="results" role="status" aria-label=${this.label || this.fallbackLabel} tabindex="0">
        ${
          nothingYet
            ? html`<p part="empty">${this.emptyText}</p>`
            : this.grouped.map(
                (group) => html`<section>
                  ${group.suite === '' ? nothing : html`<h3 part="suite">${group.suite}</h3>`}
                  ${group.results.map(
                    (
                      result,
                    ) => html`<div part="result" data-state=${result.passed ? 'pass' : 'fail'}>
                      <span part="status" aria-hidden="true">${result.passed ? '✓' : '✗'}</span>
                      <span>${result.name}</span>
                      ${
                        result.error === undefined
                          ? nothing
                          : html`<p part="error">${result.error}</p>`
                      }
                    </div>`,
                  )}
                </section>`,
              )
        }
      </div>`
  }

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-sandbox-specs': HelixSandboxSpecs
  }
}
