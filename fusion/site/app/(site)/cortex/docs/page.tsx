import { sections } from '@fusion.dev/cortex-docs'
import { DocsIndex } from '@/components/docs-index/docs-index'
import { pageMetadata } from '@/utils/metadata/metadata'

export const metadata = pageMetadata({
  description: 'Install Cortex, record notes, and trace each answer to where it came from.',
  path: '/cortex/docs',
  title: 'Cortex docs',
})

/** Every page of `@fusion.dev/cortex-docs`, by section. */
export default function CortexDocsIndex() {
  return (
    <DocsIndex
      lede="Install the command, record your notes, and trace each answer to the notes it came from."
      product="Cortex"
      sections={sections().map((section) => ({
        pages: section.pages.map(({ description, slug, title }) => ({
          description,
          href: `/cortex/docs/${slug}`,
          title,
        })),
        title: section.section,
      }))}
    />
  )
}
