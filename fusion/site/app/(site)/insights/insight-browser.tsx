'use client'

import type { HelixInput } from '@fusion.dev/helix'
import { Fragment, type ReactNode, useMemo, useRef } from 'react'
import { ArrivingFilter } from '@/components/arriving-filter/arriving-filter'
import { FilterBar, filterBar } from '@/components/filter-bar/filter-bar'
import { GridBand } from '@/components/grid-band/grid-band'
import { PageHero, pageHero } from '@/components/page-hero/page-hero'
import { useAddressChoices } from '@/hooks/use-address-choices/use-address-choices'
import { useSearchKey } from '@/hooks/use-search-key/use-search-key'
import type { Insight } from '../../../content/insights'
import styles from './insight-browser.module.css'
import page from './page.module.css'
import { SORTS } from './sorts'

/**
 * One post, reduced to what searching and filtering need.
 *
 * This is `Insight` itself rather than a narrowing of it, unlike the Helix
 * gallery's `BrowsableFamily`: the registry is already metadata-only and the
 * prose lives in `bodies.tsx`, which nothing here imports. There is nothing
 * left to strip.
 */
export type BrowsableInsight = Insight

const ALL = 'all'

const titleCase = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

/**
 * The Insights hero, its filter bar, and the grid under both.
 *
 * Filtering hides cards, which CSS can do without touching the DOM, so the
 * order a keyboard walks and the order a reader sees stay the same thing.
 * Sorting moves the cards themselves, for the same reason.
 *
 * **The cards arrive already rendered on the server**, and stay in the page
 * whatever is filtered. The filter writes a stylesheet naming
 * the slugs that did not match, which the grid's own `data-slug` attributes
 * answer. Slugs are checked against `[a-z0-9-]` before they reach that
 * stylesheet: nothing here is reader-supplied today, since they come from the
 * registry, but a value interpolated into CSS is a value interpolated into CSS.
 */
export function InsightBrowser({
  cards,
  index,
}: {
  /** Each post's card, rendered on the server, by slug. */
  cards: Record<string, ReactNode>
  index: BrowsableInsight[]
}) {
  const [{ kind, q: query, sort, topic }, choose] = useAddressChoices({
    kind: ALL,
    q: '',
    sort: 'newest',
    topic: ALL,
  })
  /* A ref so the `/` shortcut can reach the field. */
  const searchField = useRef<HelixInput>(null)
  const focusSearch = useSearchKey(searchField)

  /* No focus on arrival, as on the component gallery: the owner's call of
     December 13, 2026. */
  /* Read off the posts, not declared beside them. A closed list would go stale
     against the registry the first time a post takes a topic nothing else has,
     and the select would offer a filter that matches nothing. */
  const topics = useMemo(
    () => [...new Set(index.map((insight) => insight.topic))].filter(Boolean).sort(),
    [index],
  )

  const kinds = useMemo(
    () => [...new Set(index.map((insight) => insight.kind))].filter(Boolean).sort(),
    [index],
  )

  /* **Sorted in the document and not with `order`**, which moves only the paint:
     focus and the reading order would keep walking the old one. The cards are
     keyed, so React moves the elements it has. */
  const ordered = useMemo(
    () => [...index].sort(SORTS[Object.hasOwn(SORTS, sort) ? sort : 'newest']),
    [index, sort],
  )

  const { hidden, shown } = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matched = index.filter((insight) => {
      if (topic !== ALL && insight.topic !== topic) {
        return false
      }
      if (kind !== ALL && insight.kind !== kind) {
        return false
      }
      if (!needle) {
        return true
      }
      return [insight.title, insight.summary, insight.topic, insight.kind]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
    const keep = new Set(matched.map((insight) => insight.slug))
    return {
      hidden: index.map((insight) => insight.slug).filter((slug) => !keep.has(slug)),
      shown: matched.length,
    }
  }, [index, kind, query, topic])

  return (
    <>
      <ArrivingFilter />
      <PageHero
        backdrop={
          <>
            {/* Rays, on the reading that light being cast is what an insight looks
                like, and so that the two galleries do not read as one page twice.
                Absolute against the hero, which
                already isolates and positions itself for the lattice pseudo-element,
                so the light stays inside the band and `.pageHeroInner` keeps its
                raised layer above it. No `interactive`, so it never takes the hit
                test off the search field. */}
            <helix-aura
              bloom={0.62}
              class={styles.insightsAura}
              gain={1.15}
              pattern="rays"
              scale={0.45}
              speed={0.5}
            ></helix-aura>
          </>
        }
        className={styles.insightsHero}
      >
        <helix-flex align-items="center" data-density="sm" direction="column" gap="sm">
          <helix-text as="h1" data-page-title>
            Insights
          </helix-text>
          <helix-text as="p" className={pageHero.pageHeroLede}>
            The arguments behind what we build, written where they can be checked.
          </helix-text>
        </helix-flex>
        <helix-input
          className={pageHero.heroSearch}
          data-chrome-control
          label="Search insights"
          onInput={(event) => {
            choose('q', event.currentTarget.value)
          }}
          placeholder={`Search ${index.length} posts…`}
          ref={searchField}
          type="search"
          value={query}
        >
          <span className={pageHero.keysOnly} slot="end">
            <helix-kbd keys="/" onhelix-shortcut={focusSearch} within="document"></helix-kbd>
          </span>
          <helix-icon name="magnifying-glass" slot="start"></helix-icon>
        </helix-input>
      </PageHero>

      <FilterBar>
        <helix-flex className={filterBar.filterGroup} gap="sm" wrap>
          <helix-select
            className={filterBar.filterControl}
            data-chrome-control
            label="Topic"
            onChange={(event) => {
              choose('topic', event.currentTarget.value)
            }}
            value={topic}
          >
            <helix-icon name="funnel-simple" slot="start"></helix-icon>
            <helix-icon name="caret-down" slot="indicator"></helix-icon>
            <helix-option value={ALL}>All topics</helix-option>
            {topics.map((name) => (
              <helix-option key={name} value={name}>
                {name}
              </helix-option>
            ))}
          </helix-select>
          {kinds.length > 1 && (
            <helix-select
              className={filterBar.filterControl}
              data-chrome-control
              label="Kind"
              onChange={(event) => {
                choose('kind', event.currentTarget.value)
              }}
              value={kind}
            >
              <helix-icon name="funnel-simple" slot="start"></helix-icon>
              <helix-icon name="caret-down" slot="indicator"></helix-icon>
              <helix-option value={ALL}>All kinds</helix-option>
              {kinds.map((name) => (
                <helix-option key={name} value={name}>
                  {name}
                </helix-option>
              ))}
            </helix-select>
          )}
        </helix-flex>
        <helix-flex
          align-items="center"
          className={`${filterBar.filterSort} ${styles.sort}`}
          data-order={order}
          gap="sm"
        >
          {/* The count is announced and not shown. Filtering is a change
                nothing else reports, so a reader who cannot see the grid shrink
                needs to be told; a reader who can see it is being told twice. */}
          <helix-text aria-live="polite" data-hidden-visually>
            {shown} of {index.length} posts
          </helix-text>
          <helix-select
            className={filterBar.filterControl}
            data-chrome-control
            label="Sort"
            onChange={(event) => choose('sort', event.currentTarget.value)}
            value={sort}
          >
            {/* A different mark from the filters', because it does a different
                  thing: a funnel takes rows away, and this only changes the
                  order they are in. */}
            <helix-icon name="arrows-out-line-vertical" slot="start"></helix-icon>
            <helix-icon name="caret-down" slot="indicator"></helix-icon>
            {Object.keys(SORTS).map((name) => (
              <helix-option key={name} value={name}>
                {titleCase(name)}
              </helix-option>
            ))}
          </helix-select>
        </helix-flex>
      </FilterBar>

      {hidden.length > 0 && (
        <style>
          {hidden
            .filter((slug) => /^[a-z0-9-]+$/.test(slug))
            .map((slug) => `[data-filtered-grid] [data-slug="${slug}"]{display:none}`)
            .join('')}
        </style>
      )}

      <GridBand>
        {shown === 0 ? (
          <helix-empty>
            <helix-text as="h2" slot="heading">
              Nothing Matches
            </helix-text>
            Try a shorter word, or clear the topic filter.
          </helix-empty>
        ) : null}
        <helix-grid className={page.insightGrid} columns={4} gap="xl">
          {ordered.map((insight) => (
            <Fragment key={insight.slug}>{cards[insight.slug]}</Fragment>
          ))}
        </helix-grid>
      </GridBand>
    </>
  )
}
