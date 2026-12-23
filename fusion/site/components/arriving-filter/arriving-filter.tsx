/**
 * Marks the page while a link that names a filter is on its way in.
 *
 * The HTML holds every card in the resting order. A reader who followed
 * `?category=charts` would see all of them, and then some of them, once the
 * page hydrated. This runs as the parser reaches it, before the grid, and the
 * grid keeps its room and stays out of sight until `useAddressChoices` has read
 * the address and takes the mark off.
 */
const MARK = "if(location.search.length>1)document.documentElement.dataset.arriving=''"

export function ArrivingFilter() {
  return (
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant this file wrote
      dangerouslySetInnerHTML={{ __html: MARK }}
    />
  )
}
