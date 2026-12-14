import { nothing, type TemplateResult } from 'lit'
import { html, type StaticValue } from 'lit/static-html.js'

/*
 * **A legend of many entries keeps to its lines and lists the rest.** Shared by
 * the `Legend` family and the Graph frame's own legend, which draw their
 * entries differently and overflow the same way: the entries that fit in the
 * lines a page allows, then a "+N more" button that opens every entry in one
 * list a reader can search and, where the entries are toggles, tick.
 *
 * A legend wrapped onto five lines over a chart of sixty groups, and a phone's
 * scrolling row showed three of them and never said how many there were
 * (memory map, December 14, 2026).
 */

/**
 * How many of `entries` fit in `lines` lines with `more` after them, which it
 * leaves shown or hidden as the answer says.
 *
 * Measured, because how many fit depends on the words and the face, and a
 * count a page guessed would be wrong at one width or another. It sets
 * `hidden` on each entry and on `more` as it measures, and leaves them as the
 * answer says, so the render that follows changes nothing. All of them, with
 * `more` hidden, where they fit without it.
 *
 * A line is counted where an element starts below the one before it by more
 * than half its height, so entries of slightly different heights on one line
 * are one line. A column, as a legend beside a chart is, has a line for each
 * entry.
 */
export function fitEntries(
  entries: readonly HTMLElement[],
  more: HTMLElement,
  lines: number,
): number {
  const show = (count: number, withMore: boolean): void => {
    entries.forEach((entry, index) => {
      entry.hidden = index >= count
    })
    more.hidden = !withMore
  }
  const counted = (shown: readonly HTMLElement[]): number => {
    let count = 0
    let top = Number.NEGATIVE_INFINITY
    for (const one of shown) {
      const box = one.getBoundingClientRect()
      if (box.top > top + box.height / 2) {
        count++
        top = box.top
      }
    }
    return count
  }
  const most = Math.max(1, Math.floor(lines))
  show(entries.length, false)
  if (counted(entries) <= most) {
    return entries.length
  }
  /* The most entries that leave `more` on the last allowed line, found by
     halves: a legend of sixty asks for six layouts rather than sixty. */
  let low = 0
  let high = entries.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    show(middle, true)
    if (counted([...entries.slice(0, middle), more]) <= most) {
      low = middle
    } else {
      high = middle - 1
    }
  }
  show(low, true)
  return low
}

/** One entry in the list "+N more" opens. */
export interface ListedEntry {
  /** How many marks the entry stands for, where the chart has a count. */
  readonly count?: number | undefined
  /** Whether the entry's marks are hidden. */
  readonly hidden: boolean
  /** The entry's place among them all, for its color. */
  readonly index: number
  /** Its name. */
  readonly name: string
  /** The tone its marks share, where they share one, which colors it over its place. */
  readonly tone?: string | undefined
}

/** What `renderList` draws from, which each legend fills from its own state and words. */
export interface ListOptions {
  /** The tag of the button the footer's commands are, from the host's `tag`. */
  readonly button: StaticValue
  /** The tag of the box each entry's toggle is, from the host's `tag`. */
  readonly checkbox: StaticValue
  /** The words for "{shown} of {total} shown", already formatted, where entries toggle. */
  readonly counted: string
  /** Every entry, in the legend's order. */
  readonly entries: readonly ListedEntry[]
  /** The search field's name and placeholder. */
  readonly findLabel: string
  /** The Hide All button's words. */
  readonly hideAllLabel: string
  /** The list's heading, which also names it. */
  readonly label: string
  /** What the list says where nothing matches the search. */
  readonly noneLabel: string
  /** Called as the search changes. */
  readonly onFind: (query: string) => void
  /** Called with every name to hide: none for Show All, all for Hide All, or one more or less for a box. */
  readonly onHide: (hidden: readonly string[]) => void
  /** What the search holds. */
  readonly query: string
  /**
   * What each part's name starts with, so a host keeps its own names: `more`
   * on Legend, `legend-more` on the Graph frame, giving `more-find` and
   * `legend-more-find`.
   */
  readonly prefix: string
  /** The Show All button's words. */
  readonly showAllLabel: string
  /** What an entry draws before its name: the same swatch its entry in the legend has. */
  readonly swatch: (entry: ListedEntry) => TemplateResult | typeof nothing
  /** Whether the entries hide and show their marks, so each is a box and the footer is drawn. */
  readonly toggles: boolean
}

/** Text without case or accents, so "Résumé" is found by "resume". */
const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** The entries whose names hold what a reader typed. */
export const found = <Entry extends { readonly name: string }>(
  entries: readonly Entry[],
  query: string,
): Entry[] => {
  const asked = plain(query.trim())
  return asked === '' ? [...entries] : entries.filter((entry) => plain(entry.name).includes(asked))
}

/** An entry's count, after its name, where it has one. */
const countOf = (entry: ListedEntry, prefix: string): TemplateResult | typeof nothing =>
  entry.count === undefined
    ? nothing
    : html`<span part=${`${prefix}-entry-count`}>${entry.count.toLocaleString()}</span>`

/**
 * The list "+N more" opens: every entry, a field that narrows them, and,
 * where the entries are toggles, a box for each with Show All and Hide All
 * under them.
 *
 * Only the panel's contents: the host draws the surface around it, since the
 * surface is where its popover, its name and its dismissal are.
 */
export function renderList(options: ListOptions): TemplateResult {
  const { button, checkbox, entries, prefix, query, toggles } = options
  const part = (name: string): string => `${prefix}-${name}`
  const listed = found(entries, query)
  const hiddenNames = entries.filter((entry) => entry.hidden).map((entry) => entry.name)
  const flip = (name: string, hide: boolean): void => {
    options.onHide(hide ? [...hiddenNames, name] : hiddenNames.filter((one) => one !== name))
  }
  return html`<div part=${part('header')}>
      <span part=${part('title')}>${options.label}</span>${
        toggles ? html`<span part=${part('count')}>${options.counted}</span>` : nothing
      }
    </div>
    <input
      part=${part('find')}
      type="search"
      autocomplete="off"
      spellcheck="false"
      aria-label=${options.findLabel}
      placeholder=${options.findLabel}
      .value=${query}
      @input=${(event: Event) => options.onFind((event.target as HTMLInputElement).value)}
    />
    ${
      listed.length === 0
        ? html`<p part=${part('none')} role="status">${options.noneLabel}</p>`
        : html`<ul part=${part('entries')} aria-label=${options.label}>
            ${listed.map(
              (entry) => html`<li
                part=${entry.hidden ? `${part('entry')} ${part('entry-hidden')}` : part('entry')}
                data-series=${entry.index}
                data-tone=${entry.tone ?? nothing}
              >
                ${
                  toggles
                    ? html`<${checkbox}
                        part=${part('checkbox')}
                        exportparts=${['box', 'control', 'field', 'label', 'mark', 'mark-checked']
                          .map((one) => `${one}: ${part(`checkbox-${one}`)}`)
                          .join(', ')}
                        .checked=${!entry.hidden}
                        @helix-before-check=${(event: CustomEvent<{ checked: boolean }>) => {
                          /* The legend's hidden list decides, and the box
                             follows it on the next render. */
                          event.preventDefault()
                          flip(entry.name, !event.detail.checked)
                        }}
                        >${options.swatch(entry)}<span part=${part('name')}>${entry.name}</span>${countOf(entry, prefix)}</${checkbox}
                      >`
                    : html`${options.swatch(entry)}<span part=${part('name')}>${entry.name}</span>${countOf(entry, prefix)}`
                }
              </li>`,
            )}
          </ul>`
    }
    ${
      toggles
        ? html`<div part=${part('footer')}>
            <${button}
              part=${part('show-all')}
              exportparts=${`button: ${part('show-all-button')}`}
              ?disabled=${hiddenNames.length === 0}
              @click=${() => options.onHide([])}
              >${options.showAllLabel}</${button}
            ><${button}
              part=${part('hide-all')}
              exportparts=${`button: ${part('hide-all-button')}`}
              ?disabled=${hiddenNames.length === entries.length}
              @click=${() => options.onHide(entries.map((entry) => entry.name))}
              >${options.hideAllLabel}</${button}
            >
          </div>`
        : nothing
    }`
}
