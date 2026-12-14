import type { ReactNode } from 'react'

/**
 * A panel with a field of dots across its top, the dots on one curving arm
 * a step darker and larger, falling away toward a mark below: the field
 * behind an assistant's first screen, its arms turning about the mark.
 *
 * **Contours, not a gradient**, as the gallery draws light: the dots take
 * the three ink steps, so the ink stays countable.
 */
const columns = [96, 112, 128, 144, 160, 176, 192, 208, 224]
const rows = [64, 78, 92, 106]
const onArm = (x: number, y: number) => Math.abs(x - 160 - (y - 64) * 0.9) < 14

export const dotFieldArt: ReactNode = (
  <>
    <g filter="url(#helixArtShadow)">
      <rect className="artOverlay" height="112" rx="8" width="160" x="80" y="44" />
    </g>
    {rows.flatMap((y, row) =>
      columns
        .filter((x) => Math.abs(x - 160) < 72 - row * 8)
        .map((x) => (
          <circle
            className="artInk"
            cx={x}
            cy={y}
            fillOpacity={onArm(x, y) ? 0.55 : row > 1 ? 0.12 : 0.28}
            key={`${x} ${y}`}
            r={onArm(x, y) ? 2 : 1.5}
          />
        )),
    )}
    <rect className="artInk" fillOpacity="0.55" height="16" rx="4" width="16" x="152" y="122" />
  </>
)
