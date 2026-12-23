import Link from 'next/link'
import { CodeText } from '@/components/code-text/code-text'
import type { BrowsableFamily } from './component-browser'
import { FamilyArt } from './family-art'
import styles from './gallery.module.css'

/** One family in the gallery: its drawing, its name and stage, and what it is. */
export function FamilyCard({ family }: { family: BrowsableFamily }) {
  return (
    <Link
      aria-label={family.label}
      className={styles.familyCard}
      data-card
      data-slug={family.slug}
      href={`/design/components/${family.slug}`}
    >
      <helix-card separation="outlined">
        <FamilyArt slug={family.slug} />
        <helix-flex align-items="center" gap="sm" justify-content="between" slot="header">
          <helix-text as="h2" scale="title">
            {family.label}
          </helix-text>
          {/* An icon for the stage, beside the name. A worded tag
                      competes with the name for the reader's eye, and a small
                      mark keeps the name first. The icon carries its own
                      accessible name, so a screen reader announces the same
                      thing the tooltip shows. Same mark and same words as the
                      sandbox's own tree. */}
          {family.status === 'experimental' && (
            <helix-tooltip content="Experimental. The API can change." placement="top">
              {/* Neutral. The warning tone read as a fault, and an
                          experimental component is at a stage. The tooltip
                          names the stage. */}
              <helix-tag className={styles.statusMark}>
                <helix-icon label="Experimental" name="flask"></helix-icon>
              </helix-tag>
            </helix-tooltip>
          )}
        </helix-flex>
        <helix-text emphasis="muted" scale="caption">
          <CodeText>{family.summary}</CodeText>
        </helix-text>
      </helix-card>
    </Link>
  )
}
