import { ProductPage } from '@/components/product-page/product-page'
import {
  CORTEX_TEAMS_CLAIMS,
  CORTEX_TEAMS_CLAIMS_TITLE,
  CORTEX_TEAMS_CLOSE,
  CORTEX_TEAMS_HERO,
  CORTEX_TEAMS_PAGE,
  CORTEX_TEAMS_SETUP,
  CORTEX_TEAMS_SUMMARY,
  INVITATION,
} from '@/content/cortex-teams/cortex-teams'
import { pageMetadata } from '@/utils/metadata/metadata'

export const metadata = pageMetadata({
  description: CORTEX_TEAMS_SUMMARY,
  path: '/cortex/teams',
  title: CORTEX_TEAMS_PAGE.title,
})

/**
 * Cortex for Teams: what it keeps, how an agent connects to it, and how to ask
 * for it. It carries Cortex's mark, since it is the hosted version of Cortex.
 */
export default function Page() {
  return (
    <ProductPage
      action={INVITATION}
      close={CORTEX_TEAMS_CLOSE}
      folder="cortex-teams"
      hero={CORTEX_TEAMS_HERO}
      id="cortex-teams"
      mark="cortex"
      name={CORTEX_TEAMS_PAGE.title}
      proofs={CORTEX_TEAMS_CLAIMS}
      proofsTitle={CORTEX_TEAMS_CLAIMS_TITLE}
      secondary={{ href: '/cortex/docs/team-memory', label: 'Read the Docs' }}
      setup={CORTEX_TEAMS_SETUP}
      stage="Beta"
    />
  )
}
