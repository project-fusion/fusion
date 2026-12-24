'use client'

import { useEffect, useState } from 'react'
import { savesData } from '@/utils/save-data/save-data'
import { loadHeader, loadUndefined, wholeLibrary } from './loading'
import { whenPreviewsDrawn } from './previews-drawn'
import { whenIdle } from './when-idle'

/*
 * The one route that must not have the library, and why it cannot say so itself.
 *
 * The spec runner imports a bundle per family from `public/specs`, and each of
 * those carries the family it tests: it has to, because
 * `run-browser-specs.mjs` runs the same bundles against a blank page in CI,
 * where nothing else registers anything. In the sandbox's iframe that is a
 * second registration of tags this component has already made, and the library
 * warns about it by name, once per tag, saying the page holds two copies of
 * Helix. It does, and this is the copy that should not be there:
 * `spec-frame.tsx` says in as many words that it imports no components, "because
 * loading every component would be loading 92 families to test one". A root
 * layout is above that intent and overrides it, since a child route cannot
 * un-render a parent's component.
 *
 * **Kept out of the spec runner by not being rendered there**, which replaced a
 * `window.location.pathname` test in this file. The sniff worked and put a route
 * into a component that has no other reason to know about routes; the structural
 * fix was read as needing a root layout per route group, and it did not. This
 * returns `null` and is a leaf, so where it renders is the whole of the
 * decision: `(site)`'s layout, the theme builder's layout, and the sandbox
 * *page* rather than the sandbox layout, which is an ancestor of `specs/`.
 * `fusion x spec`'s `isolated` fails if the specs document ever registers the
 * library again, whichever way it is kept out.
 */

/**
 * Gives dictation an engine for browsers whose own recognizer cannot listen,
 * Brave and Firefox among them. The browser's recognizer listens first, and
 * Moonshine, on the device, where it fails. The preview's examples listen
 * through the same engine. Moonshine's model downloads on the first press
 * that needs it, and never in a browser whose recognizer works. The worker is
 * served from `public/helix-speech`, which `speech-copy` writes.
 */
const listenWhereTheBrowserCannot = async (): Promise<void> => {
  const [{ browserSpeech, registerSpeechEngine }, { fallbackSpeech, moonshineSpeech }] =
    await Promise.all([import('@fusion.dev/helix-core'), import('@fusion.dev/helix-speech')])
  registerSpeechEngine(fallbackSpeech(browserSpeech, moonshineSpeech({ worker: '/helix-speech/' })))
}

/**
 * The header's families, which load before the page's: the bar at rest, then
 * what its Menu and Search open, so that a press works as soon as it is seen.
 */
const HEADER = [
  'skip-link',
  'app-header',
  'flex',
  'text',
  'navigation',
  'megamenu',
  'button',
  'icon-button',
  'icon',
  'tooltip',
  'kbd',
  'drawer',
  'command',
  'option',
  'tag',
]

/** The path a link in the event's way leads to, on this site and not this page. */
const pathAhead = (event: Event): string | undefined => {
  for (const node of event.composedPath()) {
    if (node instanceof HTMLAnchorElement && node.href) {
      const { origin, pathname } = new URL(node.href)
      return origin === location.origin && pathname !== location.pathname ? pathname : undefined
    }
  }
  return undefined
}

/**
 * Registers the Helix elements a page draws, and the dictation engine, after
 * React has hydrated.
 *
 * **A page loads the families it draws, and no others.** The whole library is
 * 619 KB compressed, about half of a first visit, and a page draws 20 to 50 of
 * its 150 families. Measured on fusion.dev on December 23, 2026, as a phone on
 * a slow line, with each page's own families in the library's place: 328 to
 * 485 KB less on each of ten pages. Which families those are is read from the
 * page, so there is no list to keep. A tag that appears later, such as in a
 * menu that opens, brings its family then.
 *
 * **The rest of the library loads once the page is drawn and idle**, so the
 * first move to another page seldom waits for it. A reader who reaches for a
 * link sooner, by pointing at, pressing, or focusing one, starts it at once.
 * With data saving on, only that starts it. `ElementsReady` holds the move
 * until it is in, so every element of the next page is defined as it is drawn.
 *
 * **A page with previews waits for them all first**: the sandbox, the theme
 * builder, and each component's page. A preview draws in a frame that loads a
 * Helix of its own, so the rest would share the line with what the reader is
 * waiting for. On a phone at 1.6 Mbit/s and a quarter of the CPU, measured on
 * December 23, 2026, the theme builder drew its preview at 17.0 seconds with
 * the rest loading beside it, and at 14.1 with the library in before it.
 *
 * **The effect buys load order, not hydration safety.** The definitions leave
 * the critical path and arrive after the page does, measured at 169ms against a
 * load event at 136. The window where a tag is unknown is what
 * `@fusion.dev/helix-styles/helix.css` covers, hiding `:not(:defined)` by visibility
 * so the page does not reflow when the definitions land.
 */
export function HelixElements(): null {
  const [, setRegistered] = useState(false)

  useEffect(() => {
    let live = true
    /* **The bar's families first, then the page's.** `helix.css` hides a tag
       until its definition loads, and a hidden link takes no focus, so until
       then the bar can neither be seen nor used: a key pressed on the Helix
       product 300 ms into a cold load did nothing. With the whole library in
       one import the megamenu was defined 348 to 366 ms into a cold load of the
       home page and about 1,300 ms at a quarter of the CPU, measured on October
       25, 2026. With the bar's own families asked for first, 168 to 235 ms and
       815 ms.

       **The page's families wait until the header's are in.** Asked for at the
       same time, they shared a slow line, and the header came last with them.
       On a phone at 1.6 Mbit/s and a quarter of the CPU, measured on December
       24, 2026, the home page had no logo, Search, or Menu until 8.0 seconds,
       and has them at 4.5 with this order. The last element is drawn at 8.4
       either way. At 9 Mbit/s the header comes at 1.9 seconds in place of 3.0,
       and the last element about 0.4 later.

       **Flex and Text are the bar's too**, being the wordmark's row and its
       name. Left to the library, the bar showed about 200ms with the mark and
       no name, 66 wide where the lockup is 99, and the sections stood 122
       pixels left of center until the name arrived and moved them. */
    const header = loadHeader(HEADER)
    const elements = header.then(loadUndefined)
    /* **A mark on the document once the elements are in and drawn**, for an
       entrance that has to wait for them. The first frame after the
       definitions styles and lays out every element that just upgraded: 200ms
       on a cold load and about 900ms at a quarter of the CPU, measured on
       fusion.dev on October 22, 2026. An animation running through that frame
       holds and then jumps ahead, which is how the landing page's hero
       stuttered in. Set when the imports have settled, even where one failed,
       so nothing waits on it forever, and two frames later. The first
       callback runs before that frame is drawn and the second after it, so an
       animation started by the mark begins after the expensive frame. A tab
       opened in the background draws no frames, so its hero rises once the
       tab is shown. Kept on the document across navigations, as the elements
       are. */
    void elements.then(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          document.documentElement.dataset.helixElements = ''
        })
      })
    })
    void Promise.all([elements, listenWhereTheBrowserCannot()]).then(() => {
      if (live) {
        setRegistered(true)
      }
    })
    /* Tags that appear after this. One look a frame, however many arrive. A
       look already due is left to come: on a page that changes in every frame,
       putting it off again would mean that it never came. It waits for the
       header too, since the page changes as soon as React has it. */
    let look = 0
    const watch = new MutationObserver(() => {
      look ||= requestAnimationFrame(() => {
        look = 0
        void header.then(loadUndefined)
      })
    })
    watch.observe(document.body, { childList: true, subtree: true })
    let stopLooking: (() => void) | undefined
    let callOff: (() => void) | undefined
    void elements.then(() => {
      if (live && !savesData()) {
        stopLooking = whenPreviewsDrawn(() => {
          callOff = whenIdle(() => void wholeLibrary())
        }, true)
      }
    })
    const reach = (event: Event) => {
      if (pathAhead(event)) {
        void wholeLibrary()
      }
    }
    const reaches = ['pointerover', 'pointerdown', 'focusin'] as const
    for (const name of reaches) {
      document.addEventListener(name, reach, { passive: true })
    }
    return () => {
      live = false
      stopLooking?.()
      callOff?.()
      cancelAnimationFrame(look)
      watch.disconnect()
      for (const name of reaches) {
        document.removeEventListener(name, reach)
      }
    }
  }, [])

  return null
}
