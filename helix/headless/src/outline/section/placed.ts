/**
 * The Outline Sections on the page, for which an outline that holds no links
 * of yours draws a link each. Registers no element, so the outline and the
 * section can both import it.
 */

/** What an outline reads of a section to draw its link. */
export interface PlacedSection extends HTMLElement {
  /** The words its link says. */
  readonly label: string
  /** Its heading's level, from 1. */
  readonly level: number
}

const placed = new Set<PlacedSection>()
const watchers = new Set<() => void>()
let pending = false

/* Once for every change in one task, since a page draws its sections together. */
const tell = (): void => {
  if (pending) {
    return
  }
  pending = true
  queueMicrotask(() => {
    pending = false
    for (const watcher of [...watchers]) {
      watcher()
    }
  })
}

/** Adds a section, or says that one already placed changed its id, words, or level. */
export const placeSection = (section: PlacedSection): void => {
  placed.add(section)
  tell()
}

/** Takes a section off the page. */
export const removeSection = (section: PlacedSection): void => {
  if (placed.delete(section)) {
    tell()
  }
}

/** Calls `changed` after sections arrive, change, or leave, until the returned function stops it. */
export const watchSections = (changed: () => void): (() => void) => {
  watchers.add(changed)
  return () => {
    watchers.delete(changed)
  }
}

/** The sections with an id in the tree `root` is, in the order they stand in it. */
export const sectionsIn = (root: Node): PlacedSection[] =>
  [...placed]
    .filter((section) => section.id !== '' && section.getRootNode() === root)
    .sort((one, other) =>
      one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    )

/** The attribute on a link the outline drew for a section. */
const DRAWN = 'data-section-link'

/** The named slots whose children are not links of yours. */
const OWN_SLOTS = new Set(['heading', 'indicator'])

/**
 * Draws a link in `outline` for each section on its page, where `outline`
 * holds no link of yours: `<a href="#install" data-level="2">Install</a>`,
 * which the outline styles as it styles a link you pass in. Changes only what
 * differs.
 */
export const drawSectionLinks = (outline: HTMLElement): void => {
  const children = [...outline.children]
  const drawn = children.filter(
    (child): child is HTMLAnchorElement =>
      child instanceof HTMLAnchorElement && child.hasAttribute(DRAWN),
  )
  const yours = children.some((child) => !(child.hasAttribute(DRAWN) || OWN_SLOTS.has(child.slot)))
  const sections = yours ? [] : sectionsIn(outline.getRootNode())
  sections.forEach((section, at) => {
    let link = drawn[at]
    if (link === undefined) {
      link = outline.ownerDocument.createElement('a')
      link.setAttribute(DRAWN, '')
      outline.append(link)
    }
    const href = `#${encodeURIComponent(section.id)}`
    if (link.getAttribute('href') !== href) {
      link.setAttribute('href', href)
    }
    const level = section.level > 1 ? String(section.level) : null
    if (level === null) {
      link.removeAttribute('data-level')
    } else if (link.getAttribute('data-level') !== level) {
      link.setAttribute('data-level', level)
    }
    const words = section.label === '' ? section.id : section.label
    if (link.textContent !== words) {
      link.textContent = words
    }
  })
  for (const extra of drawn.slice(sections.length)) {
    extra.remove()
  }
}
