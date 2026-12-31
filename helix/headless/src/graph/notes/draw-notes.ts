import { repeat } from '@fusion.dev/helix-core'
import { magnifyingGlass } from '@fusion.dev/helix-icons'
import { html, nothing, type TemplateResult } from 'lit'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { type Entry, type GraphNode, nameOf } from '../root/graph-model.js'

/*
 * **One drawing of a Graph's search and list, in two places.** The frame draws
 * it in its own panel, and `GraphNotes` draws it wherever a page puts it. The
 * frame keeps the state and answers the keys in both, so this only draws.
 */

/** What the search field and the list show, and what they tell the frame. */
export interface GraphNotesView {
  /** The room under the rows drawn, in pixels. */
  readonly after: number
  /** The room above the rows drawn, in pixels. */
  readonly before: number
  /** How many notes the list holds, in words. */
  readonly count: string
  /** The row the keys are on. */
  readonly cursor: number
  readonly emptyText: string
  readonly entries: readonly Entry[]
  /** Whether the search field has the keys on a row. */
  readonly fieldKeys: boolean
  /** The rows to draw, by their place in the list. */
  readonly indices: readonly number[]
  readonly loading: boolean
  readonly loadingText: string
  readonly noteContent: ((node: GraphNode) => unknown) | undefined
  readonly notesLabel: string
  readonly onChoose: (index: number) => void
  readonly onListFocus: (focused: boolean) => void
  readonly onListKeydown: (event: KeyboardEvent) => void
  readonly onListScroll: () => void
  readonly onSearch: (event: Event) => void
  readonly onSearchBlur: () => void
  readonly onSearchKeydown: (event: KeyboardEvent) => void
  readonly query: string
  /** How a note stands to the selected one, in words, or nothing. */
  readonly relation: (entry: Entry) => string | undefined
  readonly searchLabel: string
}

/** The mark in the search field, where a page slots none. */
export const filterMark = (): TemplateResult => html`<svg
  part="filter-mark"
  fill="currentColor"
  viewBox=${magnifyingGlass.viewBox}
>
  ${unsafeSVG(magnifyingGlass.content)}
</svg>`

const rowsOf = (view: GraphNotesView): TemplateResult => {
  /* **Keyed by the row's place in the list.** Drawn by position, a window
     that moved one row reused every element and wrote the next row into it,
     so the browser's scroll anchoring held the reused element still and
     moved the offset a row further, which moved the window again: the
     offset ran on a row per pass until the controller gave up. Keyed, the
     row leaving is removed and the spacer takes its room, so nothing
     under the reader moves. */
  return html`${repeat(
    view.indices,
    (index) => index,
    (index) => {
      const entry = view.entries[index] as Entry
      const relation = view.relation(entry)
      const chosen = entry.relation === 'selected'
      /* The part names written into the attribute and not built apart from
       it, so the manifest sees each one. */
      return html`<div
      part="note${chosen ? ' note-selected' : entry.relation ? ' note-linked' : ''}${index === view.cursor ? ' note-cursor' : ''}"
      role="option"
      id=${`note-${index}`}
      data-index=${index}
      aria-selected=${chosen ? 'true' : 'false'}
      aria-posinset=${index + 1}
      aria-setsize=${view.entries.length}
      aria-describedby=${relation ? `note-${index}-relation` : nothing}
      aria-label=${view.noteContent ? nameOf(entry.node) : nothing}
      @click=${() => view.onChoose(index)}
    >
      <span part="note-name">${view.noteContent ? view.noteContent(entry.node) : nameOf(entry.node)}</span>
      ${relation ? html`<span part="note-relation" id=${`note-${index}-relation`} aria-hidden="true">${relation}</span>` : nothing}
    </div>`
    },
  )}`
}

/** The search field, with `icon` before it, and the list. */
export const drawGraphNotes = (view: GraphNotesView, icon: TemplateResult): TemplateResult => {
  const cursor = view.entries.length > 0 ? `note-${view.cursor}` : nothing
  return html`<div part="search">
      <span part="filter-icon" aria-hidden="true">${icon}</span>
      <input
        part="search-field"
        type="text"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        aria-label=${view.searchLabel}
        aria-autocomplete="list"
        aria-controls="note-list"
        aria-expanded=${view.entries.length > 0 ? 'true' : 'false'}
        aria-activedescendant=${view.fieldKeys ? cursor : nothing}
        placeholder=${view.searchLabel}
        .value=${view.query}
        @blur=${view.onSearchBlur}
        @input=${view.onSearch}
        @keydown=${view.onSearchKeydown}
      />
      <span part="count" aria-hidden="true">${view.count}</span>
    </div>
    <div
      part="list"
      id="note-list"
      role="listbox"
      tabindex="0"
      data-scroller
      aria-label=${view.notesLabel}
      aria-activedescendant=${cursor}
      aria-busy=${view.loading ? 'true' : nothing}
      aria-keyshortcuts="Alt+ArrowRight Alt+ArrowLeft Alt+ArrowDown Alt+ArrowUp"
      @blur=${() => view.onListFocus(false)}
      @focus=${() => view.onListFocus(true)}
      @keydown=${view.onListKeydown}
      @scroll=${view.onListScroll}
    >
      <div part="before" role="presentation" style="block-size: ${view.before}px"></div>
      ${rowsOf(view)}
      <div part="after" role="presentation" style="block-size: ${view.after}px"></div>
    </div>
    ${
      /* Beside the list and never in it: a listbox holds options, and
         words in one would be read as a note. The live region already
         says the count, so this is for the eye. */
      view.entries.length === 0
        ? view.loading
          ? html`<div part="loading"><slot name="loading">${view.loadingText}</slot></div>`
          : html`<div part="empty"><slot name="empty">${view.emptyText}</slot></div>`
        : nothing
    }`
}
