'use client'

import { lazy, Suspense } from 'react'

const Art = lazy(() =>
  import('@fusion.dev/helix-gallery').then((gallery) => ({ default: gallery.ComponentArt })),
)

/**
 * A family's drawing, in the page's HTML once.
 *
 * **Lazy, so the drawing is not sent twice.** Rendered by the page, all 150
 * drawings were in the HTML and then again in the data React hydrates from,
 * which was 884 KB of a 1.4 MB page. The server draws a lazy component into the
 * HTML as it draws any other. The browser shows that drawing at once and takes
 * the code from a script it caches. A reader who arrives by a link inside the
 * site waits for the script, and the frame below holds each drawing's room.
 */
export function FamilyArt({ slug }: { slug: string }) {
  return (
    <Suspense
      fallback={
        <svg aria-hidden="true" className="componentArt" slot="media" viewBox="0 0 320 200"></svg>
      }
    >
      <Art slug={slug} />
    </Suspense>
  )
}
