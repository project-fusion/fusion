import '@fusion.dev/helix-styles/helix.css'
import '@fusion.dev/helix-gallery/gallery.css'
import './fonts.css'
import './site.css'
import type { Metadata } from 'next'
import { HomeLinks } from '@/components/home-links/home-links'
import { SiteChrome } from '@/components/site-chrome/site-chrome'
import { SiteDocument } from '@/components/site-document/site-document'
import { NotFoundBody } from '@/components/trouble/trouble'

export const metadata: Metadata = {
  description: 'No page has this address.',
  robots: { index: false },
  title: 'Page Not Found · Fusion',
}

/**
 * The 404 for an address that matched no route at all, under the site's own
 * masthead and above its footer.
 *
 * **A whole document of its own**, since Next renders it outside every layout.
 * `app/not-found.tsx` sits above the site's layout, so it had neither, and its
 * client code loads with every page, so the masthead cannot go there.
 */
export default function GlobalNotFound() {
  return (
    <SiteDocument>
      <HomeLinks />
      <SiteChrome>
        <NotFoundBody />
      </SiteChrome>
    </SiteDocument>
  )
}
