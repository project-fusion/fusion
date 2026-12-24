'use client'

import { usePathname } from 'next/navigation'
import { type ReactNode, use } from 'react'
import { BEGAN, wholeLibrary } from './loading'

/**
 * Holds a move to another page until every Helix element is defined.
 *
 * A first visit loads only the families its page draws (`HelixElements`). An
 * element that is not defined yet is hidden, so the next page would arrive
 * with gaps in it. A move is a transition, so while this waits the reader
 * keeps the page they are on, as they do while Next loads the page itself. The
 * library starts loading when they reach for the link, and a reader who has it
 * already waits for nothing.
 *
 * The page a visit begins on never waits: the server drew it. It is kept for
 * the whole visit and not by this component, which is mounted anew on a move
 * between a tool and a page of the site.
 */
export function ElementsReady({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  if (BEGAN !== undefined && pathname !== BEGAN) {
    use(wholeLibrary())
  }
  return children
}
