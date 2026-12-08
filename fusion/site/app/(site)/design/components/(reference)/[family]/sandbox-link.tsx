'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { useAddressTier, withAddressTier } from '@/hooks/use-address-tier/use-address-tier'

/**
 * A link to one example in the sandbox, carrying the tier the address named.
 *
 * A reader on the base reference who opens the sandbox was looking at the
 * headless API, and the sandbox reads its own tier from the preference this
 * page overrode, so the tier travels with the link.
 */
export function SandboxLink({ children, href }: { children: ReactNode; href: string }) {
  const tier = useAddressTier()
  return (
    <Link data-link="quiet" href={withAddressTier(href, tier)}>
      {children}
    </Link>
  )
}
