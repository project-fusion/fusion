import { type RefObject, useEffect } from 'react'
import { FACE_SAMPLE, sampleSheet } from '@/utils/faces/faces'

/**
 * Loads a Google face only while one of its options is on screen.
 *
 * **A preview has to load the font, and there are 1,893 of them.** That is the
 * whole problem. The builder's rule for the chosen faces is written beside
 * `fontsHref`: only the ones actually in use, and only while they are in use,
 * because requesting the list up front would fetch five faces to show one. A
 * preview on every option is the same request multiplied by the catalog, and
 * nothing about wanting to see a face justifies downloading two thousand.
 *
 * So the list is the trigger rather than the render. An `IntersectionObserver`
 * over the preview spans reports the handful a reader can actually see, and
 * only those are asked for. Scrolling the whole catalog would eventually load
 * all of it, which is correct: a reader who scrolled past every face has looked
 * at every face.
 *
 * **One stylesheet to a family, from this site.** `app/design/theme/faces`
 * reads it from Google and keeps it, so Google never sees a reader's address.
 * A family to an address is what lets a cache answer the next reader: a batch
 * of twenty is a new address for every scroll.
 *
 * **A timer rather than a `requestAnimationFrame`.** A frame is a rendering
 * hook: a hidden tab renders nothing, so the callback never runs. Measured in a
 * pane reporting `visibilityState: hidden`, `requestAnimationFrame` did not fire
 * at all. On its own that is harmless, a tab nobody is looking at needing no
 * previews, but a family written into `asked` when it is collected rather than
 * when it is sent stays marked for a batch that never went out, and its samples
 * are blank forever once the tab comes back.
 *
 * So the mark goes on the send, and the send runs on a timer, which a hidden
 * tab throttles rather than stops.
 *
 * **One weight, not three.** The chosen faces are asked for 400, 500 and 600
 * because the token layer sets all three; a sample of two letters needs the
 * first one the family has, and asking for the others triples a request whose
 * whole point is to be cheap.
 *
 * **Nothing is unloaded.** A face already fetched is in the browser's cache and
 * removing its stylesheet would only make the next scroll past it fetch again.
 * The `Set` is what stops a family being requested twice in a session.
 *
 * Degrades to nothing. Without the network the observer still fires, the
 * request fails, and every sample stays in the fallback face: the list is a
 * list of names either way, which is what it was before any of this.
 */
export function useFacePreviews(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const host = root.current
    if (!host || typeof IntersectionObserver === 'undefined') {
      return
    }

    const asked = new Set<string>()
    let pending: string[] = []
    let timer: ReturnType<typeof setTimeout> | undefined

    const load = (family: string): void => {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      /* Two letters of the face, written into the stylesheet itself: about 1 kB
         where the whole of Inter at one weight is 95. The face a reader picks is
         asked for whole, by `faceSheet` in the builder, at another address. */
      link.href = sampleSheet(family)
      /* **Ask the browser when each face has actually arrived**, rather than
         assuming the stylesheet landing is the same thing. It is not: the CSS is
         one round trip and the woff2 it names is another, and between them a
         sample renders in the fallback while claiming to be the face. Marking on
         `document.fonts.load` is what lets a skeleton stand down at the moment
         there is something true to show.

         **After the stylesheet, and only on a non-empty result.** Both halves
         are guarding the same race, and it fails in the one direction that
         matters. `document.fonts.load` for a family the document has never heard
         of does not reject: it resolves with an empty array. Called in the same
         tick the `<link>` was appended, before the CSS has been parsed, it would
         resolve empty for every family and mark every sample ready,
         and a skeleton that stands down early is worse than one that never
         appeared, because what replaces it is the fallback wearing another
         family's name.

         Per family rather than on `document.fonts.ready`, which would hold every
         sample behind the slowest face on the page. */
      link.addEventListener('load', () => {
        /* **The sample is passed**, since `document.fonts.load` checks a face
           against `BESbswy` by default, and a face cut to `Ag` holds none of
           those letters: it resolved 0 faces for a font that had loaded. */
        void document.fonts
          .load(`1em "${family}"`, FACE_SAMPLE)
          .then((faces) => {
            if (faces.length === 0) {
              return
            }
            for (const sample of document.querySelectorAll<HTMLElement>(
              `[data-face-request="${CSS.escape(family)}"]`,
            )) {
              sample.dataset.faceReady = ''
            }
          })
          /* A face that will not load keeps its skeleton, which is honest: the
             sample beside it would be the fallback under another name. */
          .catch(() => {})
      })
      document.head.append(link)
    }

    const send = (): void => {
      timer = undefined
      const batch = pending.filter((request) => !asked.has(request))
      pending = []
      if (batch.length === 0) {
        return
      }
      /* Marked here rather than on collection, so a batch that never went out
         does not leave its families believing they have been asked for. */
      for (const request of batch) {
        asked.add(request)
      }
      for (const family of batch) {
        load(family)
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            continue
          }
          const request = (entry.target as HTMLElement).dataset.faceRequest
          observer.unobserve(entry.target)
          if (request === undefined || asked.has(request) || pending.includes(request)) {
            continue
          }
          pending.push(request)
        }
        /* Short, because this is latency a reader sees rather than a budget to
           spend. It exists to gather one delivery of the observer, not to wait
           for more. */
        if (pending.length > 0 && timer === undefined) {
          timer = setTimeout(send, 30)
        }
      },
      /* **Four screens of lookahead, because one is not enough.** The list's own
         viewport is about 220px, and a single screen of warning is outrun by a
         reader scrolling at any speed: rows arrive before their faces do. A
         sample is a round trip away, so the margin covers the scrolling done
         during it. */
      { rootMargin: '900px' },
    )

    for (const sample of host.querySelectorAll<HTMLElement>('[data-face-request]')) {
      observer.observe(sample)
    }
    /* **Samples written later are watched as well.** A face dropdown writes
       its catalog the first time a reader reaches for it, so most samples
       arrive after this effect has run. */
    const added = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) {
            continue
          }
          if (node.matches('[data-face-request]')) {
            observer.observe(node)
          }
          for (const sample of node.querySelectorAll('[data-face-request]')) {
            observer.observe(sample)
          }
        }
      }
    })
    added.observe(host, { childList: true, subtree: true })

    return () => {
      added.disconnect()
      observer.disconnect()
      if (timer !== undefined) {
        clearTimeout(timer)
      }
    }
  }, [root])
}
