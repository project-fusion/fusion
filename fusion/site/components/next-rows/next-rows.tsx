import Link from 'next/link'
import type { ReactNode } from 'react'
import styles from './next-rows.module.css'

/** One place to go on to, as a row that is a link from edge to edge. */
export function NextRow({ children, href }: { children: ReactNode; href: string }) {
  return (
    <Link className={styles.row} href={href}>
      <helix-flex align-items="center" class={styles.inner} gap="md" justify-content="between">
        <helix-flex direction="column" gap="2xs">
          {children}
        </helix-flex>
        <helix-icon name="arrow-right"></helix-icon>
      </helix-flex>
    </Link>
  )
}

/** A page a document leads on to: its address, its name, and what is there. */
export type NextPage = { body: string; href: string; name: string }

/**
 * The end of a document that belongs to no set: the pages it leads on to, so
 * its last line is not followed by the footer.
 */
export function NextPages({ pages }: { pages: readonly NextPage[] }) {
  return (
    <>
      <helix-divider></helix-divider>
      <helix-text as="h2" scale="title">
        Next
      </helix-text>
      <helix-flex direction="column" gap="2xs">
        {pages.map((page) => (
          <NextRow href={page.href} key={page.href}>
            <helix-text scale="title">{page.name}</helix-text>
            <helix-text data-measure emphasis="muted" scale="caption">
              {page.body}
            </helix-text>
          </NextRow>
        ))}
      </helix-flex>
    </>
  )
}
