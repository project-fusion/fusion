import type { ReactElement } from 'react'
import styles from './product-mark.module.css'

/*
 * The product marks, final (the owner, December 13, 2026): Folio's Bound
 * Cover, Hartley's Ring-Down, Helix's Level Rung, Cortex's Engram Sealed, and
 * Maps' Pin, Grounded, each with a heavier small form at 32 pixels and below
 * (Option B). The drawings are the exports in the logos work,
 * `marks.tsx.txt`, unchanged: one stroke, one hub dot, one cut.
 *
 * **On a tile**, as the products draw them: the page's own ground, a hairline,
 * and the mark at 62% of the tile. The ground is the page's paper or true
 * black, so a cut in a mark is cut in the ground's color.
 */

/** Which product a mark is for. */
export type MarkId = 'folio' | 'hartley' | 'helix' | 'cortex' | 'maps'

const MARKS: Record<MarkId, { large: ReactElement; small: ReactElement }> = {
  /* Cortex: Engram Sealed. */
  cortex: {
    large: (
      <>
        <g transform="translate(50 50) scale(0.878) translate(-45.208 -49.958)">
          <path
            d="M72.6 27.4A32 32 0 1 0 72.6 72.6"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="11.617"
          />
          <path
            d="M50 50m-17 0a17 17 0 1 0 34 0a17 17 0 1 0 -34 0"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="11.617"
          />
          <circle cx="50" cy="50" fill="var(--mark-hub, #1068da)" r="8.884" />
        </g>
      </>
    ),
    small: (
      <>
        <g transform="translate(50 50) scale(0.878) translate(-45.208 -49.958)">
          <path
            d="M72.6 27.4A32 32 0 1 0 72.6 72.6"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="15.034"
          />
          <circle cx="50" cy="50" fill="var(--mark-hub, #1068da)" r="11.617" />
        </g>
      </>
    ),
  },
  /* Folio: Bound Cover. */
  folio: {
    large: (
      <>
        <g transform="translate(50 50) scale(1.014) translate(-50.909 -49.958)">
          <path
            d="M32 18H70Q78 18 78 26V74Q78 82 70 82H32Q24 82 24 74V26Q24 18 32 18Z"
            fill="var(--mark-ink, currentColor)"
          />
          <path
            d="M38 18V82"
            fill="none"
            stroke="var(--mark-ground, #ffffff)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="4.968"
          />
          <circle cx="38" cy="50" fill="var(--mark-ground, #ffffff)" r="11.83" />
          <circle cx="38" cy="50" fill="var(--mark-hub, #1068da)" r="7.689" />
        </g>
      </>
    ),
    small: (
      <>
        <g transform="translate(50 50) scale(1.014) translate(-50.909 -49.958)">
          <path
            d="M32 18H70Q78 18 78 26V74Q78 82 70 82H32Q24 82 24 74V26Q24 18 32 18Z"
            fill="var(--mark-ink, currentColor)"
          />
          <path
            d="M38 18V82"
            fill="none"
            stroke="var(--mark-ground, #ffffff)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="4.968"
          />
          <circle cx="38" cy="50" fill="var(--mark-ground, #ffffff)" r="14.195" />
          <circle cx="38" cy="50" fill="var(--mark-hub, #1068da)" r="10.055" />
        </g>
      </>
    ),
  },
  /* Hartley: Ring-Down. */
  hartley: {
    large: (
      <>
        <g transform="translate(50 50) scale(1.065) translate(-48.175 -48.5)">
          <path
            d="M14 50C18 20 28 20 32 50S44 72 48 50S56 38 60 50S66 56 68 50"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="9.58"
          />
          <circle cx="80" cy="50" fill="var(--mark-hub, #1068da)" r="7.326" />
        </g>
      </>
    ),
    small: (
      <>
        <g transform="translate(50 50) scale(1.065) translate(-48.175 -48.5)">
          <path
            d="M14 50C19 18 31 18 36 50S50 74 54 50S62 40 64 50"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="12.397"
          />
          <circle cx="77" cy="50" fill="var(--mark-hub, #1068da)" r="9.58" />
        </g>
      </>
    ),
  },
  /* Helix: Level Rung. */
  helix: {
    large: (
      <>
        <g transform="translate(50 50) scale(1.146) translate(-49.958 -49.958)">
          <path
            d="M16 34C29 34 35 66 50 66S71 34 84 34"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="8.898"
          />
          <path
            d="M16 66C29 66 35 34 50 34S71 66 84 66"
            fill="none"
            stroke="var(--mark-ground, #ffffff)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="16.225"
          />
          <path
            d="M16 66C29 66 35 34 50 34S71 66 84 66"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="8.898"
          />
          <circle cx="50" cy="50" fill="var(--mark-hub, #1068da)" r="6.804" />
        </g>
      </>
    ),
    small: (
      <>
        <g transform="translate(50 50) scale(1.146) translate(-49.958 -49.958)">
          <path
            d="M16 34C29 34 35 66 50 66S71 34 84 34"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="11.515"
          />
          <path
            d="M16 66C29 66 35 34 50 34S71 66 84 66"
            fill="none"
            stroke="var(--mark-ground, #ffffff)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="18.842"
          />
          <path
            d="M16 66C29 66 35 34 50 34S71 66 84 66"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="11.515"
          />
          <circle cx="50" cy="50" fill="var(--mark-hub, #1068da)" r="8.898" />
        </g>
      </>
    ),
  },
  /* Maps: Pin, Grounded. */
  maps: {
    large: (
      <>
        <g transform="translate(50 50) scale(1.122) translate(-49.958 -52.218)">
          <path
            d="M50 74C50 74 28 52 28 38A22 22 0 0 1 72 38C72 52 50 74 50 74Z"
            fill="var(--mark-ink, currentColor)"
          />
          <circle cx="50" cy="38" fill="var(--mark-ground, #ffffff)" r="10.691" />
          <circle cx="50" cy="38" fill="var(--mark-hub, #1068da)" r="6.949" />
          <path
            d="M36 84H64"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="9.088"
          />
        </g>
      </>
    ),
    small: (
      <>
        <g transform="translate(50 50) scale(1.122) translate(-49.958 -52.218)">
          <path
            d="M50 74C50 74 28 52 28 38A22 22 0 0 1 72 38C72 52 50 74 50 74Z"
            fill="var(--mark-ink, currentColor)"
          />
          <circle cx="50" cy="38" fill="var(--mark-ground, #ffffff)" r="12.83" />
          <circle cx="50" cy="38" fill="var(--mark-hub, #1068da)" r="9.088" />
          <path
            d="M36 84H64"
            fill="none"
            stroke="var(--mark-ink, currentColor)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="11.761"
          />
        </g>
      </>
    ),
  },
}

/** The marks there are, for a product to check it has one. */
export const hasMark = (id: string): id is MarkId => id in MARKS

/**
 * Where each mark's small form sits in its 100-unit box, stroke included:
 * x, y, width, and height. Measured in the browser on December 13, 2026. A
 * bare mark is drawn from these, so it starts where its ink starts and lines
 * up with text beside it.
 */
const BOUNDS: Record<MarkId, [number, number, number, number]> = {
  cortex: [18.6, 14.4, 63.0, 71.2],
  folio: [15.0, 10.1, 70.0, 79.9],
  hartley: [6.1, 18.5, 92.3, 63.0],
  helix: [3.6, 24.2, 92.9, 51.7],
  maps: [17.9, 1.9, 64.4, 91.3],
}

/**
 * A product's mark on its tile, `size` pixels square. At 32 and below it
 * draws the small form, which holds its stroke at favicon sizes.
 *
 * `bare` drops the tile and draws the small form alone, cropped to its ink,
 * for a mark in a line of text such as the name over a product page's
 * headline. Its area matches a `size`-pixel square, so the five marks weigh
 * the same beside one another whatever their proportions.
 */
export function ProductMark({
  bare = false,
  id,
  size = 36,
}: {
  bare?: boolean
  id: MarkId
  size?: number
}) {
  const mark = MARKS[id]
  if (bare) {
    const [x, y, width, height] = BOUNDS[id]
    const scale = size / Math.sqrt(width * height)
    return (
      <svg
        aria-hidden="true"
        className={`${styles.tile} ${styles.bare}`}
        height={Math.round(height * scale)}
        viewBox={`${x} ${y} ${width} ${height}`}
        width={Math.round(width * scale)}
      >
        {mark.small}
      </svg>
    )
  }
  return (
    <svg
      aria-hidden="true"
      className={styles.tile}
      height={size}
      style={{ borderRadius: size * 0.225 }}
      viewBox="0 0 100 100"
      width={size}
    >
      <rect className={styles.ground} height="100" rx="22.5" width="100" />
      <rect
        className={styles.edge}
        fill="none"
        height="98.5"
        rx="21.75"
        strokeWidth="1.5"
        width="98.5"
        x="0.75"
        y="0.75"
      />
      <g transform="translate(50 50) scale(0.62) translate(-50 -50)">
        {size <= 32 ? mark.small : mark.large}
      </g>
    </svg>
  )
}
