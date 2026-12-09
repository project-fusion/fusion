import type { ReactNode } from 'react'
import styles from './lede.module.css'

/**
 * The size the argument is made at, under a band's heading. `balance` evens its
 * lines, for a hero lede short enough that its last line would stand alone.
 */
export function Lede({ balance, children }: { balance?: boolean; children: ReactNode }) {
  return (
    <p className={styles.lede} data-balance={balance ? '' : undefined}>
      {children}
    </p>
  )
}
