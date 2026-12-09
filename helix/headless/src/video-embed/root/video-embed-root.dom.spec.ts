import '@fusion.dev/helix-testing/dom/register'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'
import { embedUrl } from './video-embed-root.js'

/* A video from a provider that loads nothing until it is pressed: the poster
   and the play control first, then the provider's privacy-enhanced player. */

/* **Nothing in these specs reaches the provider.** The harness loads an
   iframe's page so other families can read `contentDocument`, and here that
   would fetch YouTube and Vimeo from CI. Off for this file, and back after. */
type Settings = { enableIframePageLoading: boolean }
const settings = (): Settings | undefined =>
  (globalThis as unknown as { happyDOM?: { settings?: Settings } }).happyDOM?.settings
let loading = true

beforeAll(async () => {
  registerDom()
  const own = settings()
  if (own) {
    loading = own.enableIframePageLoading
    own.enableIframePageLoading = false
  }
  await import('../index.js')
})

afterAll(() => {
  const own = settings()
  if (own) {
    own.enableIframePageLoading = loading
  }
})

interface Embed extends HTMLElement {
  load(): void
  updateComplete: Promise<unknown>
}

const embed = async (attributes: string): Promise<Embed> =>
  (await mount(
    `<helix-headless-video-embed label="Sintel" poster="/media/sintel-short.jpg" ${attributes}></helix-headless-video-embed>`,
  )) as Embed

describe('the player address', () => {
  test('YouTube plays from youtube-nocookie.com, at once and inline', () => {
    const url = new URL(embedUrl('youtube', 'eRsGyueVLvQ'))
    expect(url.origin).toBe('https://www.youtube-nocookie.com')
    expect(url.pathname).toBe('/embed/eRsGyueVLvQ')
    expect(url.searchParams.get('autoplay')).toBe('1')
    expect(url.searchParams.get('rel')).toBe('0')
  })

  test('Vimeo plays with tracking off', () => {
    const url = new URL(embedUrl('vimeo', '1084537'))
    expect(url.origin).toBe('https://player.vimeo.com')
    expect(url.pathname).toBe('/video/1084537')
    expect(url.searchParams.get('dnt')).toBe('1')
  })

  test('takes a start and a captions language, in each provider’s own words', () => {
    const youtube = new URL(embedUrl('youtube', 'abc', { captions: 'en', start: 90.6 }))
    expect(youtube.searchParams.get('start')).toBe('90')
    expect(youtube.searchParams.get('cc_load_policy')).toBe('1')
    expect(youtube.searchParams.get('cc_lang_pref')).toBe('en')
    const vimeo = new URL(embedUrl('vimeo', '123', { captions: 'en', start: 90 }))
    expect(vimeo.searchParams.get('texttrack')).toBe('en')
    expect(vimeo.hash).toBe('#t=90s')
  })

  test('an id cannot reach outside the path', () => {
    const url = new URL(embedUrl('youtube', '../../evil?x=1'))
    expect(url.origin).toBe('https://www.youtube-nocookie.com')
    expect(url.pathname.startsWith('/embed/')).toBe(true)
    expect(url.searchParams.get('x')).toBeNull()
  })
})

describe('video embed', () => {
  test('shows the poster and the play control, and no player', async () => {
    const host = await embed('provider="youtube" video-id="eRsGyueVLvQ"')
    expect(part(host, 'poster')?.getAttribute('src')).toBe('/media/sintel-short.jpg')
    expect(part(host, 'poster')?.getAttribute('alt')).toBe('')
    expect(part(host, 'play')?.getAttribute('aria-label')).toBe('Play Sintel')
    expect(part(host, 'player')).toBeNull()
    expect(hasState(host, 'loaded')).toBe(false)
  })

  test('a press loads the player in the play control’s place, named after the video', async () => {
    const host = await embed('provider="youtube" video-id="eRsGyueVLvQ"')
    ;(part(host, 'play') as HTMLButtonElement).click()
    await host.updateComplete
    const player = part(host, 'player') as HTMLIFrameElement
    expect(player.localName).toBe('iframe')
    expect(player.getAttribute('src')).toBe(embedUrl('youtube', 'eRsGyueVLvQ'))
    expect(player.getAttribute('title')).toBe('Sintel')
    expect(part(host, 'play')).toBeNull()
    expect(part(host, 'poster')).toBeNull()
    expect(hasState(host, 'loaded')).toBe(true)
  })

  test('load() does what the press does', async () => {
    const host = await embed('provider="vimeo" video-id="1084537" captions="en"')
    host.load()
    await host.updateComplete
    expect(part(host, 'player')?.getAttribute('src')).toBe(
      embedUrl('vimeo', '1084537', { captions: 'en' }),
    )
  })

  test('without a video id the control is disabled and nothing loads', async () => {
    const host = await embed('provider="youtube"')
    expect((part(host, 'play') as HTMLButtonElement).disabled).toBe(true)
    host.load()
    await host.updateComplete
    expect(part(host, 'player')).toBeNull()
  })

  test('the play control’s words are the page’s to change', async () => {
    const host = await embed('provider="youtube" video-id="x" play-label="Watch {label}"')
    expect(part(host, 'play')?.getAttribute('aria-label')).toBe('Watch Sintel')
  })
})
