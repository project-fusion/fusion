import type { CSSProperties, ReactNode } from 'react'

/**
 * Two sections of a settings page, each a name and its line in a column at
 * the start, and a field beside them, with a hairline between the two and
 * none under the last.
 *
 * **The name is the darker ink and its line the lighter**, so the column at
 * the start reads as a heading over a description without any words.
 */
const sections = [
  { i: 0, y: 56 },
  { i: 1, y: 116 },
]

export const settingsSectionArt: ReactNode = (
  <>
    {sections.map((section) => (
      <g
        className="artMotion artRow"
        key={section.y}
        style={{ '--art-i': section.i } as CSSProperties}
      >
        <rect
          className="artInk"
          fillOpacity="0.55"
          height="8"
          rx="4"
          width="40"
          x="56"
          y={section.y}
        />
        <rect
          className="artInk"
          fillOpacity="0.2"
          height="6"
          rx="3"
          width="64"
          x="56"
          y={section.y + 16}
        />
        <rect className="artSunken" height="24" rx="4" width="120" x="148" y={section.y - 2} />
        <rect className="artEdge" height="23" rx="4" width="119" x="148.5" y={section.y - 1.5} />
      </g>
    ))}
    <rect className="artRule" height="1" width="212" x="56" y="100" />
  </>
)
