import {
  AriaForwardController,
  auditName,
  customElement,
  HelixElement,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'

/**
 * @summary A named panel docked in one of a stage's regions, such as a toolbar, a legend, or a list of layers.
 *
 * @description
 * Set `slot` to the region it docks in, such as `top-start` or `end`. The
 * panel is a region landmark named by `label`, so a screen reader lists it
 * with the page's other regions, and F6 on the stage moves focus to it.
 *
 * The panel takes the width of what it holds. Give a list or a form a width
 * of its own, such as `--stage-panel-inline-size: 18rem`.
 *
 * @since 0.254.0
 * @status experimental
 * @category layout
 * @aliases Overlay panel, Floating panel, HUD panel
 * @documentation https://fusion.dev/design/components/stage
 *
 * @slot - The panel's content.
 *
 * @csspart surface - The panel's box, named by `label`.
 *
 * @cssstate filled - The panel holds a Graph's notes, whose list scrolls in place of the panel.
 */
@customElement('helix-headless-stage-panel')
export class HelixHeadlessStagePanel extends HelixElement {
  /**
   * The panel's name, read by screen readers. Without one the panel is not a
   * landmark, and a development build warns.
   *
   * An `aria-label` or `aria-labelledby` on the host names the panel too,
   * and wins over this.
   */
  @property()
  label = ''

  /** Carries a host `aria-label` and `aria-labelledby` to the surface. */
  protected readonly aria = new AriaForwardController(this, {
    label: true,
    target: () => this.partNamed('surface'),
  })

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    /* Development builds only. */
    auditName(
      this,
      () => null,
      'stage-panel',
      () => this.label !== '',
    )
  }

  /**
   * **A Graph's notes scroll themselves**, their search staying above their
   * list, so the panel gives up its own scroll while it holds them. By tag,
   * since a panel hears of what it holds before that is defined.
   */
  private readonly handleSlotChange = (event: Event): void => {
    const held = (event.target as HTMLSlotElement).assignedElements({ flatten: true })
    this.toggleState(
      'filled',
      held.some((one) => one.localName.endsWith('graph-notes')),
    )
  }

  protected override render(): TemplateResult {
    return html`<div
      part="surface"
      role=${this.label ? 'region' : nothing}
      aria-label=${this.label || nothing}
    >
      <slot @slotchange=${this.handleSlotChange}></slot>
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-stage-panel': HelixHeadlessStagePanel
  }
}
