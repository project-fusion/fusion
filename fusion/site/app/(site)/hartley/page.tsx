import { ApprovalDemo } from '@/components/approval-demo/approval-demo'
import { ProductPage } from '@/components/product-page/product-page'
import { ALPHA, HARTLEY_DOES, HARTLEY_HERO, JOIN, PROOFS } from '@/content/hartley/hartley'
import { PRODUCTS } from '@/content/products/products'
import { pageMetadata } from '@/utils/metadata/metadata'

const product = PRODUCTS.find((entry) => entry.href === '/hartley')

export const metadata = pageMetadata({
  description: product?.body ?? '',
  image: false,
  path: '/hartley',
  title: product?.name ?? 'Hartley',
})

/**
 * Hartley: a session under the words that waits for the visitor's answer, and a section for each of
 * its three claims. "Join the alpha" writes to us until signed builds exist,
 * since there is nothing to download yet.
 */
export default function Page() {
  if (!product) {
    return null
  }
  return (
    <ProductPage
      action={{ href: JOIN, label: 'Join the Alpha' }}
      close={ALPHA}
      demo={<ApprovalDemo />}
      folder="hartley"
      hero={HARTLEY_HERO}
      id="hartley"
      mark="hartley"
      name={product.name}
      proofs={PROOFS}
      proofsLede={HARTLEY_DOES}
      proofsTitle="Any Model, a Record, and Your Approval"
      secondary={{ href: '#models', label: 'See What Hartley Does' }}
      stage={product.state}
    />
  )
}
