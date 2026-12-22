/**
 * Where the theme builder's typefaces are served from: this site, which reads
 * them from Google (`app/design/theme/faces`), so a reader's browser never
 * asks Google for one.
 */

/** The two characters a sample shows, and the only glyphs its face holds. */
export const FACE_SAMPLE = 'Ag'

/** A family's name in an address: `Noto Sans JP` is `noto-sans-jp`. */
export const faceSlug = (family: string): string => family.toLowerCase().replace(/ /g, '-')

/** The stylesheet that declares a whole family. */
export const faceSheet = (family: string): string =>
  `/design/theme/faces/${faceSlug(family)}/face.css`

/** The stylesheet that declares `FACE_SAMPLE` alone, with its font inside it. */
export const sampleSheet = (family: string): string =>
  `/design/theme/faces/${faceSlug(family)}/sample.css`
