import {
  customElement,
  DelayController,
  HelixElement,
  hostAria,
  internalsOf,
  timeConverter,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'

/** Initials for a name: first letter of the first and last words. */
export const initialsOf = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return ''
  }
  /* By code point, not by code unit.
   *
   * `word[0]` indexes UTF-16, so a name beginning with anything outside the
   * basic plane, an emoji or most of the world's less common scripts, yields a
   * lone surrogate and the avatar paints U+FFFD. Spreading a string iterates
   * code points, which is what a first letter means. */
  const initial = (word: string | undefined): string => [...(word ?? '')][0] ?? ''
  const first = initial(words[0])
  const last = words.length > 1 ? initial(words[words.length - 1]) : ''
  return (first + last).toUpperCase()
}

const letters = new Intl.Segmenter()

/**
 * About how wide `text` is, in ems, so a tier can set it small enough to fit.
 *
 * By kind of letter and not measured, so a server writes the same number, a
 * list of people costs no layout, and a face that arrives later moves nothing.
 * The widths are the widest of each kind in the system faces, spaced as the
 * initials are, and an emoji's is at a small size, where it is drawn wider.
 */
const widthOf = (text: string): number => {
  let width = 0
  for (const { segment } of letters.segment(text)) {
    if (/\p{Emoji_Presentation}/u.test(segment)) {
      width += 1.5
    } else if (/[\p{sc=Han}\p{sc=Hangul}\p{sc=Hira}\p{sc=Kana}]/u.test(segment)) {
      width += 1.05
    } else {
      /* A letter under its accent is as wide as the letter. */
      const [base = ''] = segment.normalize('NFD')
      width += /[WÆŒШЩЖЮ@]/.test(base) ? 1 : /[Mm]/.test(base) ? 0.9 : 0.75
    }
  }
  return Math.round(width * 100) / 100
}

/**
 * @summary A person or entity, shown as an image or as their initials.
 *
 * @description
 * Shows `src` until it fails to load. Without an image, or after a failure, the
 * default slot is shown, and its own fallback is the initials.
 *
 * The host carries the accessible name, taken from `name`. The `<img>` has an
 * empty `alt` and the initials are hidden from assistive technology, so the
 * name is announced once. Set `aria-label` on the host to override `name` when
 * a person's name does not describe what the avatar stands for.
 *
 * `load` and `error` are re-dispatched from the host, because they are not
 * composed and would otherwise stop at the shadow boundary. `status` says
 * which of the two happened, for a listener that arrives after it, and the
 * `loading`, `loaded` and `error` custom states say the same to a stylesheet.
 *
 * **On a server the avatar sends the picture's place**, an `<img>` that the
 * browser fetches while it reads the page. The initials stand in only on the
 * client: at once where the picture failed before the page hydrated, and after
 * `fallback-delay` where it is still on its way. `load` or `error` for a
 * picture that settled before hydration is sent a task after the avatar
 * hydrates, so a page's own scripts are listening by then.
 *
 * @since 0.1.0
 * @status stable
 * @category media
 * @aliases Profile picture, Gravatar
 * @use A person or an account, shown by their photo or their initials, such as beside a comment.
 * @instead icon - A symbol for an action or a kind of thing.
 * @instead image - A photo that is part of the content.
 * @practice Set `fallback-delay` where photos load slowly. - Without it, the place stays empty until the photo arrives or fails.
 * @practice Set `loading="lazy"` in a long list of people. - Each photo is then fetched as it nears the screen.
 * @documentation https://fusion.dev/design/components/avatar
 *
 * @slot - Shown when there is no usable image, in place of the initials. Hidden from assistive technology when the avatar has a `name`, which the host announces.
 *
 * @event {Event} error - Relayed from the image when it fails.
 * @event {Event} load - Relayed from the image once it has loaded.
 *
 * @csspart image - The image, when one is loading or loaded.
 * @csspart initials - The initials shown when there is no usable image.
 *
 * @cssstate error - The picture failed, or there is none, and the initials show.
 * @cssstate loaded - The picture arrived.
 * @cssstate loading - The picture is on its way.
 */
@customElement('helix-headless-avatar')
export class HelixHeadlessAvatar extends HelixElement {
  /**
   * How long, in milliseconds, a picture may take before the initials stand in
   * for it while it loads. The attribute also takes a CSS time, such as
   * `600ms`.
   *
   * Absent keeps the picture's place empty until it arrives or fails. Set,
   * the initials show once the wait is over and the picture
   * replaces them when it arrives, so a slow connection shows who it is
   * without a cached picture flashing initials first. Radix's `delayMs` is the
   * same idea.
   */
  @property({ attribute: 'fallback-delay', converter: timeConverter('fallback-delay', undefined) })
  fallbackDelay?: number

  /**
   * The letters shown where no picture loaded, such as `GH`, in place of the
   * ones taken from `name`.
   *
   * For a name whose initials are not its first and last letters, or an
   * entity with a short mark of its own. Absent, the first letters of the
   * first and last words of `name` are shown.
   */
  @property()
  initials?: string

  /**
   * When the browser fetches the picture: `lazy` waits until it is near the
   * screen, as an `<img loading="lazy">` does, and `eager` fetches it at once.
   *
   * Absent is the browser's own default, which is `eager`. `lazy` suits a long
   * list of people, most of them off screen.
   */
  @property()
  loading?: 'eager' | 'lazy'

  /**
   * Name of the person or entity.
   *
   * Used for the label and the initials.
   */
  @property()
  name = ''

  /**
   * Image to show.
   *
   * Falls back to the slot, or to initials, if it fails.
   */
  @property()
  src = ''

  /**
   * The image's state: `loading` while it is on its way, `loaded` once it
   * arrives, or `error` when it fails and the initials replace it. An avatar
   * with no `src` has no image to wait for, and reports `error` as well, since
   * the initials are what it shows.
   *
   * Read-only to a consumer: it is a report rather than a setting, and the same
   * report `Image` gives, for the same reason. `load` and `error` fire once, so
   * a listener bound after the picture settled hears neither, which is the
   * platform on an `<img>` too, and this is what that listener asks instead.
   * Recorded as the custom states `loaded` and `error`, and written nowhere
   * on the host, as `Image` explains: a picture in the browser's cache can
   * load before the page hydrates.
   */
  @property({ attribute: false })
  status: 'error' | 'loaded' | 'loading' = 'loading'

  /**
   * Whether the picture failed, which is what the fallback draws from.
   *
   * **Separate from `status`, because the two move at different moments** for
   * a picture a server sent: the fallback belongs on screen at once, while the
   * report waits for the event it reports, below.
   */
  @state()
  private broken = false

  /** The wait `fallback-delay` asks for, which has run out for the picture loading now or not. */
  private readonly wait = new DelayController(this)

  private readonly handleError = (event: Event): void => {
    this.broken = true
    this.status = 'error'
    this.relayNativeEvent(event)
  }

  private readonly handleLoad = (event: Event): void => {
    this.status = 'loaded'
    this.relayNativeEvent(event)
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* A new source is a new attempt.
     *
     * `status` is an observation about the image that was loading, so it has to
     * be cleared with the source. Latched, an avatar that failed once falls back
     * to initials for the life of the element, and a consumer swapping a broken
     * URL for a good one, or a list reusing an avatar for the next person, gets
     * the initials forever with no error to say why. */
    if (changed.has('src')) {
      this.broken = false
      /* No source is no wait. Left at `loading`, code waiting for the avatar
         to settle waited forever over initials that were already there. The
         first update reports it a task later, in `firstUpdated`, so the mirror
         is not written onto markup a server sent at the moment it hydrates. */
      this.status = this.src === '' && this.hasUpdated ? 'error' : 'loading'
    }
    /* A role only where there is a name to carry.
     *
     * An unconditional `role="img"` makes an avatar with no `name` an unnamed
     * image: a screen reader announces "image" and stops, which is worse than
     * announcing nothing, because nothing is what a decorative mark should be.
     * With a name it is content and needs the role to hold it. */
    hostAria(internalsOf(this), {
      label: this.name,
      role: this.name === '' ? '' : 'img',
    })
    this.toggleState('error', this.status === 'error')
    this.toggleState('loaded', this.status === 'loaded')
    this.toggleState('loading', this.status === 'loading')
  }

  /* **An image a server sent was fetched while the page was parsed**, and its
     `load` or `error` fired before anything here could listen: a broken one
     never fell back to initials and nothing was relayed. So it is asked what
     already happened, once: the fallback is now, and the relay a task later,
     so a page's scripts, which run once the definitions have hydrated what the
     server sent, are listening when it arrives, as they are for a real one. */
  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    if (this.src === '') {
      setTimeout(() => {
        if (this.src === '' && this.status === 'loading') {
          this.status = 'error'
        }
      })
    }
    const image = this.serverRendered ? this.renderRoot.querySelector('img') : null
    if (image?.complete) {
      const broken = image.naturalWidth === 0
      this.broken = broken
      /* **The report moves with the event, never before it.** A script that
         asks `status` once it is listening, and then hears the event, would
         otherwise count this picture twice: measured by `check:spec:dsd`, where
         the events example hydrated with its error logged two times. */
      setTimeout(() => {
        this.status = broken ? 'error' : 'loaded'
        this.relayNativeEvent(new Event(broken ? 'error' : 'load'))
      })
    }
  }

  /* Client only, from `updated`, so a server serves the picture's place as it
     always did and the initials come after the wait. */
  private startWait(): void {
    this.wait.start(
      this.fallbackDelay !== undefined && this.src !== ''
        ? Math.max(this.fallbackDelay, 0)
        : undefined,
    )
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('src') || changed.has('fallbackDelay')) {
      this.startWait()
    }
  }

  protected override render(): TemplateResult {
    if (this.src !== '' && !this.broken) {
      /* The initials stand in while a slow picture loads, and the picture
         keeps loading, hidden, in the same element, so it is not fetched
         twice. */
      const standIn = this.wait.elapsed && this.status === 'loading'
      return html`${standIn ? this.renderInitials() : nothing}<img
          part="image"
          src=${this.src}
          alt=""
          loading=${this.loading ?? nothing}
          ?hidden=${standIn}
          @error=${this.handleError}
          @load=${this.handleLoad}
        />`
    }

    return this.renderInitials()
  }

  /**
   * The mark shown where no image loaded, behind a seam a tier can move.
   *
   * A consumer replaces it by slotting something; a tier above replaces it by
   * overriding this, and those answer different people. Written inline it
   * answers only the first, and a styled tier wanting initials drawn its own way
   * has to reimplement the whole template to reach three elements.
   */
  protected renderInitials(): TemplateResult {
    /* **A named avatar hides what is slotted, as it hides the initials.** The
       host is the image and carries the name. A slotted glyph stayed in the
       tree under it, and Chromium exposed an unnamed image inside the named
       one. With no name the host has no role, so what is slotted is the only
       thing a screen reader can find, and it stays. */
    const text = this.initials ?? initialsOf(this.name)
    return html`<slot aria-hidden=${this.name === '' ? nothing : 'true'}>
      <span part="initials" aria-hidden="true" style=${`--_avatar-initials-width: ${widthOf(text)}`}>${text}</span>
    </slot>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-avatar': HelixHeadlessAvatar
  }
}
