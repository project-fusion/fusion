'use client'

import type { HelixCommand, HelixIconButton } from '@fusion.dev/helix'
import { focusAs, openingFocus } from '@fusion.dev/helix-core'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import styles from './site-find.module.css'

/**
 * Everywhere the palette can take a reader.
 */
const DESTINATIONS: Findable[] = [
  {
    group: 'Products',
    items: [
      { description: 'A smart, easy CMS', href: '/folio', label: 'Folio' },
      { description: 'An agent that works with any model', href: '/hartley', label: 'Hartley' },
      { description: 'The design system', href: '/helix', label: 'Helix' },
      { description: 'Every family Helix ships', href: '/design/components', label: 'Components' },
      { description: 'Memory and provenance', href: '/cortex', label: 'Cortex' },
      {
        description: 'Shared memory for your team',
        href: '/cortex/teams',
        label: 'Cortex for Teams',
      },
      /* The workbench, not the component. `Sandbox` is a family like any other
         and the catalog already offers its reference page; this is the tool
         that page describes, which nothing else in the palette could reach. */
      { description: 'The component workbench', href: '/design/sandbox', label: 'Sandbox' },
      /* The other tool, and the same reasoning: `@fusion.dev/helix-theme` is a package
         rather than a component family, so the catalog cannot offer it and
         nothing else in the palette could reach the thing that drives it. */
      { description: 'A palette and its audit', href: '/design/theme', label: 'Theme builder' },
      /* Not a tool, and here for the opposite reason to the two above: nothing
         else reaches it. It is in `routes.ts`, so it is in the sitemap and in
         `llms.txt`, and there is no panel row and no link from any page.

         The link is here rather than from `motion.mdx`, which mentions the aura
         shader without linking it, because `@fusion.dev/helix-docs`
         is a content package and `/design/aura` is this site's route. The
         package links its own pages relatively and describes the sandbox and
         the theme builder without linking either, which is the same boundary
         the manifest keeps when it records a path and lets the site compose the
         URL. Versioned MDX naming a live route would point every archived page
         at today's site. */
      { description: 'The field and its geometry', href: '/design/aura', label: 'Aura' },
    ],
  },
  {
    group: 'Services',
    items: [
      { description: 'Plans, and what each one includes', href: '/pricing', label: 'Pricing' },
      { description: 'What you can buy today', href: '/company/services', label: 'Services' },
      { description: 'What to put in the first message', href: '/contact', label: 'Contact' },
    ],
  },
  {
    group: 'Reading',
    items: [
      { href: '/insights', label: 'Insights' },
      { href: '/company/thesis', label: 'Thesis' },
      {
        description: 'Start, edit, and publish a site',
        href: '/folio/docs',
        label: 'Folio Docs',
        words: 'Folio Docs Help',
      },
    ],
  },
]

export interface Findable {
  group: string
  items: {
    alternate?: string
    alternateLabel?: string
    /** A second line under the name, for what the destination actually is. */
    description?: string
    href: string
    label: string
    /** What the row answers to as a reader types, where its name is not enough. */
    words?: string
  }[]
}

/**
 * A group with its items ordered by how well they answer what was typed.
 */
const ranked =
  (needle: string) =>
  (section: Findable): Findable => {
    const at = needle.toLowerCase()
    const tier = (label: string): number => {
      const text = label.toLowerCase()
      if (text.startsWith(at)) {
        return 0
      }
      return text.split(/[\s,]+/).some((word) => word.startsWith(at)) ? 1 : 2
    }
    return {
      group: section.group,
      items: section.items
        .map((item, order) => ({ item, order, tier: tier(item.label) }))
        .sort((a, b) => a.tier - b.tier || a.order - b.order)
        .map((one) => one.item),
    }
  }

/**
 * The search trigger and the palette behind it, for any header that wants one.
 *
 * **Extraction rather than unification.** Two headers exist, the site's
 * `SiteNav` and the workbench's own, and the workbench's is deliberately not
 * the site's: `SandboxLayout` says outright that this is a tool and every row
 * of chrome around it is a row taken from the thing being examined. So the
 * shared piece is the palette, not the header: each header keeps its own
 * density, its own inset and its own center, and both render this. Without it a
 * reader in the sandbox cannot reach anything without going back to the site.
 */
export function SiteFind({
  findable = [],
  slot,
  trigger = true,
}: {
  findable?: Findable[]
  /**
   * Which slot the trigger goes in, or `undefined` for whatever it is inside.
   */
  slot?: string | undefined
  trigger?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const palette = useRef<HelixCommand>(null)
  const button = useRef<HelixIconButton>(null)
  const keyboard = useRef<HTMLInputElement>(null)
  /* Set only while the button hands focus to `keyboard`, which is how its
     focus handler tells that from the palette handing focus back. */
  const summoning = useRef(false)
  /* How focus goes back to the button, read as the button is pressed: with a
     ring after a key, without one after a tap. */
  const returning = useRef<FocusOptions>({})
  const [open, setOpen] = useState(false)
  const [needle, setNeedle] = useState('')
  /* Whether the field holds anything, spaces included, which is what decides
     what Escape does: it clears a field that holds text and closes an empty
     one. */
  const [typed, setTyped] = useState(false)

  /* **Bound here rather than as a prop.**
   *
   * `helix-filter` is composed, so it does cross out of the palette's shadow
   * root, but it is dispatched by the *listbox* inside it. `HelixElement`
   * repairs a React `on` prop by reading it at the moment the element itself
   * dispatches, which is what makes `onhelix-select` work on this same element:
   * an event merely passing through the host on its way up never calls the
   * host's own `dispatchEvent`, so nothing is there to do the repair and the
   * prop is recorded and never bound. Measured: typing narrowed the list and
   * the handler never ran.
   *
   * An effect is what the area rules leave for exactly this, a listener for
   * something the component did not raise itself. */
  useEffect(() => {
    const element = palette.current
    if (!element) {
      return
    }
    const heard = (event: Event): void => {
      const value = (event as CustomEvent<{ value: string }>).detail.value ?? ''
      setNeedle(value.trim())
      setTyped(value !== '')
    }
    element.addEventListener('helix-filter', heard)
    return () => element.removeEventListener('helix-filter', heard)
  }, [])

  return (
    <>
      {/* **A button as well as a shortcut, because a shortcut nobody is told
          about is a feature for whoever wrote it.** The key is the fast path
          and the button is how a reader finds out there is one: its tooltip
          names the keys it answers to, which is the only place on the page that
          says so. An icon button, like the controls beside it in every header.

          The workbench passes `trigger={false}`: its header is a tool's, every
          row of chrome is taken from the thing being examined, and the hotkey
          still works because the palette listens on the document. */}
      {trigger && (
        <helix-tooltip placement="bottom" slot={slot}>
          <helix-icon-button
            label="Search"
            onClick={() => {
              returning.current = openingFocus()
              summoning.current = true
              keyboard.current?.focus({ preventScroll: true })
              summoning.current = false
              setOpen(true)
            }}
            ref={button}
          >
            <helix-icon name="magnifying-glass"></helix-icon>
          </helix-icon-button>
          <span slot="content">
            Search <helix-kbd keys="mod+k"></helix-kbd>
          </span>
        </helix-tooltip>
      )}

      {/* **A field that takes focus inside the tap, so a phone raises its
          keyboard.** iOS opens the on-screen keyboard only for a field focused
          in the handler of the tap itself, and the palette's field is drawn
          and focused a few microtasks later, once the dialog has opened:
          measured in WebKit, the palette's own call came first and missed, and
          the dialog's landed 13ms after it. The keyboard opens for this
          field and stays up as focus moves on to the palette's.

          **The palette hands focus back here as it closes**, because the
          dialog returns focus to whatever had it when it opened. This field
          passes it on to the button, where it was before. **Without a ring
          after a tap.** WebKit counts a focus a script moves out of a text
          field as one the keyboard made, so on a phone the button drew its
          ring and opened its "Search ⌘K" hint after every dismissal. */}
      {trigger && (
        <input
          aria-hidden="true"
          autoComplete="off"
          className={styles.siteFindKeyboard}
          onFocus={() => {
            if (!summoning.current && button.current) {
              focusAs(button.current, returning.current)
            }
          }}
          ref={keyboard}
          slot={slot}
          tabIndex={-1}
        />
      )}

      {/* **The palette listens for its own hotkey from the document**, so it
          answers from wherever the reader is, including from inside another
          field. `open` is bound here because the button opens it too, so the
          palette and the React state have to agree about which it is: both
          events are bound so neither can drift from the other. */}
      {/* The rows are pages, so the empty list says pages. The component's
          own "No commands" is for a palette of actions. */}
      <helix-command
        class={styles.siteCommand}
        empty-text="No pages match your search"
        hotkey="mod+k"
        label="Search"
        onhelix-before-close={() => {
          setOpen(false)
          setNeedle('')
          setTyped(false)
        }}
        onhelix-before-open={() => setOpen(true)}
        onhelix-select={(event: { detail: { alternate?: boolean; value: string } }) => {
          setOpen(false)
          /* **The page a reader is on is already open**, so choosing it only
             closes the palette: a push to the same address scrolled nothing
             and added nothing, and a reload would throw away whatever the
             page was holding, a theme half built or a sandbox edited. */
          if (event.detail.value === pathname) {
            return
          }
          router.push(event.detail.value)
        }}
        open={open}
        placeholder="Search the site"
        ref={palette}
      >
        {/* **A close control on a phone**, where the hints below are hidden and
            a tap on the scrim was the only way out: with the on-screen keyboard
            up, little of the scrim is left to tap. Command draws no close
            control of its own, so the site puts an icon button in its `header`
            slot, shown below 40rem, the width the hints hide at. */}
        <div className={styles.siteCommandClose} slot="header">
          <helix-icon-button
            label="Close search"
            onClick={() => palette.current?.requestOpen(false)}
          >
            <helix-icon name="x"></helix-icon>
          </helix-icon-button>
        </div>
        {/* **The catalog arrives when it is asked for.** Every component and
            every article is the whole of what a palette can reach and none of
            what it should open with: a reader summoning it sees a hundred rows
            before typing a character, and a list nobody scans is a list that
            has to be searched anyway. So the curated few stand at rest, and
            everything enumerable appears on the first keystroke, which is when
            a name is a filter rather than an inventory. */}
        {[...DESTINATIONS, ...(needle === '' ? [] : findable.map(ranked(needle)))].map(
          (section) => (
            <helix-option-group key={section.group} label={section.group}>
              {section.items.map((one) => (
                <helix-option
                  alternate={one.alternate}
                  alternate-label={one.alternateLabel}
                  description={one.description}
                  key={one.href}
                  text-value={one.words}
                  value={one.href}
                >
                  {one.label}
                </helix-option>
              ))}
            </helix-option-group>
          ),
        )}

        {/*
         * *Four hints, and each one is a group rather than a clause.** A key
         *             and the word for what it does are one object, and the space between
         *             objects is what says so; run together in a sentence, a reader has to
         *             parse punctuation to find where one key's job ends.
         */}
        <div className={styles.siteCommandHints} slot="footer">
          <span>
            <helix-kbd>↑</helix-kbd>
            <helix-kbd>↓</helix-kbd>
            Move
          </span>
          <span>
            <helix-kbd>↵</helix-kbd>
            Go
          </span>
          <span>
            <helix-kbd keys="mod+enter"></helix-kbd>
            Sandbox
          </span>
          {/* **The word for what Escape does now.** The palette clears a
              field that holds text before it closes, so with a query typed the
              hint said Close and the first press cleared the query. */}
          <span>
            <helix-kbd>Esc</helix-kbd>
            {typed ? 'Clear' : 'Close'}
          </span>
        </div>
        <helix-text class={styles.siteCommandMark} scale="caption" slot="footer">
          Fusion
        </helix-text>
      </helix-command>
    </>
  )
}
