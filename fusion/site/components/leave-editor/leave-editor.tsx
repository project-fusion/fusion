import styles from './leave-editor.module.css'

/**
 * How to leave a code editor by keyboard, shown while the caret is in the
 * editor beside it.
 *
 * Hidden from a screen reader, which hears the editor describe the same keys.
 */
export function LeaveEditor() {
  return (
    <p aria-hidden="true" className={styles.leaveEditor}>
      To leave the editor, press Esc, then Tab.
    </p>
  )
}
