/**
 * The Material setting a preview takes, and the note that says what it did.
 *
 * **The setting dresses the example and leaves its code alone.** The frame
 * gives each floating surface the material after the markup is written, so
 * the source a reader copies is the example as written. The note is what
 * keeps that from being a surprise: it names the attributes the preview added
 * and the tags it added them to.
 */

/**
 * What the preview draws the example's floating surfaces in: as the example
 * wrote them, or `frosted`, `glass`, `liquid`, or `clear` where it named none.
 */
export type PreviewMaterial = 'solid' | 'frosted' | 'glass' | 'liquid' | 'clear'

/** The four, in the order a menu lists them and a control cycles through them. */
export const PREVIEW_MATERIALS: { label: string; value: PreviewMaterial }[] = [
  { label: 'Solid', value: 'solid' },
  { label: 'Frosted', value: 'frosted' },
  { label: 'Glass', value: 'glass' },
  { label: 'Liquid', value: 'liquid' },
  { label: 'Clear', value: 'clear' },
]

/** What a preview element is sent: nothing for solid, which is the example as written. */
export const floatingMaterialOf = (
  material: PreviewMaterial,
): 'clear' | 'frosted' | 'glass' | 'liquid' | undefined =>
  material === 'solid' ? undefined : material

/** An opening tag of a custom element, its name and what follows it to the `>`. */
const OPENING = /<([a-z][a-z0-9]*-[a-z0-9-]*)\b([^>]*)>/gi

/** A `material` attribute of the element's own, which `data-preview-material` is not. */
const OWN_MATERIAL = /(?:^|\s)material\s*=/

/**
 * The floating tags a source writes without a material of its own, each
 * once, in the order they first appear: the tags the preview dresses.
 */
export const dressedIn = (source: string, floating: readonly string[]): string[] => {
  const found: string[] = []
  for (const [, tag = '', attributes = ''] of source.matchAll(OPENING)) {
    const name = tag.toLowerCase()
    if (floating.includes(name) && !OWN_MATERIAL.test(attributes) && !found.includes(name)) {
      found.push(name)
    }
  }
  return found
}

/** `a`, `a and b`, `a, b, and c`. */
const listed = (names: string[]): string =>
  names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`

/**
 * One line saying what the preview applies that the code does not show, or
 * null where it applies nothing. "Preview only" says the code a reader copies
 * leaves it out.
 */
export const materialNote = (
  material: PreviewMaterial,
  source: string,
  floating: readonly string[],
): string | null => {
  if (material === 'solid') {
    return null
  }
  const tags = dressedIn(source, floating).map((tag) => `<${tag}>`)
  const surface = material === 'liquid' ? 'glass' : material
  const onTags = tags.length > 0 ? `material="${surface}" on ${listed(tags)}` : ''
  if (material === 'liquid') {
    return `Preview only: data-glass="liquid" on the root${onTags ? `, and ${onTags}` : ''}.`
  }
  return onTags ? `Preview only: ${onTags}.` : null
}
