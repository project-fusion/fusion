import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessFileInput } from '@fusion.dev/helix-headless/file-input'
import type { CSSResultGroup } from 'lit'
/* Inherited from the base along with the template: the tier below renders a
   `<helix-tag>` for each file's size and kind. */
import '../../tag/root/index.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldFrameStyles } from '../../shared/field/field-frame.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles as glyphStyles } from '../../shared/glyph/glyph.css.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './file-input-root.css.js'

/**
 * @summary A field for choosing files from a picker or by dropping them on it.
 *
 * @description
 * The field is a box, because nothing is typed into it and the whole area is
 * the target. The dashed border marks it as a drop target before anything is
 * dragged.
 *
 * The native input is laid over the field at zero opacity, so a click anywhere
 * on the box lands on the input and opens the picker. `display: none` would
 * remove the input from the tab order and from the form.
 *
 * The focus ring is drawn on the field, because the input is invisible.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases FileUpload, FilePicker, Dropzone, InputFile
 * @use Files you attach to a form, chosen from a picker or dropped on the field.
 * @anatomy label
 * @anatomy field
 * @anatomy trigger
 * @anatomy hint?
 * @practice {refused} Listen for the reject event, and show why a file was refused. - The field leaves the file out and draws nothing about it, and only a screen reader is told.
 * @practice {single} Set `accept` to the files you take, and check them again on your server. - The field reads a file's name and type, and never what is in it.
 * @documentation https://fusion.dev/design/components/file-input
 *
 * @cssproperty --field-border-color - Edge of every field at rest, set once for all of them. A hook of the field's own comes first.
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --file-input-background-color - Fill behind the field.
 * @cssproperty --file-input-border-color - The field's dashed edge at rest.
 * @cssproperty --file-input-drop-background-color - Fill behind the field while files are dragged over it.
 * @cssproperty --file-input-drop-border-color - The field's edge while files are dragged over it.
 * @cssproperty --file-input-file-background-color - Fill behind each chosen file.
 * @cssproperty --file-input-file-border-color - The edge of each chosen file.
 * @cssproperty --file-input-file-padding-block - Padding above and below each chosen file.
 * @cssproperty --file-input-file-padding-inline - Padding at each side of each chosen file.
 * @cssproperty --file-input-file-radius - Corner radius of each chosen file.
 * @cssproperty --file-input-move-duration - How long a file takes to fade in, to fade as it leaves, or to slide to its new place. Defaults to `--helix-duration-normal`. `0ms` moves nothing.
 * @cssproperty --file-input-move-easing - The curve a file fades and slides along. Defaults to `--helix-easing-standard`.
 * @cssproperty --file-input-padding - Padding inside the field.
 * @cssproperty --file-input-progress-color - The filled part of a file's upload bar.
 * @cssproperty --file-input-progress-track-color - The unfilled part of a file's upload bar.
 * @cssproperty --file-input-radius - Corner radius of the field.
 * @cssproperty --file-input-remove-color - The remove button's icon at rest.
 * @cssproperty --file-input-remove-color-hover - The remove button's icon under the pointer.
 * @cssproperty --file-input-status-color - The words beside a file's upload bar.
 * @cssproperty --file-input-status-color-error - The words beside a file whose upload failed.
 *
 * @replaces input[type=file]
 */
@customElement('helix-file-input')
export class HelixFileInput extends HelixHeadlessFileInput {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [
    liveStyles,
    glyphStyles,
    fieldStyles,
    fieldFrameStyles,
    fieldStackedStyles,
    styles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-file-input': HelixFileInput
  }
}
