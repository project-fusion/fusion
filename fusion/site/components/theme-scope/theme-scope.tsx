import type { ReactNode } from 'react'
import styles from './theme-scope.module.css'

/**
 * The ground a page made of the site's glass sits on, in the page's own
 * background color, so a theme set in Preferences colors the whole page.
 */
export function ThemeScope({ children }: { children: ReactNode }) {
  return <div className={styles.themedScope}>{children}</div>
}
