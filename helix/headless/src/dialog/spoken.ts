import { auditName, headingsIn, reflectElements } from '@fusion.dev/helix-core'
import type { LitElement } from 'lit'
import { wordsIn } from './description.js'

/**
 * What a screen reader says of a native `<dialog>` in a shadow root: the name
 * its heading gives it, and the description the start of its body gives it.
 * Dialog and Drawer each hold one.
 *
 * Element references, because the words are in the light DOM and the
 * `<dialog>` is in the host's shadow root, which an IDREF cannot cross. A
 * browser without element reflection keeps the fallback name.
 */
export class DialogSpoken {
  /** Whether the `header` slot's heading is what currently names the dialog. */
  private named = false

  /** Whether the body's words are what currently describe the dialog. */
  private described = false

  constructor(
    private readonly host: LitElement & { label: string },
    private readonly surface: () => HTMLDialogElement | null,
  ) {}

  /** Names the dialog by its heading, where neither `label` nor an `aria-labelledby` on the host does. */
  name(): void {
    const { host } = this
    this.named = reflectElements(
      this.surface(),
      'ariaLabelledByElements',
      host.label || host.hasAttribute('aria-labelledby') ? [] : this.headings(),
      this.named,
    )
  }

  /**
   * Describes the dialog by the words at the start of its body, where no
   * `aria-describedby` on the host does.
   *
   * Only the leading run of elements that hold no control, so a dialog asking a
   * question above a form is described by the question: a description that read
   * out every field label would repeat what a reader hears again as they reach
   * each field.
   */
  describe(): void {
    const { host } = this
    const slot = host.renderRoot.querySelector<HTMLSlotElement>('slot:not([name])')
    this.described = reflectElements(
      this.surface(),
      'ariaDescribedByElements',
      host.hasAttribute('aria-describedby') ? [] : wordsIn(slot),
      this.described,
    )
  }

  /**
   * Reports a dialog nothing names, which is announced as its fallback name
   * alone. Asked once it first opens, since a closed one is no one's to hear.
   */
  audit(): void {
    auditName(
      this.host,
      () => null,
      'dialog',
      () => this.host.label !== '' || this.named || this.headings().length > 0,
    )
  }

  private headings(): Element[] {
    const slot = this.host.renderRoot.querySelector<HTMLSlotElement>('slot[name="header"]')
    return headingsIn(slot?.assignedElements({ flatten: true }) ?? [])
  }
}
