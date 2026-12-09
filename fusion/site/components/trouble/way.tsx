'use client'

import Link from 'next/link'
import { type ReactNode, useEffect, useState } from 'react'
import { homeFor } from '@/utils/site/home'

/**
 * One of the 404's ways on. Rendered on the server with the path alone, so
 * the 404 stays a static file; once the page runs, on another name under
 * fusion.dev the link goes to the site's own address instead, since there
 * every path is the 404 again.
 */
export function Way({ children, path }: { children: ReactNode; path: string }) {
  const [home, setHome] = useState('')
  useEffect(() => {
    setHome(homeFor(window.location.hostname))
  }, [])
  return (
    <Link data-link="quiet" href={`${home}${path}`}>
      {children}
    </Link>
  )
}
