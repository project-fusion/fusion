import type { ReactNode } from 'react'
import { CardEdgeWatch } from '@/components/card-edge-watch/card-edge-watch'
import { HashTarget } from '@/components/hash-target/hash-target'
import { ElementsReady } from '@/components/helix-elements/elements-ready'
import { HelixElements } from '@/components/helix-elements/helix-elements'
import { SiteFooter } from '@/components/site-footer/site-footer'
import { SiteNav } from '@/components/site-nav/site-nav'
import { type RouteKind, routes } from '@/content/routes/routes'

/** The registry's routes of one kind, as palette items. */
const findable = (kind: RouteKind) =>
  routes()
    .filter((route) => route.kind === kind)
    .map((route) => ({ description: route.description, href: route.path, label: route.title }))

/**
 * The pages of Folio's docs, as palette items: the palette itself holds the first one. Each answers to the words of its description
 * too: the page on inviting a team is titled "Inviting", and a reader types
 * "invite", or "domain" for the page on a site's address.
 */
const folioDocs = () =>
  routes()
    .filter((route) => route.path.startsWith('/folio/docs/'))
    .map((route) => ({
      description: route.description,
      href: route.path,
      label: route.title,
      words: `${route.title} ${route.description}`,
    }))

/**
 * Header, content column, and footer: everything except the tools.
 *
 * **A component rather than the layout itself**, because two layouts draw it:
 * the site's, and the loading stand-ins', which tell the masthead which page
 * each one stands in for.
 */
export function SiteChrome({
  children,
  path,
}: {
  children: ReactNode
  /** The page the masthead marks current, where it is not the address. */
  path?: string | undefined
}) {
  return (
    <>
      {/* First in the page, so the first press of Tab offers the way past the header. */}
      <helix-skip-link href="#main">Skip to Content</helix-skip-link>
      {/* Registered here rather than in the root layout, which is an ancestor of
          the spec runner and cannot register anything without giving that page
          two copies of the library. */}
      <HelixElements />
      <HashTarget />
      <CardEdgeWatch />
      {/*
       * *Built here, on the server, and handed down.** The registry reads the
       *           manifest off disk and holds the whole of the writing: it belongs to a
       *           server component, and a palette that imported it would pull the
       *           manifest into the client bundle to display a list of names. What
       *           crosses is the list.
       *
       * *`Route.description` is the caption**, which is what its own comment
       *           says it is for: `llms.txt` *and a search result*. Matching is still on
       *           the title, so what somebody types is measured against the name rather
       *           than against prose about it, but for Folio's docs.
       */}
      <SiteNav
        findable={[
          { group: 'Components', items: findable('component') },
          { group: 'Documentation', items: findable('doc') },
          { group: 'Writing', items: findable('insight') },
          { group: 'Folio Docs', items: folioDocs() },
        ]}
        path={path}
      />
      <main id="main" style={{ viewTransitionName: 'site-content' }}>
        <ElementsReady>{children}</ElementsReady>
      </main>

      <SiteFooter />
    </>
  )
}
