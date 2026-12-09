import { describe, expect, test } from 'bun:test'
import { hasPart, hostAttributes, partTag, ssr, withoutStyles } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('video embed server output', () => {
  const served = ssr(
    html`<helix-headless-video-embed
      label="Sintel"
      poster="/media/sintel-short.jpg"
      provider="youtube"
      video-id="eRsGyueVLvQ"
    ></helix-headless-video-embed>`,
  )

  test('serves the poster and the play control, and nothing from the provider', () => {
    expect(hasPart(served, 'poster')).toBe(true)
    expect(hasPart(served, 'play')).toBe(true)
    expect(hasPart(served, 'player')).toBe(false)
    expect(withoutStyles(served)).not.toContain('<iframe')
    expect(withoutStyles(served)).not.toContain('youtube-nocookie')
  })

  test('names the play control after the video', () => {
    expect(partTag(served, 'play')).toContain('aria-label="Play Sintel"')
  })

  test('the host carries nothing the page did not write', () => {
    expect(hostAttributes(served, 'helix-headless-video-embed').sort()).toEqual([
      'label',
      'poster',
      'provider',
      'video-id',
    ])
  })
})
