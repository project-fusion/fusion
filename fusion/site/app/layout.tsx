import '@fusion.dev/helix-styles/helix.css'
import '@fusion.dev/helix-gallery/gallery.css'
import './fonts.css'
import './site.css'
/* **The dead ends' sheet, loaded with the page.** Imported only by the error
   and not-found files, it was preloaded on every page and used on none, and
   Chrome warned "preloaded using link preload but not used" on 13 of 14 pages.
   Loaded here it is one of the page's own stylesheets, about 80 lines. */
import '@/components/trouble/trouble.module.css'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { SiteDocument } from '@/components/site-document/site-document'
import { siteUrl } from '@/utils/metadata/metadata'
import { SITE } from '@/utils/site/site'

const DESCRIPTION =
  'Fusion Development Group builds Helix and Cortex, two systems you build your own products on. Helix has the components, charts, maps, and graphs for your interface. Cortex records what your AI systems know and where each fact came from. We also build products with them for clients.'

/**
 * The defaults every page inherits, and the base every relative URL resolves on.
 */
export const metadata: Metadata = {
  description: DESCRIPTION,
  metadataBase: siteUrl,
  /* **The commit this build came from**, for checking which one fusion.dev
     serves: `<meta name="fusion-commit">` in any page's source. Vercel sets
     the variable on every build; a local build has none, and writes nothing. */
  ...(process.env.VERCEL_GIT_COMMIT_SHA
    ? { other: { 'fusion-commit': process.env.VERCEL_GIT_COMMIT_SHA } }
    : {}),
  openGraph: {
    description: DESCRIPTION,
    siteName: 'Fusion',
    title: 'Fusion Development Group',
    type: 'website',
    url: SITE,
  },
  title: {
    default: 'Fusion Development Group',
    template: '%s · Fusion',
  },
  twitter: {
    card: 'summary_large_image',
    description: DESCRIPTION,
    title: 'Fusion Development Group',
  },
}

/**
 * Carries the token layers, the brand faces, and element registration.
 *
 * No chrome. The site and its tools want different frames: pages want a header
 * and a centered column, and a tool wants the whole viewport. Putting either
 * here would force the other to undo it, which is what route groups are for.
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return <SiteDocument>{children}</SiteDocument>
}
