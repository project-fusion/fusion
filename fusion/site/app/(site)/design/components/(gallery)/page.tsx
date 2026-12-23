import { ComponentArtDefs } from '@fusion.dev/helix-gallery'
import { PRODUCTS } from '@/content/products/products'
import { findVertical, stageAppearance } from '@/content/verticals/verticals'
import { pageMetadata } from '@/utils/metadata/metadata'
import { getFamilies } from '../../../../../content/catalog/catalog'
import { ComponentBrowser } from './component-browser'

const vertical = findVertical('/helix')
const product = PRODUCTS.find((entry) => entry.href === '/helix')

/* `Components`, because this is the index and not the product page. `/helix`
   is the product page; `/design/components` is the URL a reader guesses for the
   list, so it needs an index of its own above the `[family]` segment.
 */
export const metadata = pageMetadata({
  description:
    'Every family Helix ships, with its status, its category and the tier it is documented at.',
  path: '/design/components',
  title: 'Components',
})

/**
 * The gallery, built once and served from the cache.
 *
 * Searching, filtering, and sorting are the browser's, read from the address by
 * `ComponentBrowser`, so this reads no request.
 */
export default function Page() {
  if (!vertical) {
    return null
  }

  const families = [...getFamilies()].sort((a, b) => a.label.localeCompare(b.label))

  const index = families.map((family) => ({
    aliases: family.aliases,
    category: family.category,
    label: family.label,
    since: family.since,
    slug: family.slug,
    status: family.status,
    summary: family.summary,
  }))

  return (
    <>
      <ComponentArtDefs />
      <ComponentBrowser
        eyebrow={product?.name ?? vertical.name}
        index={index}
        /* The hero's own copy, not the vertical's.
         *
         * `vertical.name` and `vertical.summary` are shared data: the masthead,
         * the landing page and the metadata title all read them, so repurposing
         * either to say something about Helix would change four places to fix
         * one. The eyebrow names the vertical, and the heading and the line under
         * it are this page's, written for the front of a gallery. */
        lede="The DNA every Fusion interface is built from, and yours to build on."
        stage={vertical.stage}
        stageTone={stageAppearance(vertical.stage)}
        title="Components"
      />
    </>
  )
}
