import { ProductPage } from '@/components/product-page/product-page'
import { FOLIO_CLOSE, FOLIO_HERO, HOME, PROOFS, START } from '@/content/folio/folio'
import { PRODUCTS } from '@/content/products/products'
import { pageMetadata } from '@/utils/metadata/metadata'

const product = PRODUCTS.find((entry) => entry.href === '/folio')

export const metadata = pageMetadata({
  description: product?.body ?? '',
  path: '/folio',
  title: product?.name ?? 'Fusion Folio',
})

/**
 * Fusion Folio: Home in the app under the words, and a section for each of the
 * three things a reader does in it. Its actions go to folio.fusion.dev.
 */
export default function Page() {
  if (!product) {
    return null
  }
  return (
    <ProductPage
      action={START}
      close={FOLIO_CLOSE}
      folder="folio"
      hero={FOLIO_HERO}
      id="folio"
      proofs={PROOFS}
      proofsTitle="Edit, Publish, and See Every Change"
      secondary={{ href: '/pricing', label: 'See Pricing' }}
      shot={HOME}
      stage={product.stage}
    />
  )
}
