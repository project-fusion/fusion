'use client'

import type { HelixInput } from '@fusion.dev/helix'
import Link from 'next/link'
import { useMemo, useRef } from 'react'
import { ArrivingFilter } from '@/components/arriving-filter/arriving-filter'
import { plainText } from '@/components/code-text/code-text'
import { FilterBar, filterBar } from '@/components/filter-bar/filter-bar'
import { GridBand } from '@/components/grid-band/grid-band'
import { HeroField } from '@/components/hero-field/hero-field'
import { PageHero, pageHero } from '@/components/page-hero/page-hero'
import type { stageAppearance } from '@/content/verticals/verticals'
import { useAddressChoices } from '@/hooks/use-address-choices/use-address-choices'
import { useSearchKey } from '@/hooks/use-search-key/use-search-key'
import { FamilyCard } from './family-card'
import styles from './gallery.module.css'
import { SORTS } from './sorts'

/**
 * One family, reduced to what searching and filtering need.
 *
 * Deliberately not the `Family` the catalog returns. That carries every
 * element, attribute and example the manifest knows about, and all of it would
 * cross into the client bundle to answer a question about a name.
 */
export interface BrowsableFamily {
  aliases: string[]
  category: string
  label: string
  since: string
  slug: string
  status: string
  summary: string
}

const ALL = 'all'

const titleCase = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

/**
 * The gallery's hero, its filter bar, and the grid under both.
 *
 * Slugs are checked against `[a-z0-9-]` before they reach that stylesheet.
 * Nothing here is reader-supplied today, since they come from the manifest, but
 * a value interpolated into CSS is a value interpolated into CSS.
 */
export function ComponentBrowser({
  eyebrow,
  index,
  lede,
  stage,
  stageTone,
  title,
}: {
  /** The vertical's own name, worn as the eyebrow over the product's. */
  eyebrow: string
  index: BrowsableFamily[]
  lede: string
  stage: string
  /* The return of `stageAppearance`, which is a union rather than a string:
     typing it as one puts the widening on this side of the boundary, where the
     value is already known, instead of casting at the tag. */
  stageTone: ReturnType<typeof stageAppearance>
  title: string
}) {
  const [{ category, q: query, sort, status }, choose] = useAddressChoices({
    category: ALL,
    q: '',
    sort: 'name',
    status: ALL,
  })

  /* The categories present, read off the families exactly as the statuses are.
     A closed list lives in `metadata.ts`, which is where the vocabulary is
     checked; repeating it here would be a second copy to keep in step. */
  const categories = useMemo(
    () => [...new Set(index.map((family) => family.category))].filter(Boolean).sort(),
    [index],
  )

  /* Read off the families for the same reason: the vocabulary lives in
     `metadata.ts` (`deprecated`, `experimental`, `stable`), and a list written
     here can name a status no component may take. While one status covers the
     library this comes back with a single entry and the select is not rendered
     at all. */
  const statuses = useMemo(
    () => [...new Set(index.map((family) => family.status))].filter(Boolean).sort(),
    [index],
  )

  // A ref, so the `/` shortcut can reach the field.
  const search = useRef<HelixInput>(null)
  const focusSearch = useSearchKey(search)

  /* **No focus on arrival**, the owner's call of December 13, 2026. Focusing
     the search on load scrolled a phone to it, drew a focus ring on every
     visit, and took a screen reader past the heading that says what the page
     is. The `/` beside the field reaches it from anywhere. */

  /* **Sorted in the document and not with `order`**, which moves only the paint:
     focus and the reading order would keep walking the old one. The cards are
     keyed, so React moves the elements it has. */
  const ordered = useMemo(
    () => [...index].sort(SORTS[Object.hasOwn(SORTS, sort) ? sort : 'name']),
    [index, sort],
  )

  const { hidden, shown } = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matched = index.filter((family) => {
      if (category !== ALL && family.category !== category) {
        return false
      }
      if (status !== ALL && family.status !== status) {
        return false
      }
      if (!needle) {
        return true
      }
      /* Aliases are in the haystack because they are the whole reason the
         manifest carries them: someone looking for "dropdown" wants Select. */
      return [family.label, plainText(family.summary), family.slug, ...family.aliases]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
    const keep = new Set(matched.map((family) => family.slug))
    return {
      hidden: index.map((f) => f.slug).filter((slug) => !keep.has(slug)),
      shown: matched.length,
    }
  }, [category, index, query, status])

  /* **The way back names the filters that are set, by their own option.** It
     said "clear the group filter" with no filter set, and the control it meant
     is labeled Category and offers "All categories". */
  const resets = [
    category !== ALL ? 'All categories' : '',
    status !== ALL ? 'All statuses' : '',
  ].filter(Boolean)
  const advice = resets.length > 0 ? `choose ${resets.join(' and ')}` : ''
  const emptyHint =
    query.trim() || !advice
      ? `Try a shorter word${advice ? `, or ${advice}` : ''}.`
      : `${advice.charAt(0).toUpperCase()}${advice.slice(1)}.`

  return (
    <>
      <ArrivingFilter />
      <PageHero backdrop={<HeroField />} className={styles.designHero}>
        {/*
         *  Eyebrow, title and lede are one block, and the lede belongs inside
         * it. At `sm` the block reads 12 / 12 internally against 24 to
         * whatever follows: a clean two to one. Left as a sibling of the
         * block it takes the outer `lg`, so a line describing the heading
         * immediately above it is spaced as the next unrelated thing on the
         * page.
         */}
        <helix-flex align-items="center" data-density="sm" direction="column" gap="sm">
          {/* Two marks, not one. The stage is the one label on this page that
                has to stay legible: `Building` means real work with nothing
                shipped, and folding it into an eyebrow that also names the
                vertical would soften it by omission. So the vertical names
                itself and the stage sits beside it, still in its own tone. */}
          <helix-flex align-items="center" gap="xs">
            <helix-tag>{eyebrow}</helix-tag>
            <helix-tag tone={stageTone}>{stage}</helix-tag>
          </helix-flex>
          <helix-text as="h1">{title}</helix-text>
          <helix-text as="p" className={pageHero.pageHeroLede}>
            {lede}
          </helix-text>
        </helix-flex>
        {/* "Components" rather than "families", and the count is the
              catalog's rather than the library's: one card each, not the number
              of custom elements, since Tabs is one card and two elements. The
              library says "family" wherever it has to tell a family from its
              parts, which is an authoring concern; a reader browsing meets the
              word nowhere else on the site, the route being `/design/components`
              and the label above saying the same. */}
        <helix-input
          className={pageHero.heroSearch}
          data-chrome-control
          label="Search components"
          onInput={(event) => {
            choose('q', event.currentTarget.value)
          }}
          placeholder={`Search ${index.length} components…`}
          ref={search}
          type="search"
          value={query}
        >
          <span className={pageHero.keysOnly} slot="end">
            <helix-kbd keys="/" onhelix-shortcut={focusSearch} within="document"></helix-kbd>
          </span>
          <helix-icon name="magnifying-glass" slot="start"></helix-icon>
        </helix-input>
        <helix-flex align-items="center" className="pageHeroActions" direction="column" gap="lg">
          {/*
           *  One control, not two buttons next to each other. The group
           *                 flattens the inner corners and pulls the pair together by the
           *                 border width, so they read as a single thing with two halves.
           *                 That is also why neither is `primary`: a group welds its members
           *                 into one shape, and one filled half beside one outlined half
           *                 reads as a control that is half broken rather than as a choice.
           *                 `--button-inline-size` on the group keeps both at
           *                 `--helix-size-button`, so the halves are equal rather than sized
           *                 by how long their words happen to be.
           */}
          <helix-button-group class="siteActions" label="Get started">
            {/* An icon each, and neither of them an arrow. An arrow says
                  "onward" and nothing else, which is what the button's own
                  position already says; put one on a hero button and it is
                  decoration that happens to point right. */}
            <Link data-button href="/design/components/button">
              <helix-icon name="flag-banner-fold"></helix-icon>
              Start with Button
            </Link>
            <Link data-button href="/design/sandbox">
              <helix-icon name="microscope"></helix-icon>
              Open the Sandbox
            </Link>
          </helix-button-group>
        </helix-flex>
      </PageHero>

      <FilterBar>
        <helix-flex className={filterBar.filterGroup} gap="sm" wrap>
          <helix-select
            className={filterBar.filterControl}
            data-chrome-control
            label="Category"
            onChange={(event) => {
              choose('category', event.currentTarget.value)
            }}
            value={category}
          >
            <helix-icon name="funnel-simple" slot="start"></helix-icon>
            <helix-icon name="caret-down" slot="indicator"></helix-icon>
            <helix-option value={ALL}>All categories</helix-option>
            {categories.map((name) => (
              <helix-option key={name} value={name}>
                {titleCase(name)}
              </helix-option>
            ))}
          </helix-select>
          {statuses.length > 1 && (
            <helix-select
              className={filterBar.filterControl}
              data-chrome-control
              label="Status"
              onChange={(event) => {
                choose('status', event.currentTarget.value)
              }}
              value={status}
            >
              <helix-icon name="funnel-simple" slot="start"></helix-icon>
              <helix-icon name="caret-down" slot="indicator"></helix-icon>
              <helix-option value={ALL}>All statuses</helix-option>
              {statuses.map((name) => (
                <helix-option key={name} value={name}>
                  {titleCase(name)}
                </helix-option>
              ))}
            </helix-select>
          )}
        </helix-flex>
        <helix-flex align-items="center" className={filterBar.filterSort} gap="sm">
          {/* The count is announced and not shown. Filtering is a change
                nothing else reports, so a reader who cannot see the grid shrink
                needs to be told; a reader who can see it is being told twice.
                `visuallyHidden` is the same treatment the control labels
                take. */}
          <helix-text aria-live="polite" data-hidden-visually>
            {shown} of {index.length} components
          </helix-text>
          <helix-select
            className={filterBar.filterControl}
            data-chrome-control
            label="Sort"
            onChange={(event) => choose('sort', event.currentTarget.value)}
            value={sort}
          >
            {/* A different mark from the filters', because it does a
                  different thing: a funnel takes rows away, and this only
                  changes the order they are in. */}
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
            {emptyHint}
          </helix-empty>
        ) : null}
        <helix-grid className={styles.familyGrid} columns={5} gap="2xl">
          {ordered.map((family) => (
            <FamilyCard family={family} key={family.slug} />
          ))}
        </helix-grid>
      </GridBand>
    </>
  )
}
