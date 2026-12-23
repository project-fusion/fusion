import { InsightCard } from '@/components/insight-card/insight-card'
import { pageMetadata } from '@/utils/metadata/metadata'
import { INSIGHTS } from '../../../content/insights'
import { InsightBrowser } from './insight-browser'

export const metadata = pageMetadata({
  description: 'The arguments behind what we build, written where they can be checked.',
  path: '/insights',
  title: 'Insights',
})

/**
 * Insights: a hero, a filter bar, and a grid of posts.
 *
 * Built once and served from the cache. The search, the filters, and the sort
 * are the browser's, read from the address by `InsightBrowser`.
 */
export default function Page() {
  const cards = Object.fromEntries(
    INSIGHTS.map((insight) => [
      insight.slug,
      <InsightCard insight={insight} key={insight.slug} slug />,
    ]),
  )
  return <InsightBrowser cards={cards} index={INSIGHTS} />
}
