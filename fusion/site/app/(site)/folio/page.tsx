import { ProductPage } from '@/components/product-page/product-page'
import { FOLIO_CLOSE, FOLIO_HELP, FOLIO_HERO, HOME, PROOFS, START } from '@/content/folio/folio'
import { PRODUCTS } from '@/content/products/products'
import { pageMetadata } from '@/utils/metadata/metadata'

const product = PRODUCTS.find((entry) => entry.href === '/folio')

export const metadata = pageMetadata({
  description: product?.body ?? '',
  image: false,
  path: '/folio',
  title: product?.name ?? 'Folio',
})

/**
 * Folio: what a reader does in it, and its actions to app.fusion.dev.
 * Its pictures wait for a demo workspace the preview robot can open.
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
      mark="folio"
      more={FOLIO_HELP}
      name={product.name}
      proofs={PROOFS}
      proofsTitle="Edit, Then Publish When It Is Ready"
      secondary={{ href: '/pricing', label: 'See Pricing' }}
      shot={HOME}
      stage={product.state}
    />
  )
}
