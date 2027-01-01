import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import hero from '@/components/hero/hero.module.css'
import { Lede } from '@/components/lede/lede'
import { ProductEyebrow } from '@/components/product-eyebrow/product-eyebrow'
import { DOWNLOAD, DRAFT, diskImageOf, RELEASE } from '@/content/hartley/download'
import { PRODUCTS } from '@/content/products/products'
import { pageMetadata } from '@/utils/metadata/metadata'

const product = PRODUCTS.find((entry) => entry.href === '/hartley')

export const metadata: Metadata = {
  ...pageMetadata({
    description: DOWNLOAD.lede,
    path: '/hartley/download',
    title: DOWNLOAD.title,
  }),
  robots: { follow: false, index: false },
}

/**
 * Hartley's download: one button, what it runs on, and the line that accepts
 * the license, which the license itself says is here. It is a draft until
 * `RELEASE` names a release, and until then only `next dev` shows it.
 */
export default function Page() {
  const release = RELEASE ?? (process.env.NODE_ENV === 'development' ? DRAFT : undefined)
  if (!(product && release)) {
    notFound()
  }
  return (
    <section className={`${hero.hero} ${hero.heroTop}`} id="hartley-download">
      <helix-flex
        align-items="center"
        class={hero.heroShell}
        data-shell
        direction="column"
        gap="lg"
      >
        <ProductEyebrow mark="hartley" name={product.name} state={product.state} />
        <h1 className={hero.tDisplay}>{DOWNLOAD.title}</h1>
        <Lede>{DOWNLOAD.lede}</Lede>
        <helix-flex class={hero.heroActions} data-density="lg" direction="column">
          <a data-button="solid" data-button-tone="primary" href={diskImageOf(release.version)}>
            {DOWNLOAD.action}
          </a>
        </helix-flex>
        <p className={hero.heroWorks}>
          Version {release.version}. {DOWNLOAD.needs}
        </p>
        <p className={hero.heroWorks}>
          By downloading Hartley, you say that you are at least 18 and accept{' '}
          <Link data-link href={release.license}>
            its license
          </Link>
          .
        </p>
      </helix-flex>
    </section>
  )
}
