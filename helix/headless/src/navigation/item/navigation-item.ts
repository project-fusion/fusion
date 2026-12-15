import {
  customElement,
  HelixBeforeSelectEvent,
  HelixElement,
  HelixSelectEvent,
  plainClick,
} from '@fusion.dev/helix-core'
import { html, nothing, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'

/** The values `current` takes, which are `aria-current`'s. */
export type NavigationItemCurrent = 'date' | 'location' | 'page' | 'step' | 'time' | 'true'

/** Reads `current` from its attribute: absent or `false` is not current, and a bare `current` is `true`. */
const currentFromAttribute = (value: string | null): NavigationItemCurrent | undefined =>
  value === null || value === 'false' ? undefined : ((value || 'true') as NavigationItemCurrent)

/**
 * @summary One destination of a navigation, a link that can be marked current.
 *
 * @description
 * Navigation Item draws a link to `href` in its shadow root, so you write no
 * anchor of your own. A `Navigation` reads it as a destination, as it reads a
 * link you slot yourself: its marker moves to the item marked `current`, and
 * its arrow keys move to the item's link.
 *
 * `current` is `aria-current` on the link, with its values: `page` for the
 * page you are on, and `location` for the section in view on a page of
 * sections. A bare `current` is `true`. Move it as the page changes, and the
 * marker follows it.
 *
 * A router cannot reach an anchor inside a shadow root, so a plain press on
 * the link sends `helix-before-select` with the `href` as its value first.
 * Canceling it keeps the browser from following, so a client-side router
 * follows the link instead. A press with a modifier opens the link where the
 * browser opens it and sends nothing.
 *
 * Without `href`, the item draws its words in a `<span>`, with no link.
 *
 * **An icon before the name, and a count or a key after it.** Slot an icon
 * into `start`, and a `Badge`, a `Kbd`, or both into `end`. Down a column the
 * `end` content sits at the row's end and a long name ends in an ellipsis
 * before it. All of it is inside the link, so the whole row takes the press
 * and shows the pointer.
 *
 * Everything in `end` is read as part of the link's name, so a key would
 * make it "Home 1". Put a `Kbd` in a `<span slot="end" aria-hidden="true">`,
 * and the name stays the destination's own, open or collapsed.
 *
 * @since 0.275.0
 * @status experimental
 * @aliases NavLink
 * @documentation https://fusion.dev/design/components/navigation
 *
 * @slot - The destination's name.
 * @slot end - What follows the name at the row's end, such as a count, or a key inside a `<span aria-hidden="true">`.
 * @slot start - An icon before the name.
 *
 * @event {HelixBeforeSelectEvent} helix-before-select - A plain press on the link, with its `href` as the value, before the browser follows it. Cancelable: cancel it to keep the browser from following, as a client-side router does.
 * @event {HelixSelectEvent} helix-select - Fired after a plain press on the link stood, with its `href` as the value, before the browser follows it.
 *
 * @csspart label - The destination's name, which ends in an ellipsis where the row is too narrow.
 * @csspart link - The destination, an `<a>` where `href` is set and a `<span>` where it is not.
 */
@customElement('helix-headless-navigation-item')
export class HelixHeadlessNavigationItem extends HelixElement {
  /** Focus goes to the link inside, so the host is never the focus target. */
  static override shadowRootOptions: ShadowRootInit = {
    ...HelixElement.shadowRootOptions,
    delegatesFocus: true,
  }

  /**
   * Marks the destination you are on: `page` for the page, and `location`,
   * `step`, `date`, or `time` for those. A bare `current` is `true`, and
   * `false` is not current. It is `aria-current` on the link.
   *
   * Reflected, so a `Navigation` around the item hears the page move it, as it
   * hears `aria-current` move on a link of your own.
   */
  @property({ converter: { fromAttribute: currentFromAttribute }, reflect: true })
  current?: NavigationItemCurrent

  /** The URL the destination links to. Empty, the item is no link. */
  @property()
  href = ''

  /** The link's `rel` value, which describes how the linked page relates to this one. */
  @property()
  rel = ''

  /** Where the link opens. Use it for a destination that leaves the site. */
  @property()
  target = ''

  /**
   * @internal The control a `Navigation`'s arrow keys move to: the link, or
   * the words where the item is no link.
   */
  get navigationControl(): HTMLElement | undefined {
    return (this.partNamed('link') as HTMLElement | null) ?? undefined
  }

  /**
   * Sends `helix-before-select` for a plain press on the link, and keeps the
   * browser from following where it was canceled.
   */
  private readonly handleClick = (event: MouseEvent): void => {
    if (!plainClick(event)) {
      return
    }
    const detail = { value: this.href }
    if (!this.dispatchEvent(new HelixBeforeSelectEvent(detail))) {
      event.preventDefault()
      return
    }
    this.dispatchEvent(new HelixSelectEvent(detail))
  }

  protected override render(): TemplateResult {
    const body = html`<slot name="start"></slot><span part="label"><slot></slot></span><slot name="end"></slot>`
    if (this.href === '') {
      return html`<span part="link" aria-current=${this.current ?? nothing}>${body}</span>`
    }
    return html`<a
      part="link"
      href=${this.href}
      aria-current=${this.current ?? nothing}
      rel=${this.rel || nothing}
      target=${this.target || nothing}
      @click=${this.handleClick}
      >${body}</a
    >`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-navigation-item': HelixHeadlessNavigationItem
  }
}
