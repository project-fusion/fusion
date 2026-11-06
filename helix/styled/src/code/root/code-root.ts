import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessCode } from '@fusion.dev/helix-headless/code'
import type { CSSResultGroup } from 'lit'
import { styles } from './code-root.generated.css.js'

/**
 * @summary A fragment of code inside a line of prose.
 *
 * @description
 * The text is one step smaller than the prose around it, because a monospace
 * face looks larger than proportional text at the same nominal size. Set
 * `--code-size` to change it.
 *
 * @since 0.1.0
 * @status stable
 * @category typography
 * @aliases Inline code
 * @use A name from code inside a sentence, such as a property or a command.
 * @instead code-block - Lines of code set apart from the prose, with a copy button.
 * @instead kbd - A key or a chord you press.
 * @instead code-input - Code you type into a form.
 * @practice Set `translate="no"` on the element to keep a page translator off the code. - A translator that rewrites prose would also rewrite an identifier.
 * @documentation https://fusion.dev/design/components/code
 *
 * @cssproperty --code-background-color - Fill behind the fragment. Defaults to the
 * foreground color at 6%, which looks the same on a light page and a dark one.
 * @cssproperty --code-font-family - The fragment's typeface. Defaults to the mono face.
 * @cssproperty --code-foreground-color - Color of the fragment's text. Defaults to the
 * foreground color mixed toward `foreground-muted`.
 * @cssproperty --code-padding - Space either side of the fragment. Defaults to half of
 * `space-2xs`, so a bracket next to the fragment sits close to it.
 * @cssproperty --code-radius - Corner radius of the wash. Defaults to `radii-sm`.
 * @cssproperty --code-size - The fragment's size. Defaults to `text-sm`.
 *
 * @replaces code
 */
@customElement('helix-code')
export class HelixCode extends HelixHeadlessCode {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-code': HelixCode
  }
}
