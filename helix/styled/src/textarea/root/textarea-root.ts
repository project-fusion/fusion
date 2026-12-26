import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessTextarea } from '@fusion.dev/helix-headless/textarea'
import type { CSSResultGroup } from 'lit'
import { styles as dictationStyles } from '../../shared/dictation/dictation.css.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldFrameStyles } from '../../shared/field/field-frame.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles as glyphStyles } from '../../shared/glyph/glyph.css.js'
import { styles } from './textarea-root.css.js'
import '../../voice-level/index.js'

/**
 * @summary A multi-line text field.
 *
 * @description
 * Uses the same frame as `Input`, so mixed fields in a form match. The
 * platform's resize handle is kept on the block axis only, so the field cannot
 * be dragged wider than its form.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Multiline, TextArea
 * @use Text that runs to several lines, such as a description or a comment.
 * @instead input - A single line of text, such as a name.
 * @instead code-input - A short piece of code, highlighted as you type.
 * @instead editor - A document with headings, lists, and links.
 * @anatomy label
 * @anatomy field
 * @anatomy hint?
 * @practice {auto-grow} Set `max-rows` with `auto-grow`. - Without it, the field grows with all of its text.
 * @practice {rows-and-length} Name the limit in `hint` where you set `maxlength`. - The browser stops taking characters there without saying why.
 * @documentation https://fusion.dev/design/components/textarea
 *
 * @cssproperty --field-border-color - Edge of every field at rest, set once for all of them. A hook of the field's own comes first.
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --textarea-background-color - Fill behind the text.
 * @cssproperty --textarea-border-color - Edge of the field at rest. Hover, focus and an error still draw their own.
 * @cssproperty --textarea-padding - Space between the edge of the field and the text.
 * @cssproperty --textarea-radius - Corner radius of the field.
 * @cssproperty --textarea-resize - Which way a reader can drag the field: `vertical` by default, `none`, `both` or `horizontal`. A field under `auto-grow` has nothing to drag.
 *
 * @replaces textarea
 */
@customElement('helix-textarea')
export class HelixTextarea extends HelixHeadlessTextarea {
  /** The tier its dictation button draws Voice Level from. */
  static override tier = 'helix-'

  /* `glyphStyles` first, and it is not optional. `drawIcon` renders a bare
     `<svg data-glyph>` with no size of its own, and the only rule that sizes
     one lives in that sheet. Without it the glyph fills the button. */
  static override styles: CSSResultGroup = [
    glyphStyles,
    fieldStyles,
    fieldFrameStyles,
    fieldStackedStyles,
    styles,
    dictationStyles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-textarea': HelixTextarea
  }
}
