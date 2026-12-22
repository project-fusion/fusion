'use client'

import { useEffect } from 'react'
import { homeFor } from '@/utils/site/home'

/** The site's own links, which start at the root of whatever name serves them. */
const OWN = 'a[href^="/"]:not([href^="//"])'

/**
 * Sends the 404's links to the site's own address on another name under
 * fusion.dev, where every path is the 404 again.
 *
 * The 404 is a static file and does not know which name it answers, so the
 * masthead's and the footer's links are changed once it runs. A press is
 * handled too, since `Link` goes to the path it was given and not to the
 * address on the element.
 */
export function HomeLinks() {
  useEffect(() => {
    const home = homeFor(window.location.hostname)
    if (!home) {
      return
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>(OWN)) {
      link.href = `${home}${link.getAttribute('href')}`
    }
    const press = (event: MouseEvent): void => {
      const link = event
        .composedPath()
        .find((one): one is HTMLAnchorElement => one instanceof HTMLAnchorElement)
      if (!link?.href.startsWith(home)) {
        return
      }
      /* Before React's own handler, which would follow the path here. A press
         with a modifier is the browser's, and follows the changed address. */
      event.stopPropagation()
    }
    window.addEventListener('click', press, { capture: true })
    return () => window.removeEventListener('click', press, { capture: true })
  }, [])
  return null
}
