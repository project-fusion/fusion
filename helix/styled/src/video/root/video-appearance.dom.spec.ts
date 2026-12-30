import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Player = HTMLElement & { updateComplete: Promise<boolean> }

const player = async (markup = '<helix-video label="A clip" src="/clip.mp4"></helix-video>') => {
  const host = (await mount(markup)) as Player
  await host.updateComplete
  return host
}

/* What the stylesheet does to the picture, which is the half of Video that
   stays on this tier. Everything the element does, the events it relays, the
   keys it answers, the state it writes, is the headless element's and is tested
   there.

   Browser only, because every assertion here is a computed value and happy-dom
   resolves none of them. */
if (hasLayout()) {
  describe('video, as the stylesheet leaves it', () => {
    test('the box is the video"s shape before the video has said what it is', async () => {
      /* A `<video>` is 300 by 150 until its metadata arrives, which is the
         default every replaced element starts at. At 480 wide the box was 150
         tall where the frames wanted 270, and the poster is painted into that
         box: it came out letterboxed and half the height of the video that
         replaced it a moment later. It is also a layout shift, over exactly the
         interval a poster is shown for.

         **Sixteen by nine, and deliberately not `auto 16 / 9`.** `auto` takes
         the element's intrinsic ratio, and a video carrying a poster reports the
         *poster's*, so the box took the still's shape and the clip letterboxed
         inside it. The element
         writes `--video-intrinsic-ratio` from `videoWidth` and `videoHeight` instead,
         which is the only source that is always the video. */
      const host = await player()
      const video = part(host, 'video') as HTMLVideoElement
      expect(getComputedStyle(video).aspectRatio).toBe('16 / 9')

      // And it follows the real one the moment the element knows it.
      ;(host as HTMLElement).style.setProperty('--video-intrinsic-ratio', '4 / 3')
      expect(getComputedStyle(video).aspectRatio).toBe('4 / 3')
    })

    for (const separation of ['', 'separation="filled"', 'separation="plain"']) {
      test(`filling a screen wider than the picture, the controls stay on it ${separation}`, async () => {
        const host = await player(
          `<helix-video label="A clip" ${separation} src="/clip.mp4" style="block-size: 390px; inline-size: 844px"></helix-video>`,
        )
        /* A browser gives the player the screen only on a person's own press, so
           the state it sets then is set here. */
        const filling = host as unknown as { full: boolean; requestUpdate(): void }
        filling.full = true
        filling.requestUpdate()
        await host.updateComplete
        const bottom = host.getBoundingClientRect().bottom
        expect(part(host, 'video')?.getBoundingClientRect().height).toBe(390)
        expect(part(host, 'controls')?.getBoundingClientRect().bottom).toBe(bottom)
      })
    }

    test('and whatever fills it is fitted the same way', async () => {
      // So a poster and a frame cannot disagree, even where a consumer's ratio
      // and their file's do.
      const host = await player()
      expect(getComputedStyle(part(host, 'video') as HTMLElement).objectFit).toBe('contain')
    })

    test('the well is dark in both modes, and so is the ink on the bar', async () => {
      /* `surface-inverse` looks like the token for this and is not: it is
         near-white in dark mode, so the well came out white on a black page and
         took the bar's light ink with it. Media sits in a dark well everywhere
         it has ever been shown. */
      const host = await player()
      const well = getComputedStyle(part(host, 'video') as HTMLElement).backgroundColor
      const ink = getComputedStyle(part(host, 'controls') as HTMLElement).color
      expect(well).not.toBe(ink)
      expect(well).toBe('oklch(0 0 0)')
    })

    /* `::slotted()` never matches the glyph this element draws, and the glyph's
       rule never matches what a page slots, so an icon put in a slot with no
       size of its own arrived at an `<svg>`'s 300 by 150. */
    test('an icon put in a slot is the size and color of the glyph it replaces', async () => {
      /* Both on the page at once: `mount` replaces the body, and a glyph
         measured after the next mount is in a player that left the page. */
      const both = await mount(`<div>
        <helix-video label="A clip" src="/clip.mp4"></helix-video>
        <helix-video label="A clip" src="/clip.mp4">
          <svg slot="play-icon" viewBox="0 0 10 10"><rect height="10" width="10" /></svg>
          <svg slot="start-icon" viewBox="0 0 10 10"><rect height="10" width="10" /></svg>
        </helix-video>
      </div>`)
      const [drawn, own] = [...both.querySelectorAll('helix-video')] as Player[]
      await drawn?.updateComplete
      await own?.updateComplete
      for (const [control, name] of [
        ['play', 'play-icon'],
        ['start', 'start-icon'],
      ] as const) {
        const glyph = (part(drawn as Player, control) as HTMLElement).querySelector(
          'svg',
        ) as SVGElement
        const icon = (own as Player).querySelector(`[slot="${name}"]`) as SVGElement
        const size = (one: Element): string => {
          const box = one.getBoundingClientRect()
          return `${box.width} by ${box.height}`
        }
        expect(size(glyph)).not.toBe('0 by 0')
        expect(size(icon)).toBe(size(glyph))
        expect(getComputedStyle(icon).color).toBe(getComputedStyle(glyph).color)
      }
    })
  })
}
