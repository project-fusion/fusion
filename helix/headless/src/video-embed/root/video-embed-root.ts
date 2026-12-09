import {
  customElement,
  drawIcon,
  formatWords,
  HelixElement,
  numberConverter,
  words,
} from '@fusion.dev/helix-core'
import { play } from '@fusion.dev/helix-icons'
import { type CSSResultGroup, css, html, nothing, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'

/** The providers a Video Embed plays from. */
export type VideoEmbedProvider = 'vimeo' | 'youtube'

/**
 * The address of the provider's player for one video, in its privacy-enhanced
 * form, set to play at once, since the press that loads it is the press to
 * play. Nothing in it comes from the page unescaped.
 */
export const embedUrl = (
  provider: VideoEmbedProvider,
  id: string,
  options: { captions?: string; start?: number } = {},
): string => {
  const at = Math.max(0, Math.floor(options.start ?? 0))
  const video = encodeURIComponent(id)
  if (provider === 'vimeo') {
    const query = new URLSearchParams({ autoplay: '1', dnt: '1' })
    if (options.captions) {
      query.set('texttrack', options.captions)
    }
    return `https://player.vimeo.com/video/${video}?${query}${at > 0 ? `#t=${at}s` : ''}`
  }
  const query = new URLSearchParams({ autoplay: '1', playsinline: '1', rel: '0' })
  if (at > 0) {
    query.set('start', String(at))
  }
  if (options.captions) {
    query.set('cc_lang_pref', options.captions)
    query.set('cc_load_policy', '1')
  }
  return `https://www.youtube-nocookie.com/embed/${video}?${query}`
}

/**
 * @summary A YouTube or Vimeo video that loads nothing from the provider until it is pressed.
 *
 * @description
 * Shows your poster and a play control in the video's frame. A press loads
 * the provider's player in its privacy-enhanced form, playing at once, and
 * moves focus into it:
 *
 * ```html
 * <helix-headless-video-embed
 *   provider="youtube"
 *   video-id="aqz-KE-bpKQ"
 *   label="Big Buck Bunny"
 *   poster="/posters/big-buck-bunny.jpg"
 * ></helix-headless-video-embed>
 * ```
 *
 * **Nothing reaches the provider before the press**: no script, no frame and
 * no thumbnail, which is why `poster` is your own picture. YouTube plays from
 * `youtube-nocookie.com`, and Vimeo with `dnt=1`, which sets no tracking
 * cookie. Without a poster the frame is the dark well a video draws in.
 *
 * **After the press the provider's player is the player**, with its own
 * controls and keys, and the provider's own captions. `captions` asks it to
 * show a track in that language from the start, where the provider has one.
 *
 * **The frame keeps its shape before and after the press**, 16 by 9 unless a
 * stylesheet sets another, so loading the player moves nothing on the page.
 *
 * The play control is named after the video, "Play" and `label`, through
 * `play-label`. Call `load()` to load the player from your own code.
 *
 * @since 0.270.0
 * @status experimental
 * @category media
 * @aliases YouTube embed, Vimeo embed, Lite embed, Video facade
 * @use A YouTube or Vimeo video on a page, such as a product overview.
 * @instead video - A video file you host, played with Helix's own controls.
 * @anatomy poster
 * @anatomy play
 * @anatomy player
 * @practice Give every embed a `poster` of your own. - A frame with no picture in it reads as a gap, and the provider's thumbnail would load from the provider before anyone asked for the video.
 * @documentation https://fusion.dev/design/components/video-embed
 *
 * @slot play-icon - Replaces the glyph on the play control.
 *
 * @csspart frame - The box the video plays in, which keeps the video's shape before and after the press.
 * @csspart play - The control that loads and plays the video. Gone once the player loads.
 * @csspart player - The provider's player, an `iframe`, once the press loads it.
 * @csspart poster - The poster, your own picture, shown until the press.
 *
 * @cssstate loaded - From the press on, while the provider's player is in the frame.
 */
@customElement('helix-headless-video-embed')
export class HelixHeadlessVideoEmbed extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-video-embed': { playLabel: '{label} abspielen' } })`.
   */
  static words = 'helix-video-embed'

  /* The frame and the picture fill the host, so a page sizes the host. */
  static override styles: CSSResultGroup = css`
    :host {
      display: block;
    }

    /* The video's shape before anything is loaded, so the press moves nothing
       on the page. A page sets another through the part. */
    [part='frame'] {
      aspect-ratio: 16 / 9;
      position: relative;
    }

    [part='poster'],
    [part='player'] {
      block-size: 100%;
      border: 0;
      display: block;
      inline-size: 100%;
      inset: 0;
      position: absolute;
    }
  `

  /**
   * A language for the provider's captions, such as `en`, shown from the
   * start where the provider has a track in it. Unset leaves captions to the
   * provider and the reader.
   */
  @property()
  captions = ''

  /** The video's name, read out as the name of its play control and of the player. */
  @property()
  label = ''

  /**
   * The name of the play control. `{label}` is the video's name.
   */
  @words
  @property({ attribute: 'play-label' })
  playLabel = 'Play {label}'

  /** Your poster, an image address. The provider's thumbnail is never loaded in its place. */
  @property()
  poster = ''

  /** Where the video comes from: `youtube` or `vimeo`. */
  @property()
  provider: VideoEmbedProvider = 'youtube'

  /** Where playback starts, in seconds from the beginning. */
  @property({ converter: numberConverter('start', 0, 'seconds') })
  start = 0

  /** The video's id at its provider: what follows `v=` on YouTube, or the number in a Vimeo address. */
  @property({ attribute: 'video-id' })
  videoId = ''

  /** Whether the press has loaded the provider's player. */
  @state()
  protected loaded = false

  /**
   * Loads the provider's player and moves focus into it, as a press on the
   * play control does. Does nothing without a `video-id`, or once loaded.
   */
  load(): void {
    if (this.loaded || !this.videoId) {
      return
    }
    this.loaded = true
    void this.updateComplete.then(() => {
      this.partNamed('player')?.focus()
    })
  }

  private readonly handlePlay = (): void => {
    this.load()
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    super.updated(changed)
    this.toggleState('loaded', this.loaded)
  }

  /** The play control's name, with the video's in it. */
  protected get playName(): string {
    return formatWords(this, 'playLabel', { label: this.label }).trim()
  }

  /**
   * The play control, with the glyph the `play-icon` slot replaces. Disabled
   * without a `video-id`, which would load nothing.
   */
  protected renderPlay(): TemplateResult {
    return html`<button
      part="play"
      type="button"
      aria-label=${this.playName}
      ?disabled=${!this.videoId}
      @click=${this.handlePlay}
    ><slot name="play-icon">${drawIcon(play)}</slot></button>`
  }

  protected override render(): TemplateResult {
    const id = this.videoId
    return html`<div part="frame">${
      this.loaded && id
        ? html`<iframe
            part="player"
            src=${embedUrl(this.provider, id, { captions: this.captions, start: this.start })}
            title=${this.label || nothing}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowfullscreen
            referrerpolicy="strict-origin-when-cross-origin"
          ></iframe>`
        : html`${
            this.poster
              ? html`<img part="poster" src=${this.poster} alt="" decoding="async" loading="lazy" />`
              : nothing
          }${this.renderPlay()}`
    }</div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-video-embed': HelixHeadlessVideoEmbed
  }
}
