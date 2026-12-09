import { customElement, drawIcon, HelixElement, stopPress, words } from '@fusion.dev/helix-core'
import { arrowDown, arrowUp, copy, eyeSlash } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'
import { HelixBlockDuplicateEvent, HelixBlockHideEvent } from '../events/index.js'
import { HelixHeadlessEditOverlayOutline } from '../outline/edit-overlay-outline.js'
import { HelixHeadlessEditOverlay } from '../root/edit-overlay-root.js'
/* Side-effect, for the controls this renders. Both tiers import them, because
   this tier writes the template and the styled tier inherits it. */
import '../../icon-button/index.js'
import '../../toolbar/index.js'

/** A tool the strip can draw. */
export type EditOverlayTool = 'duplicate' | 'hide' | 'move-down' | 'move-up'

/**
 * @summary The tools of a chosen block, on one strip: move up, move down, duplicate, hide, and your own.
 *
 * @description
 * Put it in a block outline's `toolbar` slot. It is a `Toolbar`, so it is one
 * tab stop and the arrow keys move between its buttons.
 *
 * Move up and move down move the block a place through the overlay, with
 * `helix-before-reorder` and `helix-reorder`, as Alt with an arrow does, and
 * are disabled at either end. Duplicate and hide send `helix-block-duplicate`
 * and `helix-block-hide` with the block's `value`, and you change the content.
 * Your own controls go in the default slot after them, such as a `Menu` whose
 * trigger is an `Icon Button` for the rest of the block's actions.
 *
 * @since 0.274.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/edit-overlay
 *
 * @slot - Your own controls, after the built-in tools, such as a `Menu` for more.
 *
 * @event {HelixBlockDuplicateEvent} helix-block-duplicate - Fired when Duplicate is pressed, with the block's `value`.
 * @event {HelixBlockHideEvent} helix-block-hide - Fired when Hide is pressed, with the block's `value`.
 *
 * @csspart controls - The strip that holds the tools, a `Toolbar`.
 * @csspart controls-focus - The strip's focus ring, which travels from tool to tool.
 * @csspart controls-toolbar - The strip's row of tools.
 * @csspart duplicate - The button that duplicates the block.
 * @csspart duplicate-button - The duplicate button's inner button.
 * @csspart duplicate-live - The duplicate button's live region.
 * @csspart duplicate-spinner - The ring the duplicate button turns while it is pending.
 * @csspart duplicate-text - The box the duplicate button's icon sits in.
 * @csspart hide - The button that hides the block.
 * @csspart hide-button - The hide button's inner button.
 * @csspart hide-live - The hide button's live region.
 * @csspart hide-spinner - The ring the hide button turns while it is pending.
 * @csspart hide-text - The box the hide button's icon sits in.
 * @csspart move-down - The button that moves the block a place down.
 * @csspart move-down-button - The move down button's inner button.
 * @csspart move-down-live - The move down button's live region.
 * @csspart move-down-spinner - The ring the move down button turns while it is pending.
 * @csspart move-down-text - The box the move down button's icon sits in.
 * @csspart move-up - The button that moves the block a place up.
 * @csspart move-up-button - The move up button's inner button.
 * @csspart move-up-live - The move up button's live region.
 * @csspart move-up-spinner - The ring the move up button turns while it is pending.
 * @csspart move-up-text - The box the move up button's icon sits in.
 */
@customElement('helix-headless-edit-overlay-tools')
export class HelixHeadlessEditOverlayTools extends HelixElement {
  /**
   * The key this element's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-edit-overlay-tools': { hideLabel: 'Ausblenden' } })`.
   */
  static words = 'helix-edit-overlay-tools'

  /** The name of the duplicate button. */
  @words
  @property({ attribute: 'duplicate-label' })
  duplicateLabel = 'Duplicate'

  /** The name the strip gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Block tools'

  /** The name of the hide button. */
  @words
  @property({ attribute: 'hide-label' })
  hideLabel = 'Hide'

  /** The name of the strip, read by screen readers. Empty leaves the name to `fallbackLabel`. */
  @property()
  label = ''

  /** The name of the move down button. */
  @words
  @property({ attribute: 'move-down-label' })
  moveDownLabel = 'Move down'

  /** The name of the move up button. */
  @words
  @property({ attribute: 'move-up-label' })
  moveUpLabel = 'Move up'

  /**
   * Which built-in tools the strip draws, as a list of `move-up`,
   * `move-down`, `duplicate`, and `hide`, or `none`. They are always drawn in
   * that order.
   */
  @property()
  tools = 'move-up move-down duplicate hide'

  /** The outline the strip is in. */
  get outline(): HelixHeadlessEditOverlayOutline | null {
    const parent = this.parentElement
    return parent instanceof HelixHeadlessEditOverlayOutline ? parent : null
  }

  /** The overlay the strip's block is in. */
  get overlay(): HelixHeadlessEditOverlay | null {
    const parent = this.outline?.parentElement
    return parent instanceof HelixHeadlessEditOverlay ? parent : null
  }

  /** Whether the strip draws a tool. */
  private offers(tool: EditOverlayTool): boolean {
    return this.tools.split(/\s+/).includes(tool)
  }

  /** Where the strip's block stands among the blocks, and how many there are. */
  private get place(): { at: number; count: number } {
    const blocks = this.childrenKnown ? (this.overlay?.blocks ?? []) : []
    const outline = this.outline
    return { at: outline ? blocks.indexOf(outline) : -1, count: blocks.length }
  }

  private move(by: number): void {
    const value = this.outline?.value
    if (value) {
      this.overlay?.moveBlock(value, by)
    }
  }

  private duplicate(): void {
    this.dispatchEvent(new HelixBlockDuplicateEvent({ value: this.outline?.value ?? '' }))
  }

  private hide(): void {
    this.dispatchEvent(new HelixBlockHideEvent({ value: this.outline?.value ?? '' }))
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
  }

  protected override render(): TemplateResult {
    const toolbar = this.tag('toolbar')
    const button = this.tag('icon-button')
    const { at, count } = this.place
    return html`<${toolbar} part="controls" exportparts="focus: controls-focus, toolbar: controls-toolbar" label=${this.label || this.fallbackLabel}>
      ${
        this.offers('move-up')
          ? html`<${button}
              part="move-up"
              exportparts="button: move-up-button, live: move-up-live, spinner: move-up-spinner, text: move-up-text"
              ?disabled=${at <= 0}
              label=${this.moveUpLabel}
              @click=${() => this.move(-1)}
              @helix-press=${stopPress}
            >${drawIcon(arrowUp)}</${button}>`
          : nothing
      }${
        this.offers('move-down')
          ? html`<${button}
              part="move-down"
              exportparts="button: move-down-button, live: move-down-live, spinner: move-down-spinner, text: move-down-text"
              ?disabled=${at < 0 || at >= count - 1}
              label=${this.moveDownLabel}
              @click=${() => this.move(1)}
              @helix-press=${stopPress}
            >${drawIcon(arrowDown)}</${button}>`
          : nothing
      }${
        this.offers('duplicate')
          ? html`<${button}
              part="duplicate"
              exportparts="button: duplicate-button, live: duplicate-live, spinner: duplicate-spinner, text: duplicate-text"
              label=${this.duplicateLabel}
              @click=${() => this.duplicate()}
              @helix-press=${stopPress}
            >${drawIcon(copy)}</${button}>`
          : nothing
      }${
        this.offers('hide')
          ? html`<${button}
              part="hide"
              exportparts="button: hide-button, live: hide-live, spinner: hide-spinner, text: hide-text"
              label=${this.hideLabel}
              @click=${() => this.hide()}
              @helix-press=${stopPress}
            >${drawIcon(eyeSlash)}</${button}>`
          : nothing
      }<slot></slot>
    </${toolbar}>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-edit-overlay-tools': HelixHeadlessEditOverlayTools
  }
}
