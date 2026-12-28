import { ElementsReady } from '@/components/helix-elements/elements-ready'
import { HelixElements } from '@/components/helix-elements/helix-elements'
import { PreviewScript } from '@/components/preview-script/preview-script'
import { pageMetadata } from '@/utils/metadata/metadata'
import { floatingTags, listFamilies } from '../../../../content/catalog/catalog'
import { INSIGHTS } from '../../../../content/insights'
import { SandboxWorkbench } from './workbench'

export const metadata = pageMetadata({
  description: 'Edit any Helix example and watch it render, in either syntax.',
  path: '/design/sandbox',
  title: 'Sandbox',
})

/**
 * One sandbox, not one page per example.
 *
 * The example is a query parameter rather than a route segment, so switching
 * examples is a state change instead of a navigation: the pane sizes, the
 * preview theme, and anything typed survive it. It also makes the URL the whole
 * share format.
 */
export default function SandboxPage() {
  const families = listFamilies()
  /* **Built here, on a server, and handed down**, which is the same thing
     `(site)/layout.tsx` does for `SiteNav` and for the same reason: the
     catalog reads the manifest off disk and the insight registry is the whole
     of the writing, so a palette that imported either would pull it into the
     browser to display a list of names. What crosses is the list, and only the
     list: the sources of a family's examples are fetched by the workbench when
     that family is opened, which is what keeps the catalog out of the payload.
   *
     A component row carries the sandbox as its second destination, which is
     what `alternate` on `Option` is for. From inside the sandbox that is the
     one row where the two destinations genuinely differ: Enter goes to the
     reference and the modifier stays here with a different component loaded. */
  return (
    <>
      {/* On the page rather than in `sandbox/layout.tsx`, which is an ancestor
          of `specs/` and would register the library into the one document that
          must not have it. */}
      <HelixElements />
      <PreviewScript />
      {/* The page's name for a screen reader's heading list, which the panes
          alone do not give. Hidden by the same rule as the gallery's count. */}
      <h1 data-hidden-visually>Sandbox</h1>
      <ElementsReady>
        <SandboxWorkbench
          families={families}
          findable={[
            {
              group: 'Components',
              items: families.map((family) => ({
                alternate: `/design/sandbox?family=${family.slug}`,
                alternateLabel: 'Open in the sandbox',
                href: `/design/components/${family.slug}`,
                label: family.label,
              })),
            },
            {
              group: 'Writing',
              items: INSIGHTS.map((insight) => ({
                href: `/insights/${insight.slug}`,
                label: insight.title,
              })),
            },
          ]}
          floating={floatingTags()}
        />
      </ElementsReady>
    </>
  )
}
